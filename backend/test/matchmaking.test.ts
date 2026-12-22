import Redis from 'ioredis';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MatchmakingService } from '../src/modules/matchmaking/matchmaking.service';
import { REDIS_URL } from './helpers';

const redis = new Redis(REDIS_URL);
afterAll(() => redis.disconnect());

function service(pairs: [string, string][]) {
  return new MatchmakingService(redis, async (a, b) => {
    pairs.push([a, b]);
  });
}

describe('matchmaking (Redis integration)', () => {
  beforeEach(async () => {
    await redis.flushdb();
  });

  it('pairs two players with similar ratings', async () => {
    const pairs: [string, string][] = [];
    const mm = service(pairs);
    await mm.join('alice', 1000, 'ranked');
    expect(pairs).toHaveLength(0);
    await mm.join('bob', 1030, 'ranked');
    expect(pairs).toEqual([['alice', 'bob']]);
    expect(await mm.status('alice')).toBeNull();
  });

  it('does not pair players outside the window until the window has grown', async () => {
    const pairs: [string, string][] = [];
    const mm = new MatchmakingService(
      redis,
      async (a, b) => void pairs.push([a, b]),
      { base: 50, growthPerSecond: 1000, max: 600 },
    );
    await mm.join('low', 1000, 'ranked');
    await mm.join('high', 1400, 'ranked');
    expect(pairs).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 400));
    await mm.sweep();
    expect(pairs).toHaveLength(1);
  });

  it('never pairs a player with themselves and rejects double queueing', async () => {
    const pairs: [string, string][] = [];
    const mm = service(pairs);
    await mm.join('solo', 1000, 'ranked');
    await expect(mm.join('solo', 1000, 'ranked')).rejects.toThrow(
      /already searching/,
    );
    await expect(mm.join('solo', 1000, 'casual')).rejects.toThrow(
      /already searching/,
    );
    await mm.sweep();
    expect(pairs).toHaveLength(0);
  });

  it('keeps pools separate', async () => {
    const pairs: [string, string][] = [];
    const mm = service(pairs);
    await mm.join('r1', 1000, 'ranked');
    await mm.join('c1', 1000, 'casual');
    expect(pairs).toHaveLength(0);
  });

  it('pairs every player exactly once under heavy concurrency (two competing instances)', async () => {
    const pairs: [string, string][] = [];
    const instanceA = service(pairs);
    const instanceB = service(pairs);
    const players = Array.from({ length: 40 }, (_, i) => `p${i}`);
    await Promise.all(
      players.map((p, i) =>
        (i % 2 ? instanceA : instanceB).join(p, 1000 + (i % 5) * 10, 'ranked'),
      ),
    );
    await Promise.all([instanceA.sweep(), instanceB.sweep()]);
    const seen = players.flatMap(() => []);
    for (const [a, b] of pairs) {
      expect(a).not.toBe(b);
      seen.push(a, b);
    }
    expect(new Set(seen).size).toBe(seen.length); // nobody matched twice
    expect(seen.length).toBe(40); // everybody matched
  });

  it('leaving the queue removes the player', async () => {
    const pairs: [string, string][] = [];
    const mm = service(pairs);
    await mm.join('quitter', 1000, 'ranked');
    expect(await mm.leave('quitter')).toBe(true);
    await mm.join('other', 1000, 'ranked');
    expect(pairs).toHaveLength(0);
    expect(await mm.leave('quitter')).toBe(false);
  });
});
