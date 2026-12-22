/**
 * Matchmaking.
 *
 * Redis keys (per pool: "ranked" or "casual")
 *   mm:q:<pool>        sorted set: userId scored by rating
 *   mm:t:<pool>        hash: userId -> join time (ms)
 *   mm:player:<user>   -> pool; exists while the user is queued (one queue at a time)
 *
 * Pairing runs inside a Lua script, which Redis executes atomically: the
 * script checks the searcher is still queued, picks the closest-rated other
 * player inside the allowed window and removes both from the queue in one
 * step. Two instances (or two simultaneous requests) can therefore never pair
 * the same player twice or pair a player with themselves.
 *
 * The acceptable rating gap starts narrow and widens the longer a player
 * waits. A periodic sweep (guarded by a short Redis lock so only one instance
 * runs it at a time) retries everyone as their windows grow.
 *
 * Note: keys are built inside the script, which is fine for a single Redis or
 * Sentinel setup. For Redis Cluster, wrap the pool in a hash tag.
 */
import { GameError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import type { Redis } from '../../lib/redis';

export type Pool = 'ranked' | 'casual';
export const POOLS: Pool[] = ['ranked', 'casual'];

const PAIR_SCRIPT = `
local queue = KEYS[1]
local times = KEYS[2]
local uid = ARGV[1]
local rating = tonumber(ARGV[2])
local window = tonumber(ARGV[3])
if not redis.call('ZSCORE', queue, uid) then return nil end
local candidates = redis.call('ZRANGEBYSCORE', queue, rating - window, rating + window, 'WITHSCORES')
local best = nil
local bestGap = nil
for i = 1, #candidates, 2 do
  local other = candidates[i]
  if other ~= uid then
    local gap = math.abs(tonumber(candidates[i + 1]) - rating)
    if bestGap == nil or gap < bestGap then
      best = other
      bestGap = gap
    end
  end
end
if not best then return nil end
redis.call('ZREM', queue, uid, best)
redis.call('HDEL', times, uid, best)
redis.call('DEL', 'mm:player:' .. uid, 'mm:player:' .. best)
return best
`;

export interface WindowPolicy {
  base: number;
  growthPerSecond: number;
  max: number;
}

export const DEFAULT_WINDOW: WindowPolicy = {
  base: 75,
  growthPerSecond: 10,
  max: 600,
};

export function ratingWindow(
  waitedMs: number,
  policy = DEFAULT_WINDOW,
): number {
  return Math.min(
    policy.max,
    policy.base + (waitedMs / 1000) * policy.growthPerSecond,
  );
}

export type OnPaired = (a: string, b: string, pool: Pool) => Promise<void>;

export class MatchmakingService {
  private sweepHandle: NodeJS.Timeout | null = null;

  constructor(
    private readonly redis: Redis,
    private readonly onPaired: OnPaired,
    private readonly policy: WindowPolicy = DEFAULT_WINDOW,
  ) {}

  async join(
    userId: string,
    rating: number,
    pool: Pool,
  ): Promise<{ queued: boolean }> {
    const set = await this.redis.set(
      `mm:player:${userId}`,
      pool,
      'EX',
      3600,
      'NX',
    );
    if (set !== 'OK')
      throw new GameError(
        'ALREADY_QUEUED',
        'You are already searching for a match.',
      );
    await this.redis
      .multi()
      .zadd(`mm:q:${pool}`, rating, userId)
      .hset(`mm:t:${pool}`, userId, Date.now())
      .exec();
    await this.tryPair(userId, pool);
    return { queued: true };
  }

  async leave(userId: string): Promise<boolean> {
    const pool = (await this.redis.get(`mm:player:${userId}`)) as Pool | null;
    if (!pool) return false;
    await this.redis
      .multi()
      .zrem(`mm:q:${pool}`, userId)
      .hdel(`mm:t:${pool}`, userId)
      .del(`mm:player:${userId}`)
      .exec();
    return true;
  }

  async status(userId: string) {
    const pool = (await this.redis.get(`mm:player:${userId}`)) as Pool | null;
    if (!pool) return null;
    const joined = Number(await this.redis.hget(`mm:t:${pool}`, userId));
    const waited = Date.now() - joined;
    return {
      pool,
      waitedMs: waited,
      window: Math.round(ratingWindow(waited, this.policy)),
    };
  }

  /** Try to find an opponent for one queued player. Returns the opponent id if paired. */
  async tryPair(userId: string, pool: Pool): Promise<string | null> {
    const [rating, joined] = await Promise.all([
      this.redis.zscore(`mm:q:${pool}`, userId),
      this.redis.hget(`mm:t:${pool}`, userId),
    ]);
    if (rating === null || joined === null) return null;
    const window = ratingWindow(Date.now() - Number(joined), this.policy);
    const other = (await this.redis.eval(
      PAIR_SCRIPT,
      2,
      `mm:q:${pool}`,
      `mm:t:${pool}`,
      userId,
      rating,
      window,
    )) as string | null;
    if (!other) return null;
    // Older player first, so the room creator order is stable.
    await this.onPaired(other, userId, pool);
    return other;
  }

  async sweep() {
    const lock = await this.redis.set('mm:sweep-lock', '1', 'PX', 1500, 'NX');
    if (lock !== 'OK') return;
    for (const pool of POOLS) {
      const waiting = await this.redis.hgetall(`mm:t:${pool}`);
      const ordered = Object.entries(waiting).sort(
        (a, b) => Number(a[1]) - Number(b[1]),
      );
      for (const [userId] of ordered) {
        try {
          await this.tryPair(userId, pool);
        } catch (error) {
          logger.error(
            { err: error, userId },
            'Matchmaking sweep failed for user',
          );
        }
      }
    }
  }

  start(intervalMs = 2000) {
    if (this.sweepHandle) return;
    this.sweepHandle = setInterval(
      () =>
        void this.sweep().catch((error) =>
          logger.error({ err: error }, 'Matchmaking sweep failed'),
        ),
      intervalMs,
    );
  }

  stop() {
    if (this.sweepHandle) clearInterval(this.sweepHandle);
    this.sweepHandle = null;
  }

  async stats() {
    const out: Record<string, { waiting: number; oldestWaitMs: number }> = {};
    for (const pool of POOLS) {
      const times = Object.values(await this.redis.hgetall(`mm:t:${pool}`)).map(
        Number,
      );
      out[pool] = {
        waiting: times.length,
        oldestWaitMs: times.length ? Date.now() - Math.min(...times) : 0,
      };
    }
    return out;
  }
}
