/**
 * Room state lives in Redis, never in process memory, so any backend
 * instance can serve any player and an instance can restart mid-match.
 *
 * Keys
 *   room:<id>            JSON room document
 *   room:code:<CODE>     -> room id (private invitation codes)
 *   rooms:public         set of public WAITING room ids
 *   rooms:active         set of room ids that are not finished (admin monitoring)
 *   user:room:<userId>   -> room id the user is committed to (one at a time)
 *   lock:room:<id>       short-lived mutex while a room is being changed
 *   timers               sorted set of due jobs (see TimerQueue)
 *   reconnect:<token>    -> {userId, roomId}
 */
import { randomUUID } from 'node:crypto';
import { logger } from '../../lib/logger';
import type { Redis } from '../../lib/redis';
import type { Room } from './types';

const ROOM_TTL_SECONDS = 60 * 60 * 6;
const FINISHED_TTL_SECONDS = 60 * 30;

const RELEASE_LOCK = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

export class RoomStore {
  constructor(private readonly redis: Redis) {}

  async get(id: string): Promise<Room | null> {
    const raw = await this.redis.get(`room:${id}`);
    return raw ? (JSON.parse(raw) as Room) : null;
  }

  async save(room: Room): Promise<void> {
    room.updatedAt = Date.now();
    const finished = ['COMPLETED', 'CANCELLED', 'ABANDONED'].includes(
      room.status,
    );
    const multi = this.redis
      .multi()
      .set(
        `room:${room.id}`,
        JSON.stringify(room),
        'EX',
        finished ? FINISHED_TTL_SECONDS : ROOM_TTL_SECONDS,
      );
    if (room.visibility === 'public' && room.status === 'WAITING')
      multi.sadd('rooms:public', room.id);
    else multi.srem('rooms:public', room.id);
    if (finished) multi.srem('rooms:active', room.id);
    else multi.sadd('rooms:active', room.id);
    if (room.visibility === 'private') {
      if (finished) multi.del(`room:code:${room.code}`);
      else multi.set(`room:code:${room.code}`, room.id, 'EX', ROOM_TTL_SECONDS);
    }
    await multi.exec();
  }

  async idForCode(code: string): Promise<string | null> {
    return this.redis.get(`room:code:${code.toUpperCase()}`);
  }

  async publicRoomIds(): Promise<string[]> {
    return this.redis.smembers('rooms:public');
  }

  async activeRoomIds(): Promise<string[]> {
    return this.redis.smembers('rooms:active');
  }

  async many(ids: string[]): Promise<Room[]> {
    if (ids.length === 0) return [];
    const raws = await this.redis.mget(ids.map((id) => `room:${id}`));
    return raws
      .filter((r): r is string => !!r)
      .map((r) => JSON.parse(r) as Room);
  }

  async removeStale(setKey: 'rooms:public' | 'rooms:active', ids: string[]) {
    if (ids.length) await this.redis.srem(setKey, ...ids);
  }

  /** Commit a user to a room. Fails if they are already committed elsewhere. */
  async claimUser(userId: string, roomId: string): Promise<boolean> {
    const ok = await this.redis.set(
      `user:room:${userId}`,
      roomId,
      'EX',
      ROOM_TTL_SECONDS,
      'NX',
    );
    if (ok === 'OK') return true;
    return (await this.redis.get(`user:room:${userId}`)) === roomId;
  }

  async userRoom(userId: string): Promise<string | null> {
    return this.redis.get(`user:room:${userId}`);
  }

  /** Release only if the user is still committed to this room. */
  async releaseUser(userId: string, roomId: string): Promise<void> {
    await this.redis.eval(
      `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`,
      1,
      `user:room:${userId}`,
      roomId,
    );
  }

  /**
   * Run `fn` while holding the room's lock. Changes to one room are
   * serialised across all instances, which is what makes duplicated or
   * concurrent shots/joins safe.
   */
  async withLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const key = `lock:room:${roomId}`;
    const token = randomUUID();
    const started = Date.now();
    for (;;) {
      const ok = await this.redis.set(key, token, 'PX', 10_000, 'NX');
      if (ok === 'OK') break;
      if (Date.now() - started > 8_000)
        throw new Error(`Timed out waiting for room lock ${roomId}`);
      await new Promise((r) => setTimeout(r, 15 + Math.random() * 25));
    }
    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_LOCK, 1, key, token);
    }
  }

  async createReconnectToken(token: string, userId: string, roomId: string) {
    await this.redis.set(
      `reconnect:${token}`,
      JSON.stringify({ userId, roomId }),
      'EX',
      ROOM_TTL_SECONDS,
    );
  }

  async readReconnectToken(
    token: string,
  ): Promise<{ userId: string; roomId: string } | null> {
    const raw = await this.redis.get(`reconnect:${token}`);
    return raw ? JSON.parse(raw) : null;
  }

  async pushChat(roomId: string, message: unknown) {
    await this.redis
      .multi()
      .rpush(`chat:${roomId}`, JSON.stringify(message))
      .ltrim(`chat:${roomId}`, -50, -1)
      .expire(`chat:${roomId}`, 86400)
      .exec();
  }

  async chatHistory(roomId: string): Promise<unknown[]> {
    return (await this.redis.lrange(`chat:${roomId}`, 0, -1)).map((m) =>
      JSON.parse(m),
    );
  }
}

/**
 * Distributed timers. Jobs sit in a Redis sorted set scored by due time;
 * every instance polls, and ZREM decides which instance gets to run a job, so
 * each timer fires exactly once even with many instances.
 */
export class TimerQueue {
  private handle: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly redis: Redis,
    private readonly handler: (job: string) => Promise<void>,
    private readonly intervalMs = 250,
  ) {}

  async schedule(job: string, dueAt: number) {
    await this.redis.zadd('timers', dueAt, job);
  }

  async cancel(job: string) {
    await this.redis.zrem('timers', job);
  }

  start() {
    if (this.handle) return;
    this.handle = setInterval(() => void this.poll(), this.intervalMs);
  }

  stop() {
    if (this.handle) clearInterval(this.handle);
    this.handle = null;
  }

  async poll() {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.redis.zrangebyscore(
        'timers',
        0,
        Date.now(),
        'LIMIT',
        0,
        50,
      );
      for (const job of due) {
        if ((await this.redis.zrem('timers', job)) === 1) {
          // Not awaited in sequence: a slow bot turn must not delay other rooms' timers.
          void this.handler(job).catch((error) =>
            logger.error({ err: error, job }, 'Timer job failed'),
          );
        }
      }
    } catch (error) {
      logger.error({ err: error }, 'Timer poll failed');
    } finally {
      this.running = false;
    }
  }
}
