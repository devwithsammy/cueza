/**
 * Skill rating.
 *
 * The RatingSystem interface keeps the rest of the code independent of the
 * algorithm, so Elo can later be swapped for Glicko-2 (profiles already store
 * a ratingDeviation field for that).
 */
export interface RatingInput {
  rating: number;
  ratedMatches: number;
}

export interface RatingSystem {
  /** Returns the new ratings for a decisive game between a (winner) and b (loser). */
  update(
    winner: RatingInput,
    loser: RatingInput,
  ): { winner: number; loser: number };
  expectedScore(a: number, b: number): number;
}

/** Probability that a player rated `a` beats a player rated `b`. */
export function eloExpected(a: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - a) / 400));
}

/** K-factor: new players move faster, established strong players slower. */
export function kFactor(p: RatingInput): number {
  if (p.ratedMatches < 30) return 40;
  if (p.rating >= 2000) return 16;
  return 24;
}

export const elo: RatingSystem = {
  expectedScore: eloExpected,
  update(winner, loser) {
    const ew = eloExpected(winner.rating, loser.rating);
    const el = 1 - ew;
    const w = winner.rating + kFactor(winner) * (1 - ew);
    const l = loser.rating + kFactor(loser) * (0 - el);
    return { winner: Math.round(w), loser: Math.max(100, Math.round(l)) };
  },
};

export const ratingSystem: RatingSystem = elo;
