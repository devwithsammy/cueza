/**
 * Match records, rewards and ratings (the MongoDB side of MatchGateway).
 *
 * Exactly-once guarantees
 * 1. Rewards are computed from data captured when the match started (ratings
 *    snapshot in the room) plus the profile at finalisation time.
 * 2. A single atomic `findOneAndUpdate({resultProcessed: false})` claims the
 *    match. Only the caller that wins the claim continues; everyone else reads
 *    the stored result. This makes duplicate result submissions harmless.
 * 3. Each profile update is guarded by `appliedMatchIds: {$ne: matchId}`, so
 *    re-applying (crash recovery, retries) can never double-count.
 * 4. With MONGO_TRANSACTIONS=1 (replica set) steps 2–3 also run in one
 *    transaction. `reconcileRewards()` at startup finishes any match whose
 *    rewards were claimed but not fully applied.
 */
import { BOT_STRENGTH, type BotDifficulty, type Seat } from '@tamatsuki/engine';
import { Types, type ClientSession } from 'mongoose';
import { logger } from '../../lib/logger';
import { withTransaction } from '../../lib/transactions';
import { IntegrityFlag, Match } from '../../models/match';
import { Season, SeasonStat } from '../../models/settings';
import { Block, Friendship } from '../../models/social';
import { PlayerProfile, User } from '../../models/user';
import type {
  FinalizeInput,
  MatchGateway,
  PlayerCard,
  Room,
  RoomResult,
} from '../rooms/types';
import { rankFor } from './ranks';
import { ratingSystem } from './rating';
import { getEconomySettings } from './settings.service';
import { calculateXp, levelForXp, utcDay } from './xp';

const oid = (id: string) => new Types.ObjectId(id);
export const pairKeyOf = (a: string, b: string) => [a, b].sort().join(':');

let seasonCache: { id: Types.ObjectId; at: number } | null = null;
export async function activeSeasonId(): Promise<Types.ObjectId> {
  if (seasonCache && Date.now() - seasonCache.at < 60_000)
    return seasonCache.id;
  let season = await Season.findOne({ active: true })
    .sort({ number: -1 })
    .lean();
  if (!season) {
    await Season.updateOne(
      { number: 1 },
      { $setOnInsert: { name: 'Season 1', number: 1, active: true } },
      { upsert: true },
    );
    season = await Season.findOne({ active: true }).sort({ number: -1 }).lean();
  }
  seasonCache = { id: season!._id, at: Date.now() };
  return season!._id;
}
export function invalidateSeasonCache() {
  seasonCache = null;
}

async function loadPlayer(userId: string): Promise<PlayerCard | null> {
  if (!Types.ObjectId.isValid(userId)) return null;
  const [user, profile] = await Promise.all([
    User.findById(userId).select('status username avatar').lean(),
    PlayerProfile.findOne({ userId: oid(userId) }).lean(),
  ]);
  if (!user || user.status !== 'active' || !profile) return null;
  return {
    userId,
    username: profile.username,
    displayName: profile.displayName,
    avatar: profile.avatar ?? null,
    rating: profile.rating,
    rank: profile.rank,
    level: profile.level,
  };
}

async function createMatch(room: Room) {
  const humans = room.players.filter((p) => p.kind === 'human' && p.userId);
  const bot = room.players.find((p) => p.kind !== 'human');
  const seasonId = await activeSeasonId();
  const doc = await Match.findOneAndUpdate(
    { roomId: room.id },
    {
      $setOnInsert: {
        roomId: room.id,
        gameMode: room.mode,
        queue: room.queue,
        ranked: room.ranked,
        difficulty: bot?.difficulty ?? null,
        status: 'PLAYING',
        seasonId,
        userIds: humans.map((h) => oid(h.userId!)),
        pairKey:
          humans.length === 2
            ? pairKeyOf(humans[0].userId!, humans[1].userId!)
            : null,
        players: room.players.map((p) => ({
          seat: p.seat,
          kind: p.kind,
          userId: p.userId ? oid(p.userId) : null,
          username: p.username,
          difficulty: p.difficulty,
          ratingBefore: p.kind === 'human' ? p.rating : null,
        })),
        startedAt: new Date(),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  return { matchId: String(doc._id) };
}

function resultFromMatch(match: InstanceType<typeof Match>): RoomResult {
  return {
    winnerSeat: (match.winnerSeat ?? null) as Seat | null,
    reason: match.result ?? '',
    abandonedBy: (match.abandonedBy ?? null) as Seat | null,
    counted: match.counted,
    players: match.players.map((p) => ({
      seat: p.seat as Seat,
      ratingBefore: p.ratingBefore ?? null,
      ratingAfter: p.ratingAfter ?? null,
      ratingChange: p.ratingChange ?? 0,
      xpEarned: p.xpEarned ?? 0,
      xpBreakdown: (p.xpBreakdown ?? []).map((b) => ({
        label: b.label ?? '',
        amount: b.amount ?? 0,
      })),
      rankAfter: p.rankAfter ?? null,
      levelAfter: p.levelAfter ?? null,
    })),
  };
}

async function finalize(input: FinalizeInput): Promise<RoomResult> {
  const { room, winnerSeat, reason, abandonedBy } = input;
  const existing = await Match.findOne({ roomId: room.id });
  if (!existing) throw new Error(`No match record for room ${room.id}`);
  if (existing.resultProcessed) {
    if (!existing.rewardsApplied) await applyRewards(String(existing._id));
    return resultFromMatch(existing);
  }

  const { xp: xpCfg, ranks } = await getEconomySettings();
  const shotCount = room.game?.shotCount ?? 0;
  const humans = room.players.filter((p) => p.kind === 'human' && p.userId);
  const profiles = new Map(
    (
      await PlayerProfile.find({
        userId: { $in: humans.map((h) => oid(h.userId!)) },
      }).lean()
    ).map((p) => [String(p.userId), p]),
  );

  // Void: the game ended (abandoned) before it really started. No winner, no rewards.
  const isVoid =
    winnerSeat === null ||
    (abandonedBy !== null && shotCount < xpCfg.minShotsForXp);
  let counted = !isVoid;
  const flags: {
    userId: string | null;
    type: string;
    details: Record<string, unknown>;
  }[] = [];

  // Anti-farming: the same two accounts playing each other over and over.
  if (counted && humans.length === 2) {
    const pairKey = pairKeyOf(humans[0].userId!, humans[1].userId!);
    const recent = await Match.countDocuments({
      pairKey,
      // Includes conceded and abandoned games: they move ratings and XP too
      counted: true,
      completedAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) },
    });
    if (recent >= xpCfg.maxPairGamesPerDay) {
      counted = false;
      for (const h of humans)
        flags.push({
          userId: h.userId,
          type: 'pair-farming',
          details: { pairKey, recent },
        });
    }
  }

  // Ratings (ranked matchmaking games between two humans only)
  const ratings = new Map<Seat, { before: number; after: number }>();
  if (counted && room.ranked && humans.length === 2 && winnerSeat !== null) {
    const w = room.players[winnerSeat];
    const l = room.players[winnerSeat === 0 ? 1 : 0];
    const wp = profiles.get(w.userId!);
    const lp = profiles.get(l.userId!);
    const next = ratingSystem.update(
      { rating: w.rating, ratedMatches: wp?.ratedMatches ?? 0 },
      { rating: l.rating, ratedMatches: lp?.ratedMatches ?? 0 },
    );
    ratings.set(w.seat, { before: w.rating, after: next.winner });
    ratings.set(l.seat, { before: l.rating, after: next.loser });
  }

  const today = utcDay();
  const players = room.players.map((p) => {
    const base = {
      seat: p.seat,
      kind: p.kind,
      userId: p.userId ? oid(p.userId) : null,
      username: p.username,
      difficulty: p.difficulty,
    };
    const stats = {
      shots: room.stats.shots[p.seat],
      ballsPocketed: room.stats.pocketed[p.seat],
      fouls: room.stats.fouls[p.seat],
    };
    if (p.kind !== 'human' || !p.userId) {
      return {
        ...base,
        ...stats,
        ratingBefore: null,
        ratingAfter: null,
        ratingChange: 0,
        xpEarned: 0,
        xpBreakdown: [],
        rankAfter: null,
        levelAfter: null,
      };
    }
    const profile = profiles.get(p.userId);
    const opponent = room.players[p.seat === 0 ? 1 : 0];
    const won = winnerSeat === p.seat;
    const r = ratings.get(p.seat);
    const ratingNow = profile?.rating ?? p.rating;
    const ratingAfter = r ? ratingNow + (r.after - r.before) : ratingNow;
    const opponentStrength =
      opponent.kind === 'human'
        ? opponent.rating
        : (BOT_STRENGTH[opponent.difficulty as BotDifficulty] ?? 1000);
    const award = calculateXp(xpCfg, {
      won,
      ratingGap: opponentStrength - p.rating,
      streakAfter: won ? (profile?.winStreak ?? 0) + 1 : 0,
      botDifficulty: opponent.kind === 'human' ? null : opponent.difficulty,
      counted:
        counted && shotCount >= xpCfg.minShotsForXp && abandonedBy !== p.seat,
      daily: (profile?.daily as never) ?? {
        day: '',
        matches: 0,
        wins: 0,
        claimed: [],
      },
      today,
    });
    const xpAfter = (profile?.xp ?? 0) + award.total;
    return {
      ...base,
      ...stats,
      ratingBefore: p.rating,
      ratingAfter,
      ratingChange: r ? r.after - r.before : 0,
      xpEarned: award.total,
      xpBreakdown: award.breakdown,
      rankAfter: rankFor(ratingAfter, ranks),
      levelAfter: levelForXp(xpAfter, xpCfg.levelBase),
      daily: award.daily,
    };
  });

  const winner = winnerSeat !== null ? room.players[winnerSeat] : null;
  const loser =
    winnerSeat !== null ? room.players[winnerSeat === 0 ? 1 : 0] : null;
  const status = isVoid
    ? 'VOID'
    : abandonedBy !== null
      ? 'ABANDONED'
      : 'COMPLETED';

  const claimed = await withTransaction(async (session) => {
    const doc = await Match.findOneAndUpdate(
      { _id: existing._id, resultProcessed: false },
      {
        $set: {
          status,
          winnerSeat: isVoid ? null : winnerSeat,
          winner: !isVoid && winner?.userId ? oid(winner.userId) : null,
          loser: !isVoid && loser?.userId ? oid(loser.userId) : null,
          result: reason,
          abandonedBy,
          counted: counted && !isVoid,
          shotCount,
          completedAt: new Date(),
          resultProcessed: true,
          players: players.map((p) => {
            const { daily: _d, ...rest } = p as typeof p & { daily?: unknown };
            return rest;
          }),
        },
      },
      { returnDocument: 'after', session },
    );
    if (!doc) return null;
    // Daily progress is stored on the profile together with the rewards.
    await applyRewards(
      String(doc._id),
      session,
      new Map(
        players
          .filter((p) => 'daily' in p)
          .map((p) => [p.seat, (p as { daily: unknown }).daily]),
      ),
    );
    return doc;
  });

  if (!claimed) {
    // Somebody else finalised this match first: return what they stored.
    const stored = await Match.findOne({ roomId: room.id });
    return resultFromMatch(stored!);
  }
  for (const f of flags)
    await gateway.flag(f.userId, room.id, f.type, f.details);
  return resultFromMatch(claimed);
}

/**
 * Apply a finalised match to every human profile and season table. Safe to
 * call any number of times: each profile is only updated if the match id is
 * not yet in its appliedMatchIds list.
 */
export async function applyRewards(
  matchId: string,
  session?: ClientSession,
  dailyBySeat?: Map<number, unknown>,
) {
  const match = await Match.findById(matchId).session(session ?? null);
  if (!match || !match.resultProcessed || match.rewardsApplied) return;
  const { xp: xpCfg } = await getEconomySettings();
  const seasonId = match.seasonId ?? (await activeSeasonId());
  const isVoid = match.status === 'VOID';

  for (const p of match.players) {
    if (p.kind !== 'human' || !p.userId) continue;
    const won = match.winnerSeat === p.seat;
    const decided = !isVoid;
    const pipeline = [
      {
        $set: {
          xp: { $add: ['$xp', p.xpEarned ?? 0] },
          rating: { $add: ['$rating', p.ratingChange ?? 0] },
          ratedMatches: {
            $add: ['$ratedMatches', match.ranked && match.counted ? 1 : 0],
          },
          wins: { $add: ['$wins', decided && won ? 1 : 0] },
          losses: { $add: ['$losses', decided && !won ? 1 : 0] },
          totalMatches: { $add: ['$totalMatches', decided ? 1 : 0] },
          winStreak: decided
            ? won
              ? { $add: ['$winStreak', 1] }
              : 0
            : '$winStreak',
          [`modeCounts.${match.gameMode}`]: {
            $add: [{ $ifNull: [`$modeCounts.${match.gameMode}`, 0] }, 1],
          },
          'stats.shots': {
            $add: [{ $ifNull: ['$stats.shots', 0] }, p.shots ?? 0],
          },
          'stats.ballsPocketed': {
            $add: [
              { $ifNull: ['$stats.ballsPocketed', 0] },
              p.ballsPocketed ?? 0,
            ],
          },
          'stats.fouls': {
            $add: [{ $ifNull: ['$stats.fouls', 0] }, p.fouls ?? 0],
          },
          appliedMatchIds: {
            $slice: [
              {
                $concatArrays: [
                  { $ifNull: ['$appliedMatchIds', []] },
                  [matchId],
                ],
              },
              -200,
            ],
          },
          ...(dailyBySeat?.has(p.seat)
            ? { daily: { $literal: dailyBySeat.get(p.seat) } }
            : {}),
        },
      },
      {
        $set: {
          highestWinStreak: { $max: ['$highestWinStreak', '$winStreak'] },
          winRate: {
            $cond: [
              { $gt: ['$totalMatches', 0] },
              { $divide: ['$wins', '$totalMatches'] },
              0,
            ],
          },
          level: {
            $add: [
              { $floor: { $sqrt: { $divide: ['$xp', xpCfg.levelBase] } } },
              1,
            ],
          },
          ...(p.rankAfter ? { rank: p.rankAfter } : {}),
        },
      },
    ];
    const res = await PlayerProfile.collection.updateOne(
      { userId: p.userId, appliedMatchIds: { $ne: matchId } },
      pipeline,
      { session },
    );
    if (res.modifiedCount === 1) {
      await updatePreferredMode(p.userId, session);
      if (decided)
        await updateSeasonStat(
          seasonId,
          p.userId,
          p.username,
          won,
          p.xpEarned ?? 0,
          p.ratingChange ?? 0,
          session,
        );
    }
  }
  await Match.updateOne(
    { _id: match._id },
    { $set: { rewardsApplied: true } },
    { session },
  );
}

async function updatePreferredMode(
  userId: Types.ObjectId,
  session?: ClientSession,
) {
  const p = await PlayerProfile.findOne({ userId })
    .select('modeCounts')
    .session(session ?? null)
    .lean();
  if (!p?.modeCounts) return;
  const counts = p.modeCounts as Record<string, number>;
  const preferred = (['online', 'computer', 'ai'] as const).reduce((a, b) =>
    (counts[b] ?? 0) > (counts[a] ?? 0) ? b : a,
  );
  await PlayerProfile.updateOne(
    { userId },
    { $set: { preferredMode: preferred } },
    { session },
  );
}

async function updateSeasonStat(
  seasonId: Types.ObjectId,
  userId: Types.ObjectId,
  username: string,
  won: boolean,
  xp: number,
  ratingChange: number,
  session?: ClientSession,
) {
  const profile = await PlayerProfile.findOne({ userId })
    .select('rating')
    .session(session ?? null)
    .lean();
  await SeasonStat.collection.updateOne(
    { seasonId, userId },
    [
      {
        $set: {
          seasonId,
          userId,
          username,
          usernameLower: username.toLowerCase(),
          rating: profile?.rating ?? 1000,
          ratingChange: {
            $add: [{ $ifNull: ['$ratingChange', 0] }, ratingChange],
          },
          xp: { $add: [{ $ifNull: ['$xp', 0] }, xp] },
          wins: { $add: [{ $ifNull: ['$wins', 0] }, won ? 1 : 0] },
          losses: { $add: [{ $ifNull: ['$losses', 0] }, won ? 0 : 1] },
          totalMatches: { $add: [{ $ifNull: ['$totalMatches', 0] }, 1] },
          winStreak: won ? { $add: [{ $ifNull: ['$winStreak', 0] }, 1] } : 0,
        },
      },
      {
        $set: {
          highestWinStreak: {
            $max: [{ $ifNull: ['$highestWinStreak', 0] }, '$winStreak'],
          },
          winRate: { $divide: ['$wins', '$totalMatches'] },
        },
      },
    ],
    { upsert: true, session },
  );
}

/** Finish any match whose result was claimed but whose rewards were not fully applied (e.g. after a crash). */
export async function reconcileRewards() {
  const pending = await Match.find({
    resultProcessed: true,
    rewardsApplied: false,
  })
    .select('_id')
    .limit(500)
    .lean();
  for (const m of pending) {
    try {
      await applyRewards(String(m._id));
    } catch (error) {
      logger.error(
        { err: error, matchId: m._id },
        'Failed to reconcile match rewards',
      );
    }
  }
  if (pending.length)
    logger.info({ count: pending.length }, 'Reconciled match rewards');
}

export const gateway: MatchGateway = {
  loadPlayer,
  createMatch,
  finalize,
  async flag(userId, roomId, type, details) {
    await IntegrityFlag.create({
      userId: userId ? oid(userId) : null,
      roomId,
      type,
      details,
    });
  },
  async isBlocked(a, b) {
    if (!Types.ObjectId.isValid(a) || !Types.ObjectId.isValid(b)) return false;
    const n = await Block.countDocuments({
      $or: [
        { blockerId: oid(a), blockedId: oid(b) },
        { blockerId: oid(b), blockedId: oid(a) },
      ],
    });
    return n > 0;
  },
  async areFriends(a, b) {
    const f = await Friendship.findOne({
      pairKey: pairKeyOf(a, b),
      status: 'accepted',
    }).lean();
    return !!f;
  },
};
