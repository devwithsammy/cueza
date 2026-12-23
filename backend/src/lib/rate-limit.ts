import rateLimit, { type Options } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type { Redis } from './redis';

/** HTTP rate limiters backed by Redis, so limits hold across all instances. */
export function makeLimiter(
  redis: Redis | null,
  prefix: string,
  windowMs: number,
  limit: number,
  extra: Partial<Options> = {},
) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many requests. Please slow down.' },
    ...(redis
      ? {
          store: new RedisStore({
            prefix: `rl:${prefix}:`,
            sendCommand: (command: string, ...args: string[]) =>
              redis.call(command, ...args) as Promise<RedisReply>,
          }),
        }
      : {}),
    ...extra,
  });
}

/** Fixed-window counter for socket events and sign-ins: returns false once `limit` is exceeded in `windowSeconds`. */
export async function allowEvent(
  redis: Redis,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const k = `rl:ev:${key}`;
  const [[, count]] = (await redis
    .multi()
    .incr(k)
    .expire(k, windowSeconds, 'NX')
    .exec()) as [[unknown, number], unknown];
  return count <= limit;
}

/** Forget what `allowEvent` has counted for `key`. */
export async function clearEvent(redis: Redis, key: string): Promise<void> {
  await redis.del(`rl:ev:${key}`);
}
