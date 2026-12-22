import { Settings } from '../../models/settings';
import { DEFAULT_RANKS, type RankTier } from './ranks';
import { DEFAULT_XP, type XpConfig } from './xp';

export interface EconomySettings {
  xp: XpConfig;
  ranks: RankTier[];
}

let cache: { value: EconomySettings; at: number } | null = null;
const TTL = 30_000;

/** Admin-configurable settings merged over the defaults (cached for 30 s per instance). */
export async function getEconomySettings(): Promise<EconomySettings> {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  const doc = await Settings.findOne({ key: 'global' }).lean();
  const value: EconomySettings = {
    xp: {
      ...DEFAULT_XP,
      ...((doc?.xp as Partial<XpConfig>) ?? {}),
      botMultiplier: {
        ...DEFAULT_XP.botMultiplier,
        ...((doc?.xp as Partial<XpConfig>)?.botMultiplier ?? {}),
      },
    },
    ranks: doc?.ranks?.length ? (doc.ranks as RankTier[]) : DEFAULT_RANKS,
  };
  cache = { value, at: Date.now() };
  return value;
}

export function invalidateEconomyCache() {
  cache = null;
}
