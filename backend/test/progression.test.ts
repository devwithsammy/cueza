import { describe, expect, it } from 'vitest';
import { ratingWindow } from '../src/modules/matchmaking/matchmaking.service';
import {
  DEFAULT_RANKS,
  rankFor,
  validateRanks,
} from '../src/modules/progression/ranks';
import { elo, eloExpected, kFactor } from '../src/modules/progression/rating';
import {
  calculateXp,
  DEFAULT_XP,
  levelForXp,
  xpForLevel,
} from '../src/modules/progression/xp';
import { cleanChat } from '../src/modules/social/chat';

const daily = {
  day: '2026-12-07',
  matches: 0,
  wins: 0,
  claimed: [] as string[],
};

describe('Elo', () => {
  it('expected score is 0.5 for equal ratings and symmetric', () => {
    expect(eloExpected(1200, 1200)).toBeCloseTo(0.5);
    expect(eloExpected(1400, 1200) + eloExpected(1200, 1400)).toBeCloseTo(1);
    expect(eloExpected(1600, 1200)).toBeCloseTo(0.909, 2);
  });

  it('winner gains what the loser loses for equal K', () => {
    const r = elo.update(
      { rating: 1500, ratedMatches: 50 },
      { rating: 1500, ratedMatches: 50 },
    );
    expect(r.winner - 1500).toBe(12);
    expect(1500 - r.loser).toBe(12);
  });

  it('an upset moves ratings more than an expected result', () => {
    const upset = elo.update(
      { rating: 1200, ratedMatches: 50 },
      { rating: 1600, ratedMatches: 50 },
    );
    const expected = elo.update(
      { rating: 1600, ratedMatches: 50 },
      { rating: 1200, ratedMatches: 50 },
    );
    expect(upset.winner - 1200).toBeGreaterThan(expected.winner - 1600);
  });

  it('new players use a higher K-factor and ratings never fall below 100', () => {
    expect(kFactor({ rating: 1000, ratedMatches: 3 })).toBe(40);
    expect(kFactor({ rating: 2100, ratedMatches: 300 })).toBe(16);
    expect(
      elo.update(
        { rating: 2000, ratedMatches: 0 },
        { rating: 100, ratedMatches: 0 },
      ).loser,
    ).toBe(100);
  });
});

describe('ranks', () => {
  it('maps ratings to tiers', () => {
    expect(rankFor(0)).toBe('Rookie');
    expect(rankFor(1000)).toBe('Amateur');
    expect(rankFor(1350)).toBe('Professional');
    expect(rankFor(2500)).toBe('Grandmaster');
  });
  it('validates admin tier configuration', () => {
    expect(validateRanks(DEFAULT_RANKS)).toBeNull();
    expect(
      validateRanks([
        { name: 'A', minRating: 10 },
        { name: 'B', minRating: 20 },
      ]),
    ).toMatch(/start at 0/);
    expect(
      validateRanks([
        { name: 'A', minRating: 0 },
        { name: 'A', minRating: 20 },
      ]),
    ).toMatch(/unique/);
  });
});

describe('XP', () => {
  const base = {
    won: false,
    ratingGap: 0,
    streakAfter: 0,
    botDifficulty: null,
    counted: true,
    daily,
    today: '2026-12-07',
  };

  it('awards completion XP to the loser and win XP to the winner', () => {
    const lost = calculateXp(DEFAULT_XP, base);
    const won = calculateXp(DEFAULT_XP, {
      ...base,
      won: true,
      streakAfter: 1,
      daily: { ...daily, claimed: ['first-win'] },
    });
    expect(lost.total).toBe(DEFAULT_XP.completeMatch);
    expect(won.total).toBe(DEFAULT_XP.completeMatch + DEFAULT_XP.win);
  });

  it('adds upset, streak and daily bonuses', () => {
    const r = calculateXp(DEFAULT_XP, {
      ...base,
      won: true,
      ratingGap: 300,
      streakAfter: 4,
    });
    const labels = r.breakdown.map((b) => b.label);
    expect(labels).toContain('Beat a stronger opponent');
    expect(labels).toContain('Win streak x4');
    expect(labels).toContain('Daily challenge: first win');
    expect(
      r.breakdown.find((b) => b.label === 'Beat a stronger opponent')!.amount,
    ).toBe(30);
  });

  it('caps the upset and streak bonuses', () => {
    const r = calculateXp(DEFAULT_XP, {
      ...base,
      won: true,
      ratingGap: 5000,
      streakAfter: 50,
      daily: { ...daily, claimed: ['first-win'] },
    });
    expect(r.breakdown.find((b) => b.label.startsWith('Beat'))!.amount).toBe(
      DEFAULT_XP.upsetMax,
    );
    expect(
      r.breakdown.find((b) => b.label.startsWith('Win streak'))!.amount,
    ).toBe(DEFAULT_XP.streakMax);
  });

  it('scales bot games by difficulty', () => {
    const easy = calculateXp(DEFAULT_XP, { ...base, botDifficulty: 'easy' });
    const master = calculateXp(DEFAULT_XP, {
      ...base,
      botDifficulty: 'master',
    });
    expect(easy.total).toBeLessThan(master.total);
  });

  it('gives nothing for uncounted matches (farming, too short, abandoned)', () => {
    expect(
      calculateXp(DEFAULT_XP, { ...base, won: true, counted: false }).total,
    ).toBe(0);
  });

  it('claims each daily challenge once per day and resets on a new day', () => {
    let d = daily;
    let total = 0;
    for (let i = 0; i < 3; i++) {
      const r = calculateXp(DEFAULT_XP, { ...base, daily: d });
      d = r.daily;
      total += r.breakdown.filter((b) => b.label.startsWith('Daily')).length;
    }
    expect(total).toBe(1); // three-matches bonus on the 3rd match only
    const nextDay = calculateXp(DEFAULT_XP, {
      ...base,
      daily: d,
      today: '2026-12-08',
    });
    expect(nextDay.daily.matches).toBe(1);
  });

  it('level curve is monotonic and consistent with xpForLevel', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    for (let level = 1; level < 30; level++)
      expect(levelForXp(xpForLevel(level))).toBe(level);
  });
});

describe('matchmaking window', () => {
  it('widens with waiting time and is capped', () => {
    expect(ratingWindow(0)).toBe(75);
    expect(ratingWindow(10_000)).toBe(175);
    expect(ratingWindow(10 * 60_000)).toBe(600);
  });
});

describe('chat filter', () => {
  it('cleans, masks and rejects', () => {
    expect(cleanChat('  nice   shot ')).toEqual({
      ok: true,
      text: 'nice shot',
    });
    expect(cleanChat('what the fuck')).toEqual({
      ok: true,
      text: 'what the ****',
    });
    expect(cleanChat('visit https://spam.example')).toMatchObject({
      ok: false,
    });
    expect(cleanChat('   ')).toMatchObject({ ok: false });
    expect(cleanChat('x'.repeat(201))).toMatchObject({ ok: false });
  });
});
