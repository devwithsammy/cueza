/**
 * Leaderboards: all-time boards read player profiles; seasonal boards read the
 * per-season SeasonStat rows. Starting a new season never deletes anything, so
 * history stays queryable by season id.
 */
import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { authMiddleware } from '../../lib/auth';
import type { Redis } from '../../lib/redis';
import { parse } from '../../lib/validate';
import { Season, SeasonStat } from '../../models/settings';
import { PlayerProfile } from '../../models/user';
import { activeSeasonId } from '../progression/results.service';
import { escapeRegex } from '../users/users.routes';

export const CATEGORIES = {
  rating: 'rating',
  wins: 'wins',
  winRate: 'winRate',
  streak: 'highestWinStreak',
  matches: 'totalMatches',
  xp: 'xp',
} as const;
export type Category = keyof typeof CATEGORIES;
const MIN_MATCHES_FOR_WIN_RATE = 10;
const PAGE_SIZE = 25;

async function scope(category: Category, season: string) {
  const field = CATEGORIES[category];
  const seasonal = season !== 'all-time';
  const seasonId = seasonal
    ? season === 'current'
      ? await activeSeasonId()
      : new Types.ObjectId(season)
    : null;
  const Model: any = seasonal ? SeasonStat : PlayerProfile;
  const minMatches =
    category === 'winRate'
      ? MIN_MATCHES_FOR_WIN_RATE
      : category === 'xp'
        ? 0
        : 1;
  const base: Record<string, unknown> = {
    ...(seasonal ? { seasonId } : {}),
    totalMatches: { $gte: minMatches },
  };
  return { field, Model, base };
}

/** Where the viewer stands on a board (ties share a position). */
export async function viewerStanding(
  category: Category,
  season: string,
  viewerId: string,
) {
  const { field, Model, base } = await scope(category, season);
  const mine: any = await Model.findOne({
    ...base,
    userId: new Types.ObjectId(viewerId),
  }).lean();
  if (!mine) return null;
  return {
    position:
      (await Model.countDocuments({ ...base, [field]: { $gt: mine[field] } })) +
      1,
    value: mine[field],
  };
}

export async function leaderboard(opts: {
  category: Category;
  season: string;
  page: number;
  search?: string;
}) {
  const { field, Model, base } = await scope(opts.category, opts.season);
  const filter = opts.search
    ? {
        ...base,
        usernameLower: { $regex: `^${escapeRegex(opts.search.toLowerCase())}` },
      }
    : base;

  const [rows, total] = await Promise.all([
    Model.find(filter)
      .sort({ [field]: -1, _id: 1 })
      .skip((opts.page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    Model.countDocuments(filter),
  ]);

  const position = async (value: number) =>
    (await Model.countDocuments({ ...base, [field]: { $gt: value } })) + 1;
  const userIds = rows.map((r: any) => r.userId);
  const profiles = new Map(
    (
      await PlayerProfile.find({ userId: { $in: userIds } })
        .select('userId displayName avatar rank rating level')
        .lean()
    ).map((p) => [String(p.userId), p]),
  );

  const entries = await Promise.all(
    rows.map(async (r: any, i: number) => {
      const p = profiles.get(String(r.userId));
      return {
        position: opts.search
          ? await position(r[field])
          : (opts.page - 1) * PAGE_SIZE + i + 1,
        userId: String(r.userId),
        username: r.username,
        displayName: p?.displayName ?? r.username,
        avatar: p?.avatar ?? null,
        rank: p?.rank ?? 'Rookie',
        rating: r.rating,
        level: p?.level ?? 1,
        wins: r.wins,
        losses: r.losses,
        totalMatches: r.totalMatches,
        winRate: r.winRate,
        highestWinStreak: r.highestWinStreak,
        xp: r.xp,
        value: r[field],
      };
    }),
  );

  return {
    category: opts.category,
    season: opts.season,
    page: opts.page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    entries,
    me: null as null | { position: number; value: number },
  };
}

export function leaderboardRoutes(
  redis: Redis,
  mw: ReturnType<typeof authMiddleware>,
) {
  const r = Router();
  r.get('/', mw.optionalAuth, async (req, res) => {
    const q = parse(
      z.object({
        category: z
          .enum(Object.keys(CATEGORIES) as [Category, ...Category[]])
          .default('rating'),
        season: z
          .string()
          .regex(/^(all-time|current|[a-f0-9]{24})$/)
          .default('all-time'),
        page: z.coerce.number().int().min(1).max(400).default(1),
        search: z.string().trim().max(20).optional(),
      }),
      req.query,
    );
    const cacheKey = `lb:${q.category}:${q.season}:${q.page}`;
    let board: any = null;
    if (!q.search) {
      const cached = await redis.get(cacheKey);
      if (cached) board = JSON.parse(cached);
    }
    if (!board) {
      board = await leaderboard({ ...q, search: q.search || undefined });
      if (!q.search) await redis.set(cacheKey, JSON.stringify(board), 'EX', 20);
    }
    if (req.user)
      board.me = await viewerStanding(q.category, q.season, req.user.sub);
    res.json(board);
  });

  r.get('/seasons', async (_req, res) => {
    const seasons = await Season.find().sort({ number: -1 }).lean();
    res.json({
      seasons: seasons.map((s) => ({
        id: String(s._id),
        name: s.name,
        number: s.number,
        active: s.active,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
      })),
    });
  });
  return r;
}
