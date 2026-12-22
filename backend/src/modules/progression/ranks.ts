export interface RankTier {
  name: string;
  minRating: number;
}

export const DEFAULT_RANKS: RankTier[] = [
  { name: 'Rookie', minRating: 0 },
  { name: 'Amateur', minRating: 900 },
  { name: 'Contender', minRating: 1050 },
  { name: 'Skilled', minRating: 1200 },
  { name: 'Professional', minRating: 1350 },
  { name: 'Elite', minRating: 1500 },
  { name: 'Master', minRating: 1700 },
  { name: 'Grandmaster', minRating: 1900 },
];

export function rankFor(
  rating: number,
  tiers: RankTier[] = DEFAULT_RANKS,
): string {
  const sorted = [...tiers].sort((a, b) => a.minRating - b.minRating);
  let name = sorted[0]?.name ?? 'Rookie';
  for (const t of sorted) if (rating >= t.minRating) name = t.name;
  return name;
}

export function validateRanks(tiers: RankTier[]): string | null {
  if (tiers.length < 2) return 'At least two tiers are required.';
  const names = new Set(tiers.map((t) => t.name));
  if (names.size !== tiers.length) return 'Tier names must be unique.';
  const sorted = [...tiers].sort((a, b) => a.minRating - b.minRating);
  if (sorted[0].minRating !== 0) return 'The lowest tier must start at 0.';
  return null;
}
