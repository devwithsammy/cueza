import type { Redis } from '../../lib/redis';

/**
 * Online presence: presence:<userId> is a set of socket ids with a TTL that
 * each instance refreshes for its live sockets, so a crashed instance's
 * sockets age out on their own.
 */
const TTL = 90;

export class Presence {
  constructor(private readonly redis: Redis) {}

  async add(userId: string, socketId: string) {
    await this.redis
      .multi()
      .sadd(`presence:${userId}`, socketId)
      .expire(`presence:${userId}`, TTL)
      .exec();
  }

  async remove(userId: string, socketId: string): Promise<number> {
    const [, [, left]] = (await this.redis
      .multi()
      .srem(`presence:${userId}`, socketId)
      .scard(`presence:${userId}`)
      .exec()) as [unknown, [unknown, number]];
    return left;
  }

  async refresh(userIds: string[]) {
    if (!userIds.length) return;
    const multi = this.redis.multi();
    for (const id of userIds) multi.expire(`presence:${id}`, TTL);
    await multi.exec();
  }

  async onlineMap(userIds: string[]): Promise<Record<string, boolean>> {
    if (!userIds.length) return {};
    const multi = this.redis.multi();
    for (const id of userIds) multi.scard(`presence:${id}`);
    const res = (await multi.exec()) ?? [];
    return Object.fromEntries(
      userIds.map((id, i) => [id, Number(res[i]?.[1] ?? 0) > 0]),
    );
  }

  async onlineCount(): Promise<number> {
    let cursor = '0';
    let count = 0;
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        'presence:*',
        'COUNT',
        500,
      );
      cursor = next;
      count += keys.length;
    } while (cursor !== '0');
    return count;
  }
}
