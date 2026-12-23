import Redis from 'ioredis';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connectClient, type Socket } from 'socket.io-client';
import { MatchmakingService } from '../src/modules/matchmaking/matchmaking.service';
import {
  createEmitter,
  registerGateway,
  type GatewayDeps,
} from '../src/modules/realtime/gateway';
import {
  RoomService,
  type RoomServiceOptions,
} from '../src/modules/rooms/room.service';
import { RoomStore, TimerQueue } from '../src/modules/rooms/store';
import type {
  FinalizeInput,
  MatchGateway,
  PlayerCard,
  RoomResult,
} from '../src/modules/rooms/types';
import { Presence } from '../src/modules/social/presence';

export const REDIS_URL =
  process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/15';

/** In-memory stand-in for the MongoDB gateway, with the same idempotency contract. */
export class FakeGateway implements MatchGateway {
  players = new Map<string, PlayerCard>();
  finalizeCalls: FinalizeInput[] = [];
  results = new Map<string, RoomResult>();
  flags: { userId: string | null; type: string }[] = [];
  blocks = new Set<string>();
  friends = new Set<string>();
  matches = 0;

  addPlayer(userId: string, rating = 1000) {
    this.players.set(userId, {
      userId,
      username: userId,
      displayName: userId,
      avatar: null,
      rating,
      rank: 'Amateur',
      level: 1,
    });
  }
  async loadPlayer(userId: string) {
    return this.players.get(userId) ?? null;
  }
  async createMatch() {
    return { matchId: `match-${++this.matches}` };
  }
  async finalize(input: FinalizeInput) {
    this.finalizeCalls.push(input);
    const existing = this.results.get(input.room.id);
    if (existing) return existing;
    await new Promise((r) => setTimeout(r, 5));
    const result: RoomResult = {
      winnerSeat: input.winnerSeat,
      reason: input.reason,
      abandonedBy: input.abandonedBy,
      counted: true,
      players: input.room.players.map((p) => ({
        seat: p.seat,
        ratingBefore: p.rating,
        ratingAfter: p.rating,
        ratingChange: 0,
        xpEarned: p.seat === input.winnerSeat ? 100 : 40,
        xpBreakdown: [],
        rankAfter: null,
        levelAfter: null,
      })),
    };
    this.results.set(input.room.id, result);
    return result;
  }
  async flag(userId: string | null, _roomId: string, type: string) {
    this.flags.push({ userId, type });
  }
  async isBlocked(a: string, b: string) {
    return this.blocks.has(`${a}:${b}`) || this.blocks.has(`${b}:${a}`);
  }
  async areFriends(a: string, b: string) {
    return this.friends.has([a, b].sort().join(':'));
  }
  /** Distinct rooms that were actually settled. */
  get settledRooms() {
    return new Set(this.finalizeCalls.map((c) => c.room.id)).size;
  }
}

export async function startServer(
  options: Partial<RoomServiceOptions> = {},
  /** Replaces the fake sign-in, where the token is simply the player's id. */
  authenticate?: GatewayDeps['authenticate'],
) {
  const redis = new Redis(REDIS_URL);
  await redis.flushdb();
  const gateway = new FakeGateway();
  const http = createServer();
  const io = new Server(http, { cors: { origin: '*' } });
  const emitter = createEmitter(io);
  const store = new RoomStore(redis);
  const rooms = new RoomService(store, gateway, emitter, {
    shotClockSeconds: 30,
    readyTimeoutSeconds: 10,
    reconnectGraceSeconds: 10,
    waitingRoomTtlSeconds: 60,
    botDelayMs: 10,
    settleMs: 0,
    animationScale: 0,
    ...options,
  });
  const timers = new TimerQueue(redis, (job) => rooms.handleTimer(job), 25);
  rooms.setTimers(timers);
  const matchmaking = new MatchmakingService(redis, async (a, b, pool) => {
    const room = await rooms.createMatchedRoom(a, b, pool === 'ranked');
    for (const u of [a, b]) {
      if (room) emitter.toUser(u, 'matchmaking:found', { roomId: room.id });
      else emitter.toUser(u, 'matchmaking:cancelled', {});
    }
  });
  const stopGateway = registerGateway({
    io,
    redis,
    rooms,
    matchmaking,
    presence: new Presence(redis),
    gateway,
    authenticate:
      authenticate ??
      (async (token) => {
        if (!gateway.players.has(token)) throw new Error('unknown');
        return { userId: token, username: token, role: 'user' };
      }),
    async sendInvite() {},
    limitScale: options.animationScale === 1 ? 1 : 1000,
  });
  timers.start();
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const clients: Socket[] = [];

  const connect = async (userId: string): Promise<Socket> => {
    const socket = connectClient(url, {
      auth: { token: userId },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    clients.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };

  const close = async () => {
    timers.stop();
    matchmaking.stop();
    stopGateway();
    for (const c of clients) c.disconnect();
    io.close();
    await new Promise((r) => setTimeout(r, 50));
    redis.disconnect();
  };

  return {
    redis,
    gateway,
    io,
    rooms,
    matchmaking,
    store,
    timers,
    url,
    connect,
    close,
  };
}

type AckResult =
  | { ok: true; data: any }
  | { ok: false; error: { code: string; message: string } };

export function ack(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<AckResult> {
  return new Promise((resolve) => socket.emit(event, payload ?? {}, resolve));
}

export async function okAck(
  socket: Socket,
  event: string,
  payload?: unknown,
): Promise<any> {
  const r = await ack(socket, event, payload);
  if (!r.ok)
    throw new Error(`${event} failed: ${r.error.code} ${r.error.message}`);
  return r.data;
}

export function waitFor<T = any>(
  socket: Socket,
  event: string,
  predicate: (data: T) => boolean = () => true,
  timeoutMs = 10_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (data: T) => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    socket.on(event, handler);
  });
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
