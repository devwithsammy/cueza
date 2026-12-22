/**
 * Game rooms: lifecycle, server-authoritative play, bots, timers,
 * disconnects and rematches.
 *
 * Authority model
 * - Clients only ever send intentions: aim (cosmetic, relayed to the
 *   opponent), shot parameters, cue-ball placement, ready, concede.
 * - The server validates the request against the authoritative state, runs
 *   the deterministic physics + rules itself, stores the new state with an
 *   incremented sequence number and broadcasts the result, including the
 *   recorded ball trajectory so every client animates exactly what the server
 *   computed. Clients never report positions, scores or outcomes.
 * - Every room change happens under a Redis lock, so concurrent or duplicated
 *   events are serialised across instances. A shot must name the sequence
 *   number it was aimed at (stale shots are rejected) and carry a unique id
 *   (retries of the same id are answered, never replayed).
 */
import {
  applyTimeout,
  chooseBotShot,
  createGame,
  createRng,
  findAnyValidSpot,
  forfeit,
  isValidPlacement,
  otherSeat,
  playShot,
  validateShot,
  type BotDifficulty,
  type Seat,
  type ShotInput,
} from '@tamatsuki/engine';
import { randomInt, randomUUID } from 'node:crypto';
import { roomCode } from '../../lib/crypto';
import { GameError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { RoomStore, TimerQueue } from './store';
import {
  publicRoom,
  type GameMode,
  type MatchGateway,
  type PlayerCard,
  type Room,
  type RoomPlayer,
  type RoomResult,
  type RoomVisibility,
} from './types';

export interface RoomEmitter {
  toRoom(roomId: string, event: string, payload: unknown): void;
  toUser(userId: string, event: string, payload: unknown): void;
  /** Subscribe every socket of `userId` to the room's broadcast channel. */
  joinChannel(userId: string, roomId: string): void;
}

export interface RoomServiceOptions {
  shotClockSeconds: number;
  readyTimeoutSeconds: number;
  reconnectGraceSeconds: number;
  waitingRoomTtlSeconds: number;
  /** Delay before a bot starts thinking, so its shot does not appear instantly. */
  botDelayMs: number;
  /** Extra time after a shot's animation before the next shot is accepted. */
  settleMs: number;
  /** Multiplier on the animation wait (1 in production; tests use 0 to play fast). */
  animationScale?: number;
}

const FINISHED = new Set(['COMPLETED', 'CANCELLED', 'ABANDONED']);
const MAX_CONSECUTIVE_TIMEOUTS = 3;

export class RoomService {
  private timers!: TimerQueue;

  constructor(
    private readonly store: RoomStore,
    private readonly gateway: MatchGateway,
    private readonly emit: RoomEmitter,
    private readonly opts: RoomServiceOptions,
  ) {}

  setTimers(timers: TimerQueue) {
    this.timers = timers;
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private seatOf(room: Room, userId: string): Seat {
    const p = room.players.find((x) => x.userId === userId);
    if (!p)
      throw new GameError('NOT_IN_ROOM', 'You are not a player in this room.');
    return p.seat;
  }

  private async mustGet(roomId: string): Promise<Room> {
    const room = await this.store.get(roomId);
    if (!room)
      throw new GameError('ROOM_NOT_FOUND', 'That room no longer exists.');
    return room;
  }

  private humanSeat(card: PlayerCard, seat: Seat): RoomPlayer {
    return {
      seat,
      kind: 'human',
      userId: card.userId,
      username: card.username,
      displayName: card.displayName,
      avatar: card.avatar,
      rating: card.rating,
      rank: card.rank,
      level: card.level,
      difficulty: null,
      ready: false,
      connected: true,
      disconnectedAt: null,
    };
  }

  private botSeat(
    mode: 'computer' | 'ai',
    difficulty: BotDifficulty,
    seat: Seat,
  ): RoomPlayer {
    const label = difficulty[0].toUpperCase() + difficulty.slice(1);
    return {
      seat,
      kind: mode,
      userId: null,
      username:
        mode === 'ai' ? `Tamatsuki AI (${label})` : `Computer (${label})`,
      displayName: mode === 'ai' ? `AI · ${label}` : `Computer · ${label}`,
      avatar: null,
      rating: 0,
      rank: label,
      level: 0,
      difficulty,
      ready: true,
      connected: true,
      disconnectedAt: null,
    };
  }

  private newRoom(
    partial: Pick<
      Room,
      | 'visibility'
      | 'mode'
      | 'queue'
      | 'ranked'
      | 'hostId'
      | 'players'
      | 'status'
    >,
  ): Room {
    return {
      id: randomUUID(),
      code: roomCode(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      seed: randomInt(1, 2 ** 31 - 1),
      seq: 0,
      game: null,
      matchId: null,
      readyDeadline: null,
      turnReadyAt: null,
      shotDeadline: null,
      shotClockSeconds: this.opts.shotClockSeconds,
      processedShots: [],
      rematchVotes: [],
      rematchRoomId: null,
      result: null,
      stats: { shots: [0, 0], pocketed: [0, 0], fouls: [0, 0] },
      consecutiveTimeouts: [0, 0],
      ...partial,
    };
  }

  private async loadCard(userId: string): Promise<PlayerCard> {
    const card = await this.gateway.loadPlayer(userId);
    if (!card)
      throw new GameError(
        'ACCOUNT_UNAVAILABLE',
        'Your account cannot play right now.',
      );
    return card;
  }

  private async claimOrFail(userId: string, roomId: string) {
    if (!(await this.store.claimUser(userId, roomId))) {
      throw new GameError(
        'ALREADY_IN_ROOM',
        'You are already in another game. Finish or leave it first.',
      );
    }
  }

  private broadcastRoom(room: Room) {
    this.emit.toRoom(room.id, 'room:update', { room: publicRoom(room) });
  }

  private async releaseHumans(room: Room) {
    for (const p of room.players)
      if (p.userId) await this.store.releaseUser(p.userId, room.id);
  }

  // ───────────────────────────── creation & joining ─────────────────────────────

  async createRoom(
    userId: string,
    visibility: Extract<RoomVisibility, 'public' | 'private'>,
  ) {
    const card = await this.loadCard(userId);
    const room = this.newRoom({
      visibility,
      mode: 'online',
      queue: visibility,
      ranked: false,
      hostId: userId,
      players: [this.humanSeat(card, 0)],
      status: 'WAITING',
    });
    await this.claimOrFail(userId, room.id);
    await this.store.save(room);
    await this.timers.schedule(
      `expire|${room.id}`,
      Date.now() + this.opts.waitingRoomTtlSeconds * 1000,
    );
    this.emit.joinChannel(userId, room.id);
    return publicRoom(room);
  }

  async createSoloRoom(
    userId: string,
    mode: 'computer' | 'ai',
    difficulty: BotDifficulty,
  ) {
    const card = await this.loadCard(userId);
    const room = this.newRoom({
      visibility: 'solo',
      mode,
      queue: 'solo',
      ranked: false,
      hostId: userId,
      players: [
        { ...this.humanSeat(card, 0), ready: true },
        this.botSeat(mode, difficulty, 1),
      ],
      status: 'MATCHED',
    });
    await this.claimOrFail(userId, room.id);
    await this.store.save(room);
    this.emit.joinChannel(userId, room.id);
    await this.store.withLock(room.id, async () => {
      const fresh = await this.mustGet(room.id);
      await this.startGame(fresh);
    });
    return publicRoom((await this.store.get(room.id))!);
  }

  /** Called by matchmaking once two players have been paired atomically. */
  async createMatchedRoom(
    userA: string,
    userB: string,
    ranked: boolean,
  ): Promise<Room | null> {
    const [a, b] = await Promise.all([
      this.gateway.loadPlayer(userA),
      this.gateway.loadPlayer(userB),
    ]);
    if (!a || !b) return null;
    const room = this.newRoom({
      visibility: 'matchmaking',
      mode: 'online',
      queue: ranked ? 'ranked' : 'casual',
      ranked,
      hostId: null,
      players: [this.humanSeat(a, 0), this.humanSeat(b, 1)],
      status: 'MATCHED',
    });
    room.readyDeadline = Date.now() + this.opts.readyTimeoutSeconds * 1000;
    if (!(await this.store.claimUser(userA, room.id))) return null;
    if (!(await this.store.claimUser(userB, room.id))) {
      await this.store.releaseUser(userA, room.id);
      return null;
    }
    await this.store.save(room);
    await this.timers.schedule(`ready|${room.id}`, room.readyDeadline);
    this.emit.joinChannel(userA, room.id);
    this.emit.joinChannel(userB, room.id);
    return room;
  }

  async joinRoom(userId: string, target: { roomId?: string; code?: string }) {
    const roomId =
      target.roomId ??
      (target.code ? await this.store.idForCode(target.code) : null);
    if (!roomId)
      throw new GameError('ROOM_NOT_FOUND', 'No room matches that code.');
    const card = await this.loadCard(userId);
    return this.store.withLock(roomId, async () => {
      const room = await this.mustGet(roomId);
      if (room.players.some((p) => p.userId === userId)) {
        this.emit.joinChannel(userId, room.id);
        return publicRoom(room);
      }
      if (room.status !== 'WAITING' || room.players.length >= 2)
        throw new GameError('ROOM_FULL', 'That room is no longer open.');
      if (room.visibility === 'public' || room.visibility === 'private') {
        if (
          room.hostId &&
          (await this.gateway.isBlocked(room.hostId, userId))
        ) {
          throw new GameError('BLOCKED', 'You cannot join this room.');
        }
      } else {
        throw new GameError('ROOM_FULL', 'That room is not open to join.');
      }
      await this.claimOrFail(userId, room.id);
      room.players.push(this.humanSeat(card, 1));
      room.status = 'MATCHED';
      room.readyDeadline = Date.now() + this.opts.readyTimeoutSeconds * 1000;
      await this.store.save(room);
      await this.timers.cancel(`expire|${room.id}`);
      await this.timers.schedule(`ready|${room.id}`, room.readyDeadline);
      this.emit.joinChannel(userId, room.id);
      this.broadcastRoom(room);
      return publicRoom(room);
    });
  }

  async leaveRoom(userId: string, roomId: string) {
    let finishSeat: Seat | null = null;
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room) {
        await this.store.releaseUser(userId, roomId);
        return;
      }
      const seat = this.seatOf(room, userId);
      if (room.status === 'PLAYING') {
        finishSeat = seat;
        return;
      }
      if (FINISHED.has(room.status)) {
        await this.store.releaseUser(userId, roomId);
        return;
      }
      if (
        room.status === 'WAITING' ||
        room.visibility === 'matchmaking' ||
        room.visibility === 'solo' ||
        userId === room.hostId
      ) {
        room.status = 'CANCELLED';
        await this.store.save(room);
        await this.releaseHumans(room);
        await this.timers.cancel(`ready|${room.id}`);
        this.emit.toRoom(room.id, 'room:cancelled', {
          roomId: room.id,
          reason: 'A player left the room.',
        });
      } else {
        // Guest leaves a MATCHED public/private room: reopen it for others.
        room.players = room.players.filter((p) => p.userId !== userId);
        room.players.forEach((p) => (p.ready = false));
        room.status = 'WAITING';
        room.readyDeadline = null;
        await this.store.releaseUser(userId, roomId);
        await this.store.save(room);
        await this.timers.cancel(`ready|${room.id}`);
        await this.timers.schedule(
          `expire|${room.id}`,
          Date.now() + this.opts.waitingRoomTtlSeconds * 1000,
        );
      }
      this.broadcastRoom(room);
    });
    if (finishSeat !== null) await this.concede(userId, roomId);
  }

  async setReady(userId: string, roomId: string, ready = true) {
    await this.store.withLock(roomId, async () => {
      const room = await this.mustGet(roomId);
      const seat = this.seatOf(room, userId);
      if (room.status !== 'MATCHED')
        throw new GameError(
          'BAD_STATE',
          'This room is not waiting for players to get ready.',
        );
      room.players[seat].ready = ready;
      if (room.players.length === 2 && room.players.every((p) => p.ready)) {
        await this.timers.cancel(`ready|${room.id}`);
        await this.startGame(room);
      } else {
        await this.store.save(room);
        this.broadcastRoom(room);
      }
    });
  }

  /** Must be called with the room lock held. */
  private async startGame(room: Room) {
    room.status = 'READY';
    await this.store.save(room);
    const { matchId } = await this.gateway.createMatch(room);
    room.matchId = matchId;
    const breaker: Seat =
      room.visibility === 'solo' ? 0 : ((room.seed % 2) as Seat);
    room.game = createGame(room.seed, breaker);
    room.status = 'PLAYING';
    room.seq = 1;
    room.readyDeadline = null;
    room.turnReadyAt = Date.now();
    room.shotDeadline = Date.now() + room.shotClockSeconds * 1000;
    await this.store.save(room);
    await this.scheduleTurn(room);
    this.emit.toRoom(room.id, 'game:start', { room: publicRoom(room) });
    this.emitTurn(room);
  }

  private async scheduleTurn(room: Room) {
    if (!room.game || room.status !== 'PLAYING') return;
    const mover = room.players[room.game.turn];
    if (mover.kind === 'human') {
      await this.timers.schedule(
        `shot|${room.id}|${room.seq}`,
        room.shotDeadline!,
      );
    } else {
      await this.timers.schedule(
        `bot|${room.id}|${room.seq}`,
        (room.turnReadyAt ?? Date.now()) + this.opts.botDelayMs,
      );
    }
  }

  private emitTurn(room: Room) {
    if (!room.game) return;
    this.emit.toRoom(room.id, 'game:turn', {
      roomId: room.id,
      seq: room.seq,
      turn: room.game.turn,
      ballInHand: room.game.ballInHand,
      turnReadyAt: room.turnReadyAt,
      shotDeadline:
        room.players[room.game.turn].kind === 'human'
          ? room.shotDeadline
          : null,
    });
  }

  // ───────────────────────────── play ─────────────────────────────

  /** Relay aim updates to the opponent. Cosmetic only; never stored. */
  async aim(
    userId: string,
    roomId: string,
    aim: { angle: number; power: number; cueBall?: { x: number; y: number } },
  ) {
    const room = await this.mustGet(roomId);
    if (room.status !== 'PLAYING' || !room.game) return;
    const seat = this.seatOf(room, userId);
    if (room.game.turn !== seat) return;
    this.emit.toRoom(room.id, 'game:aim', {
      roomId,
      seat,
      seq: room.seq,
      ...aim,
    });
  }

  async shoot(
    userId: string,
    roomId: string,
    req: { seq: number; shotId: string; shot: ShotInput },
  ) {
    const room = await this.mustGet(roomId);
    const seat = this.seatOf(room, userId);
    return this.applyShot(roomId, seat, req, userId);
  }

  private async applyShot(
    roomId: string,
    seat: Seat,
    req: { seq: number; shotId: string; shot: ShotInput },
    userId: string | null,
  ) {
    let finished: { room: Room; winner: Seat; reason: string } | null = null;
    const ack = await this.store.withLock(roomId, async () => {
      const room = await this.mustGet(roomId);
      const done = room.processedShots.find((p) => p.id === req.shotId);
      if (done) return { duplicate: true, seq: room.seq };
      if (room.status !== 'PLAYING' || !room.game)
        throw new GameError('BAD_STATE', 'The game is not in progress.');
      if (room.game.turn !== seat)
        throw new GameError('NOT_YOUR_TURN', 'It is not your turn.');
      if (req.seq !== room.seq)
        throw new GameError(
          'STALE',
          'The table changed. Your view has been refreshed.',
        );
      if (room.turnReadyAt && Date.now() < room.turnReadyAt - 250) {
        throw new GameError('BALLS_MOVING', 'Wait for the balls to stop.');
      }
      const invalid = validateShot(room.game, seat, req.shot);
      if (invalid) {
        if (userId)
          await this.gateway.flag(userId, roomId, 'invalid-shot', {
            reason: invalid,
            shot: req.shot,
          });
        throw new GameError('INVALID_SHOT', invalid);
      }

      const { state, outcome, sim } = playShot(room.game, seat, req.shot, {
        recordFps: 30,
      });
      await this.timers.cancel(`shot|${room.id}|${room.seq}`);
      room.consecutiveTimeouts[seat] = 0;
      room.stats.shots[seat]++;
      room.stats.pocketed[seat] += outcome.pocketed.length;
      if (outcome.fouls.length) room.stats.fouls[seat]++;
      room.game = state;
      room.seq++;
      room.processedShots = [
        ...room.processedShots,
        { id: req.shotId, seq: room.seq },
      ].slice(-30);
      const animationMs = Math.ceil(
        sim.duration * 1000 * (this.opts.animationScale ?? 1),
      );
      room.turnReadyAt = Date.now() + animationMs + this.opts.settleMs;
      room.shotDeadline = room.turnReadyAt + room.shotClockSeconds * 1000;
      await this.store.save(room);

      this.emit.toRoom(room.id, 'game:shot', {
        roomId: room.id,
        seq: room.seq,
        shooter: seat,
        shot: req.shot,
        trajectory: sim.trajectory,
        ballIds: sim.balls.map((b) => b.id),
        pocketed: sim.events.pocketed,
        outcome,
        game: state,
        turnReadyAt: room.turnReadyAt,
      });
      for (const p of sim.events.pocketed)
        this.emit.toRoom(room.id, 'game:ball-pocketed', {
          roomId: room.id,
          seq: room.seq,
          ...p,
        });
      if (outcome.fouls.length)
        this.emit.toRoom(room.id, 'game:foul', {
          roomId: room.id,
          seq: room.seq,
          seat,
          fouls: outcome.fouls,
        });

      if (state.winner !== null) {
        finished = {
          room,
          winner: state.winner,
          reason: state.winReason ?? 'Game over',
        };
      } else {
        await this.scheduleTurn(room);
        this.emitTurn(room);
      }
      return { duplicate: false, seq: room.seq };
    });
    if (finished) {
      const f = finished as { room: Room; winner: Seat; reason: string };
      await this.finishGame(f.room.id, f.winner, f.reason, null);
    }
    return ack;
  }

  async concede(userId: string, roomId: string) {
    const room = await this.mustGet(roomId);
    const seat = this.seatOf(room, userId);
    if (room.status !== 'PLAYING')
      throw new GameError('BAD_STATE', 'The game is not in progress.');
    await this.finishGame(roomId, otherSeat(seat), 'Opponent conceded', seat);
  }

  /**
   * End a game and settle the result. The room is closed under the lock first
   * (so no further shots are accepted), then results are finalised through the
   * gateway, which is idempotent.
   */
  async finishGame(
    roomId: string,
    winner: Seat,
    reason: string,
    abandonedBy: Seat | null,
  ) {
    const closed = await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || room.status !== 'PLAYING' || !room.game) return null;
      room.game =
        room.game.winner === null
          ? forfeit(room.game, otherSeat(winner), reason)
          : room.game;
      room.status = abandonedBy !== null ? 'ABANDONED' : 'COMPLETED';
      room.shotDeadline = null;
      await this.store.save(room);
      await this.timers.cancel(`shot|${room.id}|${room.seq}`);
      await this.timers.cancel(`bot|${room.id}|${room.seq}`);
      await this.releaseHumans(room);
      return room;
    });
    if (!closed) return;
    await this.settle(closed, winner, reason, abandonedBy);
  }

  private async settle(
    room: Room,
    winner: Seat | null,
    reason: string,
    abandonedBy: Seat | null,
  ) {
    let result: RoomResult | null = null;
    try {
      result = await this.gateway.finalize({
        room,
        winnerSeat: winner,
        reason,
        abandonedBy,
      });
    } catch (error) {
      logger.error(
        { err: error, roomId: room.id },
        'Finalising match failed; will retry',
      );
      await this.timers.schedule(
        `finalize|${room.id}|${winner ?? 'none'}|${abandonedBy ?? 'none'}`,
        Date.now() + 5000,
      );
    }
    await this.store.withLock(room.id, async () => {
      const fresh = (await this.store.get(room.id)) ?? room;
      fresh.result = result;
      await this.store.save(fresh);
      this.emit.toRoom(room.id, 'game:completed', {
        roomId: room.id,
        winnerSeat: winner,
        reason,
        abandonedBy,
        result,
        room: publicRoom(fresh),
        pending: result === null,
      });
    });
  }

  // ───────────────────────────── connection handling ─────────────────────────────

  async markDisconnected(userId: string) {
    const roomId = await this.store.userRoom(userId);
    if (!roomId) return;
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || FINISHED.has(room.status)) return;
      const p = room.players.find((x) => x.userId === userId);
      if (!p) return;
      p.connected = false;
      p.disconnectedAt = Date.now();
      await this.store.save(room);
      await this.timers.schedule(
        `abandon|${room.id}|${userId}`,
        Date.now() + this.opts.reconnectGraceSeconds * 1000,
      );
      this.emit.toRoom(room.id, 'player:disconnect', {
        roomId: room.id,
        seat: p.seat,
        graceSeconds: this.opts.reconnectGraceSeconds,
      });
      this.broadcastRoom(room);
    });
  }

  /** On (re)connection: put the user back into their active room and send a full resync. */
  async markConnected(userId: string): Promise<string | null> {
    const roomId = await this.store.userRoom(userId);
    if (!roomId) return null;
    let found = false;
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || FINISHED.has(room.status)) {
        await this.store.releaseUser(userId, roomId);
        return;
      }
      const p = room.players.find((x) => x.userId === userId);
      if (!p) return;
      found = true;
      this.emit.joinChannel(userId, room.id);
      await this.timers.cancel(`abandon|${room.id}|${userId}`);
      if (!p.connected) {
        p.connected = true;
        p.disconnectedAt = null;
        await this.store.save(room);
        this.emit.toRoom(room.id, 'player:reconnect', {
          roomId: room.id,
          seat: p.seat,
        });
        this.broadcastRoom(room);
      }
    });
    return found ? roomId : null;
  }

  async issueReconnectToken(userId: string, roomId: string): Promise<string> {
    const token = randomUUID();
    await this.store.createReconnectToken(token, userId, roomId);
    return token;
  }

  /** Explicit resume with a reconnect token (the client keeps it for the tab's lifetime). */
  async rejoin(userId: string, roomId: string, token: string) {
    const data = await this.store.readReconnectToken(token);
    if (!data || data.userId !== userId || data.roomId !== roomId)
      throw new GameError('BAD_TOKEN', 'Could not resume that game.');
    await this.markConnected(userId);
    return this.sync(userId, roomId);
  }

  /** Full state for a player who missed events (sequence gap) or just reconnected. */
  async sync(userId: string, roomId: string) {
    const room = await this.mustGet(roomId);
    this.seatOf(room, userId);
    this.emit.joinChannel(userId, roomId);
    return {
      room: publicRoom(room),
      chat: await this.store.chatHistory(roomId),
    };
  }

  async requestRematch(userId: string, roomId: string) {
    let created: Room | null = null;
    await this.store.withLock(roomId, async () => {
      const room = await this.mustGet(roomId);
      this.seatOf(room, userId);
      if (room.status !== 'COMPLETED' && room.status !== 'ABANDONED')
        throw new GameError('BAD_STATE', 'The game is not over yet.');
      if (room.rematchRoomId) {
        created = await this.store.get(room.rematchRoomId);
        return;
      }
      if (!room.rematchVotes.includes(userId)) room.rematchVotes.push(userId);
      const humans = room.players.filter((p) => p.userId);
      if (humans.every((h) => room.rematchVotes.includes(h.userId!))) {
        created = await this.buildRematch(room);
        if (created) room.rematchRoomId = created.id;
      }
      await this.store.save(room);
      this.broadcastRoom(room);
    });
    if (created) {
      const next = created as Room;
      this.emit.toRoom(roomId, 'room:rematch', { roomId, newRoomId: next.id });
      if (next.visibility === 'solo') {
        await this.store.withLock(next.id, async () =>
          this.startGame((await this.store.get(next.id))!),
        );
      }
    }
    return { roomId: (created as Room | null)?.id ?? null };
  }

  private async buildRematch(prev: Room): Promise<Room | null> {
    const players: RoomPlayer[] = [];
    for (const p of [...prev.players].reverse()) {
      const seat = players.length as Seat;
      if (p.kind === 'human') {
        const card = await this.gateway.loadPlayer(p.userId!);
        if (!card) return null;
        players.push({
          ...this.humanSeat(card, seat),
          ready: prev.visibility === 'solo',
        });
      } else {
        players.push(this.botSeat(p.kind, p.difficulty!, seat));
      }
    }
    if (prev.visibility === 'solo' && players[0].kind !== 'human')
      players.reverse().forEach((p, i) => (p.seat = i as Seat));
    const room = this.newRoom({
      visibility: prev.visibility,
      mode: prev.mode as GameMode,
      queue: prev.queue,
      ranked: prev.ranked,
      hostId: prev.hostId,
      players,
      status: 'MATCHED',
    });
    const humans = players.filter((p) => p.userId);
    for (const h of humans) {
      if (!(await this.store.claimUser(h.userId!, room.id))) {
        for (const x of humans)
          await this.store.releaseUser(x.userId!, room.id);
        throw new GameError(
          'ALREADY_IN_ROOM',
          'One of the players is already in another game.',
        );
      }
    }
    if (room.visibility !== 'solo') {
      room.readyDeadline = Date.now() + this.opts.readyTimeoutSeconds * 1000;
      await this.timers.schedule(`ready|${room.id}`, room.readyDeadline);
    }
    await this.store.save(room);
    for (const h of humans) this.emit.joinChannel(h.userId!, room.id);
    return room;
  }

  // ───────────────────────────── timers ─────────────────────────────

  async handleTimer(job: string) {
    const [type, roomId, arg, arg2] = job.split('|');
    switch (type) {
      case 'shot':
        return this.onShotClock(roomId, Number(arg));
      case 'bot':
        return this.onBotTurn(roomId, Number(arg));
      case 'ready':
        return this.onReadyTimeout(roomId);
      case 'abandon':
        return this.onAbandon(roomId, arg);
      case 'expire':
        return this.onExpire(roomId);
      case 'finalize': {
        const room = await this.store.get(roomId);
        if (!room) return;
        return this.settle(
          room,
          arg === 'none' ? null : (Number(arg) as Seat),
          room.game?.winReason ?? 'Game over',
          arg2 === 'none' ? null : (Number(arg2) as Seat),
        );
      }
      default:
        logger.warn({ job }, 'Unknown timer job');
    }
  }

  private async onShotClock(roomId: string, seq: number) {
    let forfeitSeat: Seat | null = null;
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || room.status !== 'PLAYING' || !room.game || room.seq !== seq)
        return;
      const seat = room.game.turn;
      if (room.players[seat].kind !== 'human') return;
      room.consecutiveTimeouts[seat]++;
      const counts = room.consecutiveTimeouts;
      const { state, outcome } = applyTimeout(room.game, seat);
      room.game = state;
      room.seq++;
      room.stats.fouls[seat]++;
      room.turnReadyAt = Date.now();
      room.shotDeadline = Date.now() + room.shotClockSeconds * 1000;
      await this.store.save(room);
      this.emit.toRoom(room.id, 'game:foul', {
        roomId,
        seq: room.seq,
        seat,
        fouls: outcome.fouls,
      });
      this.emit.toRoom(room.id, 'game:state', {
        roomId,
        seq: room.seq,
        game: state,
        outcome,
      });
      if (counts[seat] >= MAX_CONSECUTIVE_TIMEOUTS) {
        forfeitSeat = seat;
        return;
      }
      await this.scheduleTurn(room);
      this.emitTurn(room);
    });
    if (forfeitSeat !== null)
      await this.finishGame(
        roomId,
        otherSeat(forfeitSeat),
        'Opponent ran out of time repeatedly',
        forfeitSeat,
      );
  }

  private async onBotTurn(roomId: string, seq: number) {
    const room = await this.store.get(roomId);
    if (!room || room.status !== 'PLAYING' || !room.game || room.seq !== seq)
      return;
    const seat = room.game.turn;
    const bot = room.players[seat];
    if (bot.kind === 'human' || !bot.difficulty) return;
    const rng = createRng((room.seed ^ (seq * 2654435761)) >>> 0);
    const game = room.game;
    const decision = await chooseBotShot(
      bot.kind,
      bot.difficulty,
      game,
      seat,
      rng,
    ).catch((error) => {
      // A bot bug must never stall a match: log it and play a plain, legal fallback shot.
      logger.error(
        { err: error, roomId, seq },
        'Bot failed to choose a shot; using fallback',
      );
      const zone = game.ballInHand;
      const cueBall = zone
        ? findAnyValidSpot((x, y) =>
            isValidPlacement(game.balls, { x, y }, zone),
          )
        : undefined;
      const shot: ShotInput = {
        angle: rng.next() * Math.PI * 2,
        power: 0.45,
        spin: { side: 0, top: 0 },
        ...(cueBall ? { cueBall } : {}),
      };
      return { planned: shot, shot, reasoning: 'Fallback shot' };
    });
    this.emit.toRoom(roomId, 'game:bot-thinking', {
      roomId,
      seq,
      seat,
      reasoning: decision.reasoning,
    });
    try {
      await this.applyShot(
        roomId,
        seat,
        { seq, shotId: `bot-${roomId}-${seq}`, shot: decision.shot },
        null,
      );
    } catch (error) {
      if (
        error instanceof GameError &&
        (error.code === 'STALE' || error.code === 'BAD_STATE')
      )
        return;
      if (error instanceof GameError && error.code === 'BALLS_MOVING') {
        await this.timers.schedule(`bot|${roomId}|${seq}`, Date.now() + 400);
        return;
      }
      throw error;
    }
  }

  private async onReadyTimeout(roomId: string) {
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || room.status !== 'MATCHED') return;
      room.status = 'CANCELLED';
      await this.store.save(room);
      await this.releaseHumans(room);
      const notReady = room.players.filter((p) => !p.ready).map((p) => p.seat);
      this.emit.toRoom(room.id, 'room:cancelled', {
        roomId,
        reason: 'Not everyone got ready in time.',
        notReady,
      });
      this.broadcastRoom(room);
    });
  }

  private async onAbandon(roomId: string, userId: string) {
    const room = await this.store.get(roomId);
    if (!room) return;
    const p = room.players.find((x) => x.userId === userId);
    if (!p || p.connected) return;
    if (room.status === 'PLAYING') {
      await this.finishGame(
        roomId,
        otherSeat(p.seat),
        'Opponent left the game',
        p.seat,
      );
    } else if (!FINISHED.has(room.status)) {
      await this.leaveRoom(userId, roomId);
    }
  }

  private async onExpire(roomId: string) {
    await this.store.withLock(roomId, async () => {
      const room = await this.store.get(roomId);
      if (!room || room.status !== 'WAITING') return;
      room.status = 'CANCELLED';
      await this.store.save(room);
      await this.releaseHumans(room);
      this.emit.toRoom(roomId, 'room:cancelled', {
        roomId,
        reason: 'The room expired.',
      });
    });
  }

  // ───────────────────────────── chat ─────────────────────────────

  /** Match chat. Delivered per player so that blocked players never receive each other's messages. */
  async postChat(
    userId: string,
    username: string,
    roomId: string,
    text: string,
  ) {
    const room = await this.mustGet(roomId);
    this.seatOf(room, userId);
    const message = {
      id: randomUUID(),
      roomId,
      userId,
      username,
      text,
      at: Date.now(),
    };
    await this.store.pushChat(roomId, message);
    for (const p of room.players) {
      if (!p.userId || p.userId === userId) continue;
      if (await this.gateway.isBlocked(userId, p.userId)) continue;
      this.emit.toUser(p.userId, 'chat:message', message);
    }
    this.emit.toUser(userId, 'chat:message', message);
    return message;
  }

  // ───────────────────────────── queries ─────────────────────────────

  async listPublicRooms() {
    const ids = await this.store.publicRoomIds();
    const rooms = await this.store.many(ids);
    const stale = ids.filter(
      (id) => !rooms.some((r) => r.id === id && r.status === 'WAITING'),
    );
    await this.store.removeStale('rooms:public', stale);
    return rooms
      .filter((r) => r.status === 'WAITING' && r.visibility === 'public')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({
        id: r.id,
        host: r.players[0],
        createdAt: r.createdAt,
        shotClockSeconds: r.shotClockSeconds,
      }));
  }

  async listActiveRooms() {
    const ids = await this.store.activeRoomIds();
    const rooms = await this.store.many(ids);
    await this.store.removeStale(
      'rooms:active',
      ids.filter((id) => !rooms.some((r) => r.id === id)),
    );
    return rooms.map((r) => ({
      id: r.id,
      status: r.status,
      visibility: r.visibility,
      mode: r.mode,
      ranked: r.ranked,
      players: r.players.map((p) => ({
        seat: p.seat,
        username: p.username,
        kind: p.kind,
        connected: p.connected,
      })),
      shots: r.game?.shotCount ?? 0,
      createdAt: r.createdAt,
    }));
  }

  async roomForUser(userId: string) {
    const id = await this.store.userRoom(userId);
    return id ? this.store.get(id) : null;
  }

  isMember(room: Room, userId: string) {
    return room.players.some((p) => p.userId === userId);
  }
}
