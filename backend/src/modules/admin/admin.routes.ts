import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { SUSPENDED_SET, type authMiddleware } from '../../lib/auth';
import { badRequest, notFound } from '../../lib/errors';
import type { Redis } from '../../lib/redis';
import { parse } from '../../lib/validate';
import { IntegrityFlag, Match } from '../../models/match';
import { Season, Settings } from '../../models/settings';
import { Report } from '../../models/social';
import { PlayerProfile, Session, User } from '../../models/user';
import { logoutAll } from '../auth/auth.service';
import { matchView } from '../matches/matches.routes';
import type { MatchmakingService } from '../matchmaking/matchmaking.service';
import { validateRanks } from '../progression/ranks';
import { invalidateSeasonCache } from '../progression/results.service';
import {
  getEconomySettings,
  invalidateEconomyCache,
} from '../progression/settings.service';
import type { RoomService } from '../rooms/room.service';
import type { Presence } from '../social/presence';
import { escapeRegex } from '../users/users.routes';

const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid id.');
  return new Types.ObjectId(id);
};

export function adminRoutes(deps: {
  redis: Redis;
  mw: ReturnType<typeof authMiddleware>;
  rooms: RoomService;
  matchmaking: MatchmakingService;
  presence: Presence;
  disconnectUser: (userId: string) => void;
}) {
  const r = Router();
  r.use(deps.mw.requireAdmin);

  r.get('/stats', async (_req, res) => {
    const day = new Date(Date.now() - 86400 * 1000);
    const [
      users,
      newUsers,
      matches,
      matchesToday,
      openReports,
      flags,
      active,
      online,
      queue,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ createdAt: { $gte: day } }),
      Match.countDocuments({ resultProcessed: true }),
      Match.countDocuments({ completedAt: { $gte: day } }),
      Report.countDocuments({ status: 'open' }),
      IntegrityFlag.countDocuments({ reviewed: false }),
      deps.rooms.listActiveRooms(),
      deps.presence.onlineCount(),
      deps.matchmaking.stats(),
    ]);
    const byMode = await Match.aggregate([
      { $match: { resultProcessed: true } },
      { $group: { _id: '$gameMode', count: { $sum: 1 } } },
    ]);
    res.json({
      users,
      newUsers,
      matches,
      matchesToday,
      openReports,
      flags,
      activeRooms: active.length,
      online,
      queue,
      byMode,
    });
  });

  r.get('/users', async (req, res) => {
    const q = parse(
      z.object({
        q: z.string().trim().max(254).optional(),
        status: z.enum(['active', 'suspended']).optional(),
        page: z.coerce.number().int().min(1).default(1),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.q) {
      const rx = `^${escapeRegex(q.q.toLowerCase())}`;
      filter.$or = [
        { usernameLower: { $regex: rx } },
        { email: { $regex: rx } },
      ];
    }
    const [users, total] = await Promise.all([
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * 25)
        .limit(25)
        .lean(),
      User.countDocuments(filter),
    ]);
    const profiles = new Map(
      (
        await PlayerProfile.find({
          userId: { $in: users.map((u) => u._id) },
        }).lean()
      ).map((p) => [String(p.userId), p]),
    );
    res.json({
      total,
      pages: Math.ceil(total / 25),
      users: users.map((u) => {
        const p = profiles.get(String(u._id));
        return {
          id: String(u._id),
          username: u.username,
          email: u.email,
          status: u.status,
          role: u.role,
          emailVerified: u.emailVerified,
          createdAt: u.createdAt,
          rating: p?.rating,
          totalMatches: p?.totalMatches,
          xp: p?.xp,
        };
      }),
    });
  });

  r.patch('/users/:id/status', async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum(['active', 'suspended']),
        reason: z.string().trim().max(300).optional(),
      }),
      req.body,
    );
    const id = oid(String(req.params.id));
    if (String(id) === req.user!.sub)
      throw badRequest('You cannot change your own status.');
    const user = await User.findByIdAndUpdate(
      id,
      {
        $set: {
          status: body.status,
          suspendedReason:
            body.status === 'suspended' ? (body.reason ?? null) : null,
        },
      },
      { returnDocument: 'after' },
    );
    if (!user) throw notFound('User not found.');
    if (body.status === 'suspended') {
      await deps.redis.sadd(SUSPENDED_SET, String(id));
      await logoutAll(String(id));
      deps.disconnectUser(String(id));
      const room = await deps.rooms.roomForUser(String(id));
      if (room?.status === 'PLAYING')
        await deps.rooms
          .concede(String(id), room.id)
          .catch(() => deps.rooms.leaveRoom(String(id), room.id));
      await deps.matchmaking.leave(String(id));
    } else {
      await deps.redis.srem(SUSPENDED_SET, String(id));
    }
    res.json({ id: String(user._id), status: user.status });
  });

  r.get('/matches', async (req, res) => {
    const q = parse(
      z.object({
        page: z.coerce.number().int().min(1).default(1),
        status: z.string().optional(),
        userId: z.string().optional(),
      }),
      req.query,
    );
    const filter: Record<string, unknown> = {};
    if (q.status) filter.status = q.status;
    if (q.userId) filter.userIds = oid(q.userId);
    const [items, total] = await Promise.all([
      Match.find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * 25)
        .limit(25)
        .lean(),
      Match.countDocuments(filter),
    ]);
    res.json({
      total,
      pages: Math.ceil(total / 25),
      matches: items.map((m) => matchView(m)),
    });
  });

  r.get('/reports', async (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(['open', 'actioned', 'dismissed']).default('open'),
      }),
      req.query,
    );
    const reports = await Report.find({ status: q.status })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const ids = reports.flatMap((r) => [r.reporterId, r.reportedId]);
    const names = new Map(
      (
        await User.find({ _id: { $in: ids } })
          .select('username status')
          .lean()
      ).map((u) => [String(u._id), u]),
    );
    res.json({
      reports: reports.map((r) => ({
        id: String(r._id),
        reason: r.reason,
        details: r.details,
        status: r.status,
        createdAt: r.createdAt,
        matchId: r.matchId ? String(r.matchId) : null,
        reporter: {
          id: String(r.reporterId),
          username: names.get(String(r.reporterId))?.username,
        },
        reported: {
          id: String(r.reportedId),
          username: names.get(String(r.reportedId))?.username,
          status: names.get(String(r.reportedId))?.status,
        },
        resolution: r.resolution,
      })),
    });
  });

  r.patch('/reports/:id', async (req, res) => {
    const body = parse(
      z.object({
        status: z.enum(['actioned', 'dismissed']),
        resolution: z.string().trim().max(500).optional(),
      }),
      req.body,
    );
    const report = await Report.findByIdAndUpdate(
      oid(String(req.params.id)),
      {
        $set: {
          status: body.status,
          resolution: body.resolution ?? null,
          resolvedBy: oid(req.user!.sub),
        },
      },
      { returnDocument: 'after' },
    );
    if (!report) throw notFound('Report not found.');
    res.json({ id: String(report._id), status: report.status });
  });

  r.get('/flags', async (_req, res) => {
    const flags = await IntegrityFlag.find({ reviewed: false })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const names = new Map(
      (
        await User.find({
          _id: { $in: flags.map((f) => f.userId).filter(Boolean) },
        })
          .select('username')
          .lean()
      ).map((u) => [String(u._id), u.username]),
    );
    res.json({
      flags: flags.map((f) => ({
        id: String(f._id),
        type: f.type,
        roomId: f.roomId,
        details: f.details,
        createdAt: f.createdAt,
        user: f.userId
          ? { id: String(f.userId), username: names.get(String(f.userId)) }
          : null,
      })),
    });
  });

  r.post('/flags/:id/review', async (req, res) => {
    await IntegrityFlag.updateOne(
      { _id: oid(String(req.params.id)) },
      { $set: { reviewed: true } },
    );
    res.json({ reviewed: true });
  });

  r.get('/rooms', async (_req, res) => {
    res.json({ rooms: await deps.rooms.listActiveRooms() });
  });

  r.get('/matchmaking', async (_req, res) => {
    res.json({ pools: await deps.matchmaking.stats() });
  });

  r.get('/settings', async (_req, res) => {
    res.json(await getEconomySettings());
  });

  r.put('/settings', async (req, res) => {
    const body = parse(
      z.object({
        xp: z
          .object({
            completeMatch: z.number().int().min(0).max(1000),
            win: z.number().int().min(0).max(1000),
            upsetPer100: z.number().min(0).max(500),
            upsetMax: z.number().int().min(0).max(2000),
            streakPerWin: z.number().int().min(0).max(500),
            streakMax: z.number().int().min(0).max(2000),
            dailyFirstWin: z.number().int().min(0).max(5000),
            dailyThreeMatches: z.number().int().min(0).max(5000),
            minShotsForXp: z.number().int().min(0).max(50),
            maxPairGamesPerDay: z.number().int().min(1).max(100),
            levelBase: z.number().int().min(10).max(10000),
            botMultiplier: z.record(z.string(), z.number().min(0).max(3)),
          })
          .partial()
          .optional(),
        ranks: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(30),
              minRating: z.number().int().min(0).max(5000),
            }),
          )
          .max(20)
          .optional(),
      }),
      req.body,
    );
    if (body.ranks) {
      const err = validateRanks(body.ranks);
      if (err) throw badRequest(err);
    }
    const current = await getEconomySettings();
    await Settings.updateOne(
      { key: 'global' },
      {
        $set: {
          ...(body.xp ? { xp: { ...current.xp, ...body.xp } } : {}),
          ...(body.ranks
            ? {
                ranks: [...body.ranks].sort(
                  (a, b) => a.minRating - b.minRating,
                ),
              }
            : {}),
          updatedBy: oid(req.user!.sub),
        },
      },
      { upsert: true },
    );
    invalidateEconomyCache();
    res.json(await getEconomySettings());
  });

  r.get('/seasons', async (_req, res) => {
    res.json({ seasons: await Season.find().sort({ number: -1 }).lean() });
  });

  /** Start a new season: the current one is closed, its stats are kept for history. */
  r.post('/seasons', async (req, res) => {
    const { name } = parse(
      z.object({ name: z.string().trim().min(2).max(60).optional() }),
      req.body ?? {},
    );
    const last = await Season.findOne().sort({ number: -1 }).lean();
    const number = (last?.number ?? 0) + 1;
    await Season.updateMany(
      { active: true },
      { $set: { active: false, endsAt: new Date() } },
    );
    const season = await Season.create({
      name: name ?? `Season ${number}`,
      number,
      active: true,
    });
    invalidateSeasonCache();
    res.status(201).json({ season });
  });

  r.get('/sessions/:userId', async (req, res) => {
    const sessions = await Session.find({
      userId: oid(String(req.params.userId)),
      revokedAt: null,
    })
      .sort({ lastUsedAt: -1 })
      .limit(20)
      .lean();
    res.json({
      sessions: sessions.map((s) => ({
        id: String(s._id),
        ip: s.ip,
        userAgent: s.userAgent,
        lastUsedAt: s.lastUsedAt,
      })),
    });
  });

  return r;
}
