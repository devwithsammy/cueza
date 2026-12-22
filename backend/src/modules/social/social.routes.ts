import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { authMiddleware } from '../../lib/auth';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { makeLimiter } from '../../lib/rate-limit';
import type { Redis } from '../../lib/redis';
import { parse } from '../../lib/validate';
import { Block, Friendship, Notification, Report } from '../../models/social';
import { PlayerProfile, User } from '../../models/user';
import { pairKeyOf } from '../progression/results.service';
import type { Presence } from './presence';

export type Push = (userId: string, event: string, payload: unknown) => void;

export async function notify(
  push: Push,
  userId: string,
  type: 'friend-request' | 'friend-accepted' | 'match-invite' | 'system',
  data: Record<string, unknown>,
) {
  const doc = await Notification.create({
    userId: new Types.ObjectId(userId),
    type,
    data,
  });
  push(userId, 'notification', {
    id: String(doc._id),
    type,
    data,
    read: false,
    createdAt: doc.createdAt,
  });
}

/**
 * End whatever is between two players: a friendship, or a request that was
 * never answered. An unanswered request takes its notification with it, so the
 * recipient is not asked to respond to something that no longer exists.
 */
async function endFriendship(push: Push, a: string, b: string) {
  const f = await Friendship.findOneAndDelete({ pairKey: pairKeyOf(a, b) });
  if (f?.status !== 'pending') return;
  const notices = await Notification.find({
    userId: f.recipientId,
    type: 'friend-request',
    'data.userId': String(f.requesterId),
  })
    .select('_id')
    .lean();
  if (!notices.length) return;
  const ids = notices.map((n) => n._id);
  await Notification.deleteMany({ _id: { $in: ids } });
  push(String(f.recipientId), 'notification:removed', { ids: ids.map(String) });
}

const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw badRequest('Unknown player.');
  return new Types.ObjectId(id);
};

async function card(userIds: Types.ObjectId[], presence: Presence) {
  const profiles = await PlayerProfile.find({ userId: { $in: userIds } })
    .select('userId username displayName avatar rating rank level')
    .lean();
  const online = await presence.onlineMap(
    profiles.map((p) => String(p.userId)),
  );
  return new Map(
    profiles.map((p) => [
      String(p.userId),
      {
        userId: String(p.userId),
        username: p.username,
        displayName: p.displayName,
        avatar: p.avatar ?? null,
        rating: p.rating,
        rank: p.rank,
        level: p.level,
        online: online[String(p.userId)] ?? false,
      },
    ]),
  );
}

export function socialRoutes(
  redis: Redis,
  mw: ReturnType<typeof authMiddleware>,
  presence: Presence,
  push: Push,
) {
  const r = Router();
  const spam = makeLimiter(redis, 'social', 60 * 1000, 20);
  r.use(mw.requireAuth);

  // ── Friends ──
  r.get('/friends', async (req, res) => {
    const me = oid(req.user!.sub);
    const docs = await Friendship.find({
      $or: [{ requesterId: me }, { recipientId: me }],
    }).lean();
    const otherOf = (f: (typeof docs)[number]) =>
      String(f.requesterId) === req.user!.sub ? f.recipientId : f.requesterId;
    const cards = await card(docs.map(otherOf), presence);
    const view = (f: (typeof docs)[number]) => ({
      id: String(f._id),
      status: f.status,
      since: f.updatedAt,
      player: cards.get(String(otherOf(f))),
    });
    res.json({
      friends: docs
        .filter((f) => f.status === 'accepted')
        .map(view)
        .filter((f) => f.player)
        .sort((a, b) => Number(b.player!.online) - Number(a.player!.online)),
      incoming: docs
        .filter(
          (f) =>
            f.status === 'pending' && String(f.recipientId) === req.user!.sub,
        )
        .map(view),
      outgoing: docs
        .filter(
          (f) =>
            f.status === 'pending' && String(f.requesterId) === req.user!.sub,
        )
        .map(view),
    });
  });

  r.post('/friends/requests', spam, async (req, res) => {
    const { username } = parse(
      z.object({ username: z.string().trim().min(3).max(20) }),
      req.body,
    );
    const target = await User.findOne({
      usernameLower: username.toLowerCase(),
      status: 'active',
    })
      .select('_id username')
      .lean();
    if (!target) throw notFound('No player with that username.');
    const me = req.user!.sub;
    const them = String(target._id);
    if (me === them) throw badRequest('You cannot add yourself.');
    if (
      await Block.exists({
        $or: [
          { blockerId: oid(me), blockedId: target._id },
          { blockerId: target._id, blockedId: oid(me) },
        ],
      })
    ) {
      throw badRequest('You cannot add this player.');
    }
    const key = pairKeyOf(me, them);
    const existing = await Friendship.findOne({ pairKey: key });
    if (existing?.status === 'accepted')
      throw conflict('You are already friends.');
    if (existing && String(existing.requesterId) === me)
      throw conflict('Request already sent.');
    if (existing) {
      // They had already asked us: accept.
      existing.status = 'accepted';
      await existing.save();
      await notify(push, them, 'friend-accepted', {
        from: req.user!.username,
        userId: me,
      });
      res.json({ status: 'accepted' });
      return;
    }
    try {
      await Friendship.create({
        requesterId: oid(me),
        recipientId: target._id,
        pairKey: key,
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000)
        throw conflict('Request already exists.');
      throw error;
    }
    await notify(push, them, 'friend-request', {
      from: req.user!.username,
      userId: me,
    });
    res.status(201).json({ status: 'pending' });
  });

  r.post('/friends/requests/:id/:action', async (req, res) => {
    const { id, action } = parse(
      z.object({ id: z.string(), action: z.enum(['accept', 'reject']) }),
      req.params,
    );
    const f = await Friendship.findOne({
      _id: oid(id),
      recipientId: oid(req.user!.sub),
      status: 'pending',
    });
    if (!f) throw notFound('Friend request not found.');
    if (action === 'accept') {
      f.status = 'accepted';
      await f.save();
      await notify(push, String(f.requesterId), 'friend-accepted', {
        from: req.user!.username,
        userId: req.user!.sub,
      });
    } else {
      await f.deleteOne();
    }
    res.json({ status: action === 'accept' ? 'accepted' : 'rejected' });
  });

  r.delete('/friends/:userId', async (req, res) => {
    await endFriendship(
      push,
      req.user!.sub,
      String(oid(String(req.params.userId))),
    );
    res.json({ removed: true });
  });

  // ── Blocks ──
  r.get('/blocks', async (req, res) => {
    const docs = await Block.find({ blockerId: oid(req.user!.sub) }).lean();
    const cards = await card(
      docs.map((d) => d.blockedId),
      presence,
    );
    res.json({
      blocked: docs.map((d) => cards.get(String(d.blockedId))).filter(Boolean),
    });
  });

  r.post('/blocks', spam, async (req, res) => {
    const { userId } = parse(z.object({ userId: z.string() }), req.body);
    if (userId === req.user!.sub)
      throw badRequest('You cannot block yourself.');
    await Block.updateOne(
      { blockerId: oid(req.user!.sub), blockedId: oid(userId) },
      { $setOnInsert: {} },
      { upsert: true },
    );
    await endFriendship(push, req.user!.sub, userId);
    res.status(201).json({ blocked: true });
  });

  r.delete('/blocks/:userId', async (req, res) => {
    await Block.deleteOne({
      blockerId: oid(req.user!.sub),
      blockedId: oid(String(req.params.userId)),
    });
    res.json({ blocked: false });
  });

  // ── Reports ──
  r.post(
    '/reports',
    makeLimiter(redis, 'reports', 60 * 60 * 1000, 10),
    async (req, res) => {
      const body = parse(
        z.object({
          userId: z.string(),
          reason: z.enum(['cheating', 'abuse', 'spam', 'name', 'other']),
          details: z.string().trim().max(1000).optional(),
          matchId: z.string().optional(),
        }),
        req.body,
      );
      if (body.userId === req.user!.sub)
        throw badRequest('You cannot report yourself.');
      if (!(await User.exists({ _id: oid(body.userId) })))
        throw notFound('Player not found.');
      await Report.create({
        reporterId: oid(req.user!.sub),
        reportedId: oid(body.userId),
        reason: body.reason,
        details: body.details ?? '',
        matchId:
          body.matchId && Types.ObjectId.isValid(body.matchId)
            ? new Types.ObjectId(body.matchId)
            : null,
      });
      res
        .status(201)
        .json({ message: 'Thanks. Our moderators will review this report.' });
    },
  );

  // ── Notifications ──
  r.get('/notifications', async (req, res) => {
    const docs = await Notification.find({ userId: oid(req.user!.sub) })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();
    res.json({
      notifications: docs.map((d) => ({
        id: String(d._id),
        type: d.type,
        data: d.data,
        read: d.read,
        createdAt: d.createdAt,
      })),
      unread: docs.filter((d) => !d.read).length,
    });
  });

  r.post('/notifications/read', async (req, res) => {
    await Notification.updateMany(
      { userId: oid(req.user!.sub), read: false },
      { $set: { read: true } },
    );
    res.json({ ok: true });
  });

  return r;
}
