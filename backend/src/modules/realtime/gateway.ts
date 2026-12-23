/**
 * Socket.IO gateway: authenticates sockets, validates every incoming event,
 * applies rate limits and hands work to the room / matchmaking services.
 *
 * Every client->server event uses an acknowledgement callback and gets back
 * either { ok: true, data } or { ok: false, error: { code, message } }.
 * Broadcasts carry the room's sequence number so clients can detect gaps and
 * ask for a resync (`room:sync`).
 *
 * Multi-instance: with the Redis adapter, `io.to(...)` and `socketsJoin`
 * reach sockets on every instance, and all state lives in Redis.
 */
import { AI_DIFFICULTIES, COMPUTER_DIFFICULTIES } from '@tamatsuki/engine';
import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import { GameError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { allowEvent } from '../../lib/rate-limit';
import type { Redis } from '../../lib/redis';
import type {
  MatchmakingService,
  Pool,
} from '../matchmaking/matchmaking.service';
import type { RoomEmitter, RoomService } from '../rooms/room.service';
import type { MatchGateway } from '../rooms/types';
import { cleanChat } from '../social/chat';
import type { Presence } from '../social/presence';

export interface SocketUser {
  userId: string;
  username: string;
  role: 'user' | 'admin';
}

export interface GatewayDeps {
  io: Server;
  redis: Redis;
  rooms: RoomService;
  matchmaking: MatchmakingService;
  presence: Presence;
  gateway: MatchGateway;
  authenticate(token: string): Promise<SocketUser>;
  sendInvite(
    from: SocketUser,
    toUserId: string,
    room: { id: string; code: string },
  ): Promise<void>;
  /** Multiplies every per-event rate limit (automated tests play much faster than humans). */
  limitScale?: number;
}

const id = z.string().min(1).max(64);
const finite = z.number().refine(Number.isFinite, 'must be a finite number');
const point = z.object({ x: finite, y: finite });

export const schemas = {
  mmJoin: z.object({ pool: z.enum(['ranked', 'casual']) }),
  roomCreate: z.object({ visibility: z.enum(['public', 'private']) }),
  roomSolo: z
    .object({
      mode: z.enum(['computer', 'ai']),
      difficulty: z.string(),
    })
    .refine(
      (v) =>
        (v.mode === 'computer'
          ? (COMPUTER_DIFFICULTIES as string[])
          : (AI_DIFFICULTIES as string[])
        ).includes(v.difficulty),
      {
        message: 'Unknown difficulty for this mode',
      },
    ),
  roomJoin: z
    .object({
      roomId: id.optional(),
      code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{6}$/)
        .optional(),
    })
    .refine((v) => v.roomId || v.code, 'roomId or code is required'),
  roomRef: z.object({ roomId: id }),
  rejoin: z.object({ roomId: id, token: id }),
  ready: z.object({ roomId: id, ready: z.boolean().optional() }),
  aim: z.object({
    roomId: id,
    angle: finite,
    power: z.number().min(0).max(1),
    cueBall: point.optional(),
  }),
  shoot: z.object({
    roomId: id,
    seq: z.number().int().nonnegative(),
    shotId: z.string().min(8).max(64),
    shot: z.object({
      angle: finite,
      power: z.number().min(0).max(1),
      spin: z.object({
        side: z.number().min(-1).max(1),
        top: z.number().min(-1).max(1),
      }),
      cueBall: point.optional(),
    }),
  }),
  chat: z.object({ roomId: id, text: z.string().min(1).max(400) }),
  invite: z.object({ roomId: id, userId: id }),
};

type Ack = (
  response:
    | { ok: true; data?: unknown }
    | { ok: false; error: { code: string; message: string } },
) => void;

export function createEmitter(io: Server): RoomEmitter {
  return {
    toRoom: (roomId, event, payload) =>
      void io.to(`room:${roomId}`).emit(event, payload),
    toUser: (userId, event, payload) =>
      void io.to(`user:${userId}`).emit(event, payload),
    joinChannel: (userId, roomId) =>
      io.in(`user:${userId}`).socketsJoin(`room:${roomId}`),
  };
}

/** Close every socket a user has open, on every instance. */
export function disconnectUser(io: Server, userId: string) {
  io.in(`user:${userId}`).disconnectSockets(true);
}

export function registerGateway(deps: GatewayDeps) {
  const { io, redis, rooms, matchmaking, presence } = deps;
  const localSockets = new Map<string, string>(); // socket id -> user id, for presence refresh

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') return next(new Error('UNAUTHORIZED'));
      socket.data.user = await deps.authenticate(token);
      next();
    } catch {
      next(new Error('UNAUTHORIZED'));
    }
  });

  const refresh = setInterval(() => {
    void presence
      .refresh([...new Set(localSockets.values())])
      .catch((error) =>
        logger.error({ err: error }, 'Presence refresh failed'),
      );
  }, 30_000);

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as SocketUser;
    localSockets.set(socket.id, user.userId);
    socket.join(`user:${user.userId}`);
    let lastChat = { text: '', repeats: 0 };
    let limitedAt = 0;
    const aimTimes: number[] = [];

    /** Wraps a handler with validation, rate limiting and uniform error replies. */
    const on = <S extends z.ZodType>(
      event: string,
      schema: S | null,
      limit: { count: number; seconds: number },
      handler: (data: z.infer<S>) => Promise<unknown>,
    ) => {
      socket.on(event, async (raw: unknown, maybeAck?: Ack) => {
        const ack: Ack =
          typeof maybeAck === 'function'
            ? maybeAck
            : typeof raw === 'function'
              ? (raw as Ack)
              : () => undefined;
        try {
          if (
            !(await allowEvent(
              redis,
              `${user.userId}:${event}`,
              limit.count * (deps.limitScale ?? 1),
              limit.seconds,
            ))
          ) {
            if (Date.now() - limitedAt > 60_000) {
              limitedAt = Date.now();
              await deps.gateway.flag(user.userId, '', 'event-rate-limit', {
                event,
              });
            }
            throw new GameError(
              'RATE_LIMITED',
              'You are doing that too often.',
            );
          }
          let data: unknown = raw;
          if (schema) {
            const parsed = schema.safeParse(
              typeof raw === 'function' ? {} : raw,
            );
            if (!parsed.success)
              throw new GameError(
                'INVALID_EVENT',
                parsed.error.issues[0]?.message ?? 'Invalid request.',
              );
            data = parsed.data;
          }
          const result = await handler(data as z.infer<S>);
          ack({ ok: true, data: result });
        } catch (error) {
          if (error instanceof GameError) {
            ack({
              ok: false,
              error: { code: error.code, message: error.message },
            });
          } else {
            logger.error(
              { err: error, event, userId: user.userId },
              'Socket handler failed',
            );
            ack({
              ok: false,
              error: {
                code: 'SERVER_ERROR',
                message: 'Something went wrong. Please try again.',
              },
            });
          }
        }
      });
    };

    on(
      'matchmaking:join',
      schemas.mmJoin,
      { count: 10, seconds: 60 },
      async ({ pool }) => {
        if (await rooms.roomForUser(user.userId))
          throw new GameError(
            'ALREADY_IN_ROOM',
            'Finish or leave your current game first.',
          );
        const card = await deps.gateway.loadPlayer(user.userId);
        if (!card)
          throw new GameError(
            'ACCOUNT_UNAVAILABLE',
            'Your account cannot play right now.',
          );
        await matchmaking.join(user.userId, card.rating, pool as Pool);
        return matchmaking.status(user.userId);
      },
    );
    on('matchmaking:leave', null, { count: 20, seconds: 60 }, async () => ({
      left: await matchmaking.leave(user.userId),
    }));
    on('matchmaking:status', null, { count: 60, seconds: 60 }, async () =>
      matchmaking.status(user.userId),
    );

    on('rooms:list', null, { count: 60, seconds: 60 }, async () =>
      rooms.listPublicRooms(),
    );
    on(
      'room:create',
      schemas.roomCreate,
      { count: 10, seconds: 60 },
      async ({ visibility }) => {
        await matchmaking.leave(user.userId);
        const room = await rooms.createRoom(user.userId, visibility);
        return {
          room,
          reconnectToken: await rooms.issueReconnectToken(user.userId, room.id),
        };
      },
    );
    on(
      'room:create-solo',
      schemas.roomSolo,
      { count: 10, seconds: 60 },
      async ({ mode, difficulty }) => {
        await matchmaking.leave(user.userId);
        const room = await rooms.createSoloRoom(
          user.userId,
          mode,
          difficulty as never,
        );
        return {
          room,
          reconnectToken: await rooms.issueReconnectToken(user.userId, room.id),
        };
      },
    );
    on(
      'room:join',
      schemas.roomJoin,
      { count: 20, seconds: 60 },
      async (target) => {
        await matchmaking.leave(user.userId);
        const room = await rooms.joinRoom(user.userId, target);
        return {
          room,
          reconnectToken: await rooms.issueReconnectToken(user.userId, room.id),
        };
      },
    );
    on(
      'room:leave',
      schemas.roomRef,
      { count: 20, seconds: 60 },
      async ({ roomId }) => {
        await rooms.leaveRoom(user.userId, roomId);
        await socket.leave(`room:${roomId}`);
        return { left: true };
      },
    );
    on(
      'room:sync',
      schemas.roomRef,
      { count: 60, seconds: 60 },
      async ({ roomId }) => {
        const data = await rooms.sync(user.userId, roomId);
        await socket.join(`room:${roomId}`);
        return {
          ...data,
          reconnectToken: await rooms.issueReconnectToken(user.userId, roomId),
        };
      },
    );
    on(
      'room:rejoin',
      schemas.rejoin,
      { count: 20, seconds: 60 },
      async ({ roomId, token }) => {
        const data = await rooms.rejoin(user.userId, roomId, token);
        await socket.join(`room:${roomId}`);
        return data;
      },
    );
    on(
      'room:rematch',
      schemas.roomRef,
      { count: 10, seconds: 60 },
      async ({ roomId }) => rooms.requestRematch(user.userId, roomId),
    );
    on(
      'player:ready',
      schemas.ready,
      { count: 20, seconds: 60 },
      async ({ roomId, ready }) => {
        await rooms.setReady(user.userId, roomId, ready ?? true);
        return { ready: ready ?? true };
      },
    );

    // Aim updates are frequent and purely cosmetic: throttled locally to 15/s, extras dropped by design.
    socket.on('game:aim', async (raw: unknown) => {
      const now = Date.now();
      while (aimTimes.length && now - aimTimes[0] > 1000) aimTimes.shift();
      if (aimTimes.length >= 15) return;
      aimTimes.push(now);
      const parsed = schemas.aim.safeParse(raw);
      if (!parsed.success) return;
      const { roomId, ...aim } = parsed.data;
      try {
        await rooms.aim(user.userId, roomId, aim);
      } catch (error) {
        if (!(error instanceof GameError))
          logger.error({ err: error }, 'Aim relay failed');
      }
    });

    on(
      'game:shoot',
      schemas.shoot,
      { count: 6, seconds: 3 },
      async ({ roomId, seq, shotId, shot }) =>
        rooms.shoot(user.userId, roomId, { seq, shotId, shot }),
    );
    on(
      'game:concede',
      schemas.roomRef,
      { count: 5, seconds: 60 },
      async ({ roomId }) => {
        await rooms.concede(user.userId, roomId);
        return { conceded: true };
      },
    );

    on(
      'chat:message',
      schemas.chat,
      { count: 6, seconds: 10 },
      async ({ roomId, text }) => {
        const cleaned = cleanChat(text);
        if (!cleaned.ok) throw new GameError('CHAT_REJECTED', cleaned.reason);
        if (cleaned.text === lastChat.text) {
          lastChat.repeats++;
          if (lastChat.repeats >= 2)
            throw new GameError(
              'CHAT_REJECTED',
              'Please do not repeat the same message.',
            );
        } else {
          lastChat = { text: cleaned.text, repeats: 0 };
        }
        return rooms.postChat(user.userId, user.username, roomId, cleaned.text);
      },
    );

    on(
      'invite:send',
      schemas.invite,
      { count: 10, seconds: 60 },
      async ({ roomId, userId }) => {
        const room = await rooms.roomForUser(user.userId);
        if (
          !room ||
          room.id !== roomId ||
          room.hostId !== user.userId ||
          room.status !== 'WAITING'
        ) {
          throw new GameError(
            'BAD_STATE',
            'You can only invite friends to a waiting room you host.',
          );
        }
        if (!(await deps.gateway.areFriends(user.userId, userId)))
          throw new GameError('NOT_FRIENDS', 'You can only invite friends.');
        if (await deps.gateway.isBlocked(user.userId, userId))
          throw new GameError('BLOCKED', 'You cannot invite this player.');
        await deps.sendInvite(user, userId, { id: room.id, code: room.code });
        return { invited: true };
      },
    );

    socket.on('disconnect', async () => {
      localSockets.delete(socket.id);
      try {
        const left = await presence.remove(user.userId, socket.id);
        if (left === 0) {
          await matchmaking.leave(user.userId);
          await rooms.markDisconnected(user.userId);
        }
      } catch (error) {
        logger.error(
          { err: error, userId: user.userId },
          'Disconnect bookkeeping failed',
        );
      }
    });

    // Async bookkeeping runs only after every handler is attached, so events sent
    // immediately after connecting are never missed.
    void (async () => {
      try {
        // The account may have been signed out between the handshake and joining
        // the user channel, in which case disconnectUser missed this socket.
        await deps.authenticate(socket.handshake.auth.token);
      } catch {
        socket.disconnect(true);
        return;
      }
      try {
        await presence.add(user.userId, socket.id);
        const roomId = await rooms.markConnected(user.userId);
        if (roomId) socket.emit('room:resume', { roomId });
      } catch (error) {
        logger.error(
          { err: error, userId: user.userId },
          'Socket connect bookkeeping failed',
        );
      }
    })();
  });

  return () => clearInterval(refresh);
}
