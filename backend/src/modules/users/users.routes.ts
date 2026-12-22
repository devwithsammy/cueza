import { Router } from 'express';
import { Types } from 'mongoose';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../../config';
import type { authMiddleware } from '../../lib/auth';
import { badRequest, notFound } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { makeLimiter } from '../../lib/rate-limit';
import type { Redis } from '../../lib/redis';
import { parse } from '../../lib/validate';
import { Match } from '../../models/match';
import { PlayerProfile, User } from '../../models/user';
import { publicUser } from '../auth/auth.service';
import { getEconomySettings } from '../progression/settings.service';
import { xpForLevel } from '../progression/xp';
import type { Presence } from '../social/presence';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024, files: 1 },
});

/** Detect the real image type from its first bytes; the client-supplied MIME type is not trusted. */
function sniffImage(buf: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return 'jpg';
  if (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  return null;
}

export const escapeRegex = (s: string) =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function profileView(userId: Types.ObjectId | string) {
  const [profile, { xp: xpCfg }] = await Promise.all([
    PlayerProfile.findOne({
      userId: new Types.ObjectId(String(userId)),
    }).lean(),
    getEconomySettings(),
  ]);
  if (!profile) return null;
  return {
    userId: String(profile.userId),
    username: profile.username,
    displayName: profile.displayName,
    avatar: profile.avatar ?? null,
    xp: profile.xp,
    level: profile.level,
    levelFloorXp: xpForLevel(profile.level, xpCfg.levelBase),
    nextLevelXp: xpForLevel(profile.level + 1, xpCfg.levelBase),
    rating: profile.rating,
    rank: profile.rank,
    wins: profile.wins,
    losses: profile.losses,
    totalMatches: profile.totalMatches,
    winRate: profile.winRate,
    winStreak: profile.winStreak,
    highestWinStreak: profile.highestWinStreak,
    preferredMode: profile.preferredMode,
    modeCounts: profile.modeCounts,
    stats: profile.stats,
    daily: profile.daily,
    createdAt: profile.createdAt,
  };
}

export function usersRoutes(
  redis: Redis,
  mw: ReturnType<typeof authMiddleware>,
  presence: Presence,
) {
  const r = Router();
  const writeLimiter = makeLimiter(redis, 'profile', 60 * 1000, 20);

  r.get('/me', mw.requireAuth, async (req, res) => {
    const user = await User.findById(req.user!.sub);
    if (!user) throw notFound('Account not found.');
    const profile = await PlayerProfile.findOne({ userId: user._id })
      .select('settings')
      .lean();
    res.json({
      user: publicUser(user),
      profile: await profileView(user._id),
      settings: profile?.settings,
    });
  });

  r.patch('/me', mw.requireAuth, writeLimiter, async (req, res) => {
    const body = parse(
      z.object({
        displayName: z.string().trim().min(2).max(32).optional(),
        preferredMode: z.enum(['online', 'computer', 'ai']).optional(),
        settings: z
          .object({
            sound: z.boolean().optional(),
            aimGuide: z.boolean().optional(),
            allowInvites: z.enum(['everyone', 'friends', 'nobody']).optional(),
          })
          .optional(),
      }),
      req.body,
    );
    const set: Record<string, unknown> = {};
    if (body.displayName) set.displayName = body.displayName;
    if (body.preferredMode) set.preferredMode = body.preferredMode;
    for (const [k, v] of Object.entries(body.settings ?? {}))
      set[`settings.${k}`] = v;
    await PlayerProfile.updateOne(
      { userId: new Types.ObjectId(req.user!.sub) },
      { $set: set },
    );
    res.json({ profile: await profileView(req.user!.sub) });
  });

  r.post(
    '/me/avatar',
    mw.requireAuth,
    writeLimiter,
    upload.single('avatar'),
    async (req, res) => {
      const file = req.file;
      if (!file) throw badRequest('Choose an image to upload.');
      const kind = sniffImage(file.buffer);
      if (!kind) throw badRequest('Avatars must be PNG, JPEG or WebP images.');
      const dir = path.resolve(config.uploadsDir, 'avatars');
      await mkdir(dir, { recursive: true });
      const name = `${req.user!.sub}-${randomBytes(6).toString('hex')}.${kind}`;
      await writeFile(path.join(dir, name), file.buffer);
      const url = `/uploads/avatars/${name}`;
      const user = await User.findById(req.user!.sub);
      if (!user) throw notFound();
      const previous = user.avatar;
      user.avatar = url;
      await user.save();
      await PlayerProfile.updateOne(
        { userId: user._id },
        { $set: { avatar: url } },
      );
      if (previous?.startsWith('/uploads/avatars/')) {
        await unlink(path.join(dir, path.basename(previous))).catch((error) =>
          logger.warn({ err: error }, 'Could not delete old avatar'),
        );
      }
      res.json({ avatar: url });
    },
  );

  r.get('/search', mw.requireAuth, async (req, res) => {
    const { q } = parse(
      z.object({ q: z.string().trim().min(2).max(20) }),
      req.query,
    );
    const profiles = await PlayerProfile.find({
      usernameLower: { $regex: `^${escapeRegex(q.toLowerCase())}` },
    })
      .select('userId username displayName avatar rating rank level')
      .limit(20)
      .lean();
    const online = await presence.onlineMap(
      profiles.map((p) => String(p.userId)),
    );
    res.json({
      players: profiles
        .filter((p) => String(p.userId) !== req.user!.sub)
        .map((p) => ({
          ...p,
          userId: String(p.userId),
          _id: undefined,
          online: online[String(p.userId)] ?? false,
        })),
    });
  });

  r.get('/:username', mw.optionalAuth, async (req, res) => {
    const profile = await PlayerProfile.findOne({
      usernameLower: String(req.params.username).toLowerCase(),
    })
      .select('userId')
      .lean();
    if (!profile) throw notFound('Player not found.');
    const user = await User.findById(profile.userId)
      .select('status createdAt')
      .lean();
    if (!user || user.status !== 'active') throw notFound('Player not found.');
    const online = await presence.onlineMap([String(profile.userId)]);
    res.json({
      profile: { ...(await profileView(profile.userId)), daily: undefined },
      online: online[String(profile.userId)] ?? false,
    });
  });

  r.get('/:username/stats', mw.optionalAuth, async (req, res) => {
    const profile = await PlayerProfile.findOne({
      usernameLower: String(req.params.username).toLowerCase(),
    }).lean();
    if (!profile) throw notFound('Player not found.');
    const matches = await Match.find({
      userIds: profile.userId,
      resultProcessed: true,
      status: { $ne: 'VOID' },
    })
      .sort({ completedAt: -1 })
      .limit(50)
      .lean();
    const mine = (m: (typeof matches)[number]) =>
      m.players.find((p) => String(p.userId) === String(profile.userId))!;
    const ratingHistory = matches
      .filter((m) => m.ranked && m.counted)
      .map((m) => ({ at: m.completedAt, rating: mine(m).ratingAfter }))
      .reverse();
    const recentForm = matches
      .slice(0, 10)
      .map((m) => (m.winnerSeat === mine(m).seat ? 'W' : 'L'));
    const byMode: Record<string, { played: number; won: number }> = {};
    for (const m of matches) {
      const k =
        m.gameMode === 'online' ? 'online' : `${m.gameMode}:${m.difficulty}`;
      byMode[k] ??= { played: 0, won: 0 };
      byMode[k].played++;
      if (m.winnerSeat === mine(m).seat) byMode[k].won++;
    }
    const shots = profile.stats?.shots ?? 0;
    res.json({
      profile: await profileView(profile.userId),
      ratingHistory,
      recentForm,
      byMode,
      averages: {
        ballsPerMatch: profile.totalMatches
          ? (profile.stats?.ballsPocketed ?? 0) / profile.totalMatches
          : 0,
        foulRate: shots ? (profile.stats?.fouls ?? 0) / shots : 0,
        potRate: shots ? (profile.stats?.ballsPocketed ?? 0) / shots : 0,
      },
      sampleSize: matches.length,
    });
  });

  return r;
}
