/**
 * Experience points. XP measures participation and is deliberately separate
 * from skill rating: grinding XP raises your level, never your rank.
 */
export interface XpConfig {
  completeMatch: number;
  win: number;
  /** Extra XP for beating a stronger opponent, per 100 rating points of difference. */
  upsetPer100: number;
  upsetMax: number;
  streakPerWin: number;
  streakMax: number;
  /** Multiplier for games against bots, by difficulty. */
  botMultiplier: Record<string, number>;
  dailyFirstWin: number;
  dailyThreeMatches: number;
  /** Matches shorter than this (total shots) earn nothing: stops quick-forfeit farming. */
  minShotsForXp: number;
  /** After this many completed games between the same two accounts in 24 hours, games stop counting. */
  maxPairGamesPerDay: number;
  levelBase: number;
}

export const DEFAULT_XP: XpConfig = {
  completeMatch: 40,
  win: 60,
  upsetPer100: 10,
  upsetMax: 50,
  streakPerWin: 10,
  streakMax: 50,
  botMultiplier: {
    easy: 0.3,
    medium: 0.45,
    hard: 0.6,
    expert: 0.8,
    beginner: 0.35,
    intermediate: 0.5,
    advanced: 0.65,
    professional: 0.85,
    master: 1,
  },
  dailyFirstWin: 100,
  dailyThreeMatches: 75,
  minShotsForXp: 6,
  maxPairGamesPerDay: 4,
  levelBase: 100,
};

export interface XpContext {
  won: boolean;
  /** Opponent rating (or bot strength) minus own rating. */
  ratingGap: number;
  /** Win streak *including* this match, if won. */
  streakAfter: number;
  botDifficulty: string | null;
  counted: boolean;
  /** Daily progress before this match. */
  daily: { day: string; matches: number; wins: number; claimed: string[] };
  today: string;
}

export interface XpAward {
  total: number;
  breakdown: { label: string; amount: number }[];
  daily: { day: string; matches: number; wins: number; claimed: string[] };
}

export function calculateXp(cfg: XpConfig, ctx: XpContext): XpAward {
  const daily =
    ctx.daily.day === ctx.today
      ? { ...ctx.daily, claimed: [...ctx.daily.claimed] }
      : { day: ctx.today, matches: 0, wins: 0, claimed: [] as string[] };
  if (!ctx.counted) return { total: 0, breakdown: [], daily };

  const breakdown: { label: string; amount: number }[] = [];
  const mult = ctx.botDifficulty
    ? (cfg.botMultiplier[ctx.botDifficulty] ?? 0.5)
    : 1;
  const add = (label: string, amount: number, scaled = true) => {
    const value = Math.round(scaled ? amount * mult : amount);
    if (value > 0) breakdown.push({ label, amount: value });
  };

  add('Match completed', cfg.completeMatch);
  if (ctx.won) {
    add('Victory', cfg.win);
    if (ctx.ratingGap > 0)
      add(
        'Beat a stronger opponent',
        Math.min(cfg.upsetMax, (ctx.ratingGap / 100) * cfg.upsetPer100),
      );
    if (ctx.streakAfter >= 2)
      add(
        `Win streak x${ctx.streakAfter}`,
        Math.min(cfg.streakMax, (ctx.streakAfter - 1) * cfg.streakPerWin),
      );
  }

  daily.matches += 1;
  if (ctx.won) daily.wins += 1;
  if (ctx.won && !daily.claimed.includes('first-win')) {
    daily.claimed.push('first-win');
    add('Daily challenge: first win', cfg.dailyFirstWin, false);
  }
  if (daily.matches >= 3 && !daily.claimed.includes('three-matches')) {
    daily.claimed.push('three-matches');
    add('Daily challenge: play 3 matches', cfg.dailyThreeMatches, false);
  }

  return {
    total: breakdown.reduce((s, b) => s + b.amount, 0),
    breakdown,
    daily,
  };
}

/** Level n needs levelBase * (n-1)^2 total XP: 100 XP for level 2, 400 for 3, 900 for 4 ... */
export function levelForXp(xp: number, base = DEFAULT_XP.levelBase): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / base)) + 1;
}

export function xpForLevel(level: number, base = DEFAULT_XP.levelBase): number {
  return base * (level - 1) ** 2;
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}
