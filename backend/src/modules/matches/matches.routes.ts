import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { authMiddleware } from '../../lib/auth';
import { notFound } from '../../lib/errors';
import { parse } from '../../lib/validate';
import { Match } from '../../models/match';

export function matchView(
  m: InstanceType<typeof Match> | Record<string, any>,
  viewerId?: string,
) {
  const me = viewerId
    ? m.players.find((p: any) => String(p.userId) === viewerId)
    : null;
  return {
    id: String(m._id),
    gameMode: m.gameMode,
    queue: m.queue,
    ranked: m.ranked,
    difficulty: m.difficulty,
    status: m.status,
    result: m.result,
    winnerSeat: m.winnerSeat,
    counted: m.counted,
    shotCount: m.shotCount,
    startedAt: m.startedAt,
    completedAt: m.completedAt,
    players: m.players.map((p: any) => ({
      seat: p.seat,
      kind: p.kind,
      userId: p.userId ? String(p.userId) : null,
      username: p.username,
      difficulty: p.difficulty,
      ratingBefore: p.ratingBefore,
      ratingAfter: p.ratingAfter,
      ratingChange: p.ratingChange,
      xpEarned: p.xpEarned,
      xpBreakdown: p.xpBreakdown,
      shots: p.shots,
      ballsPocketed: p.ballsPocketed,
      fouls: p.fouls,
    })),
    mySeat: me ? me.seat : null,
    won: me ? m.winnerSeat === me.seat : null,
  };
}

export function matchesRoutes(mw: ReturnType<typeof authMiddleware>) {
  const r = Router();

  r.get('/', mw.requireAuth, async (req, res) => {
    const q = parse(
      z.object({
        page: z.coerce.number().int().min(1).max(500).default(1),
        mode: z.enum(['all', 'online', 'computer', 'ai']).default('all'),
        userId: z.string().optional(),
      }),
      req.query,
    );
    const userId =
      q.userId && Types.ObjectId.isValid(q.userId) ? q.userId : req.user!.sub;
    const filter: Record<string, unknown> = {
      userIds: new Types.ObjectId(userId),
      resultProcessed: true,
    };
    if (q.mode !== 'all') filter.gameMode = q.mode;
    const pageSize = 20;
    const [items, total] = await Promise.all([
      Match.find(filter)
        .sort({ completedAt: -1 })
        .skip((q.page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      Match.countDocuments(filter),
    ]);
    res.json({
      matches: items.map((m) => matchView(m, userId)),
      total,
      page: q.page,
      pages: Math.ceil(total / pageSize),
    });
  });

  r.get('/:id', mw.requireAuth, async (req, res) => {
    if (!Types.ObjectId.isValid(String(req.params.id)))
      throw notFound('Match not found.');
    const m = await Match.findById(req.params.id).lean();
    if (!m) throw notFound('Match not found.');
    res.json({ match: matchView(m, req.user!.sub) });
  });

  return r;
}
