/**
 * Integration tests that need a real MongoDB. They run when TEST_MONGODB_URI
 * is set (for example `docker compose up -d mongo redis` and
 * TEST_MONGODB_URI=mongodb://127.0.0.1:27017/tamatsuki-test). The database is
 * dropped before the run.
 */
import Redis from 'ioredis';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { createApp } from '../src/app';
import { currentUser } from '../src/lib/auth';
import { sha256 } from '../src/lib/crypto';
import { verifyAccessToken } from '../src/lib/tokens';
import { Match } from '../src/models/match';
import { Friendship, Notification } from '../src/models/social';
import { PlayerProfile, Session, User } from '../src/models/user';
import { gateway } from '../src/modules/progression/results.service';
import { disconnectUser } from '../src/modules/realtime/gateway';
import type { Room } from '../src/modules/rooms/types';
import { okAck, REDIS_URL, startServer, waitFor } from './helpers';

const uri = process.env.TEST_MONGODB_URI;

describe.skipIf(!uri)('MongoDB integration', () => {
  const redis = new Redis(REDIS_URL);
  let app: ReturnType<typeof createApp>;
  const pushed: unknown[][] = [];
  let sockets: Awaited<ReturnType<typeof startServer>> | null = null;

  beforeAll(async () => {
    await mongoose.connect(uri!);
    await mongoose.connection.dropDatabase();
    await Promise.all(
      mongoose.modelNames().map((n) => mongoose.model(n).init()),
    );
    app = createApp({
      redis,
      rooms: { roomForUser: async () => null } as never,
      matchmaking: { leave: async () => false } as never,
      presence: { onlineMap: async () => ({}) } as never,
      push: (...args) => pushed.push(args),
      disconnectUser: (userId) => {
        if (sockets) disconnectUser(sockets.io, userId);
      },
    });
  });
  beforeEach(async () => {
    await redis.flushdb();
  });
  afterEach(async () => {
    await sockets?.close();
    sockets = null;
  });
  afterAll(async () => {
    await mongoose.disconnect();
    redis.disconnect();
  });

  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('tamatsuki_rt='))!
      .split(';')[0];

  describe('authentication', () => {
    it('registers, rejects duplicates and weak passwords, and logs in', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        username: 'Cue_Ball',
        email: 'cue@example.com',
        password: 'chalk1234',
      });
      expect(reg.status).toBe(201);
      expect(reg.body.accessToken).toBeTruthy();
      expect(reg.body.user).not.toHaveProperty('passwordHash');

      expect(
        (
          await request(app).post('/api/auth/register').send({
            username: 'cue_ball',
            email: 'x@example.com',
            password: 'chalk1234',
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app).post('/api/auth/register').send({
            username: 'other',
            email: 'cue@example.com',
            password: 'chalk1234',
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(app).post('/api/auth/register').send({
            username: 'weak',
            email: 'w@example.com',
            password: 'short',
          })
        ).status,
      ).toBe(400);

      expect(
        (
          await request(app)
            .post('/api/auth/login')
            .send({ login: 'cue@example.com', password: 'wrong-pass1' })
        ).status,
      ).toBe(401);
      const login = await request(app)
        .post('/api/auth/login')
        .send({ login: 'CUE_BALL', password: 'chalk1234' });
      expect(login.status).toBe(200);

      const me = await request(app)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`);
      expect(me.status).toBe(200);
      expect(me.body.profile.rating).toBe(1000);
      expect((await request(app).get('/api/users/me')).status).toBe(401);
    });

    it('lets a player choose a listed avatar and nothing else', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        username: 'picker',
        email: 'pick@example.com',
        password: 'chalk1234',
      });
      const pick = (avatar: unknown) =>
        request(app)
          .patch('/api/users/me')
          .set('Authorization', `Bearer ${reg.body.accessToken}`)
          .send({ avatar });
      expect((await pick('fox')).body.profile.avatar).toBe('fox');
      expect((await User.findOne({ usernameLower: 'picker' }))!.avatar).toBe(
        'fox',
      );
      expect((await pick('/uploads/x.png')).status).toBe(400);
      expect((await pick(null)).body.profile.avatar).toBeNull();
    });

    it('takes the notification away when a friend request is cancelled', async () => {
      const join = async (username: string) => {
        const res = await request(app)
          .post('/api/auth/register')
          .send({
            username,
            email: `${username}@example.com`,
            password: 'chalk1234',
          });
        return {
          id: res.body.user.id as string,
          auth: `Bearer ${res.body.accessToken}`,
        };
      };
      const ann = await join('ann');
      const ben = await join('ben');
      const add = () =>
        request(app)
          .post('/api/social/friends/requests')
          .set('Authorization', ann.auth)
          .send({ username: 'ben' });
      const notices = () =>
        Notification.countDocuments({ userId: ben.id, type: 'friend-request' });

      expect((await add()).status).toBe(201);
      expect(await notices()).toBe(1);
      await request(app)
        .delete(`/api/social/friends/${ben.id}`)
        .set('Authorization', ann.auth);
      expect(await Friendship.countDocuments()).toBe(0);
      expect(await notices()).toBe(0);
      expect(pushed.at(-1)).toMatchObject([ben.id, 'notification:removed']);

      // Blocking someone with an open request clears it too
      await add();
      await request(app)
        .post('/api/social/blocks')
        .set('Authorization', ann.auth)
        .send({ userId: ben.id });
      expect(await notices()).toBe(0);
    });

    it('rotates refresh tokens and revokes the family when an old token is replayed', async () => {
      const reg = await request(app).post('/api/auth/register').send({
        username: 'rotator',
        email: 'rot@example.com',
        password: 'chalk1234',
      });
      const first = cookieOf(reg);
      const csrf = { 'X-Requested-With': 'tamatsuki' };

      expect(
        (await request(app).post('/api/auth/refresh').set('Cookie', first))
          .status,
      ).toBe(400); // missing CSRF header
      const r1 = await request(app)
        .post('/api/auth/refresh')
        .set(csrf)
        .set('Cookie', first);
      expect(r1.status).toBe(200);
      const second = cookieOf(r1);
      expect(second).not.toBe(first);

      // Replaying the first (already rotated) token is treated as theft
      expect(
        (
          await request(app)
            .post('/api/auth/refresh')
            .set(csrf)
            .set('Cookie', first)
        ).status,
      ).toBe(401);
      // ...and the whole family, including the newest token, is now dead
      expect(
        (
          await request(app)
            .post('/api/auth/refresh')
            .set(csrf)
            .set('Cookie', second)
        ).status,
      ).toBe(401);
      const user = await User.findOne({ usernameLower: 'rotator' });
      expect(
        await Session.countDocuments({ userId: user!._id, revokedAt: null }),
      ).toBe(0);
    });

    describe('ending sessions', () => {
      const PASSWORD = 'chalk1234';
      const signUp = async (username: string) => {
        const res = await request(app)
          .post('/api/auth/register')
          .send({
            username,
            email: `${username}@example.com`,
            password: PASSWORD,
          });
        return {
          id: res.body.user.id as string,
          token: res.body.accessToken as string,
        };
      };
      const signUpAdmin = async (username: string) => {
        const admin = await signUp(username);
        await User.updateOne({ _id: admin.id }, { $set: { role: 'admin' } });
        return admin;
      };
      const get = (path: string, token: string) =>
        request(app).get(path).set('Authorization', `Bearer ${token}`);
      const post = (path: string, token: string) =>
        request(app).post(path).set('Authorization', `Bearer ${token}`);
      const suspend = (admin: { token: string }, id: string) =>
        request(app)
          .patch(`/api/admin/users/${id}/status`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ status: 'suspended' });

      /** Run `end`, then expect the open socket and the old token to be dead. */
      const expectEnded = async (
        user: { token: string },
        status: number,
        end: () => Promise<request.Response>,
      ) => {
        sockets = await startServer({}, async (token) => {
          const u = await currentUser(verifyAccessToken(token));
          return { userId: u.sub, username: u.username, role: u.role };
        });
        const socket = await sockets.connect(user.token);
        await okAck(socket, 'rooms:list');
        const closed = waitFor(socket, 'disconnect');
        expect((await end()).status).toBe(200);
        await closed;
        await expect(sockets.connect(user.token)).rejects.toThrow(
          'UNAUTHORIZED',
        );
        expect((await get('/api/users/me', user.token)).status).toBe(status);
      };

      it('changing the password', async () => {
        const user = await signUp('end_change');
        await expectEnded(user, 401, () =>
          post('/api/auth/change-password', user.token).send({
            current: PASSWORD,
            password: 'newchalk1234',
          }),
        );
      });

      it('resetting the password', async () => {
        const user = await signUp('end_reset');
        const token = 'a-known-reset-token';
        await User.updateOne(
          { _id: user.id },
          {
            $set: {
              passwordResetTokenHash: sha256(token),
              passwordResetExpires: new Date(Date.now() + 60_000),
            },
          },
        );
        await expectEnded(user, 401, () =>
          request(app)
            .post('/api/auth/reset-password')
            .send({ token, password: 'newchalk1234' }),
        );
      });

      it('signing out everywhere', async () => {
        const user = await signUp('end_all');
        await expectEnded(user, 401, () =>
          post('/api/auth/logout-all', user.token).send(),
        );
      });

      it('suspension', async () => {
        const admin = await signUpAdmin('end_admin');
        const user = await signUp('end_suspend');
        await expectEnded(user, 403, () => suspend(admin, user.id));
      });

      it('takes admin rights away as soon as the role changes', async () => {
        const admin = await signUpAdmin('ex_admin');
        expect((await get('/api/admin/users', admin.token)).status).toBe(200);
        await User.updateOne({ _id: admin.id }, { $set: { role: 'user' } });
        expect((await get('/api/admin/users', admin.token)).status).toBe(403);
      });
    });

    it('limits sign-in attempts per account until the password is reset', async () => {
      await request(app).post('/api/auth/register').send({
        username: 'guessed',
        email: 'guessed@example.com',
        password: 'chalk1234',
      });
      const login = (name: string, password: string) =>
        request(app)
          .post('/api/auth/login')
          .send({ login: name, password })
          .then((r) => r.status);

      // Parallel guesses are counted one by one
      const guesses = await Promise.all(
        Array.from({ length: 12 }, (_, i) => login('guessed', `wrong${i}`)),
      );
      expect(guesses.filter((s) => s === 401)).toHaveLength(10);
      expect(guesses.filter((s) => s === 429)).toHaveLength(2);
      expect(await login(' GUESSED ', 'chalk1234')).toBe(429);

      const token = 'another-known-token';
      await User.updateOne(
        { usernameLower: 'guessed' },
        {
          $set: {
            passwordResetTokenHash: sha256(token),
            passwordResetExpires: new Date(Date.now() + 60_000),
          },
        },
      );
      await request(app)
        .post('/api/auth/reset-password')
        .send({ token, password: 'newchalk1234' });
      expect(await login('guessed', 'newchalk1234')).toBe(200);
    });

    it('verifies email and resets passwords with single-use tokens', async () => {
      await request(app).post('/api/auth/register').send({
        username: 'forgetful',
        email: 'f@example.com',
        password: 'chalk1234',
      });
      expect(
        (
          await request(app)
            .post('/api/auth/verify-email')
            .send({ token: 'definitely-not-valid' })
        ).status,
      ).toBe(400);
      const forgot = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'f@example.com' });
      expect(forgot.status).toBe(200);
      const unknown = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'nobody@example.com' });
      expect(unknown.body.message).toBe(forgot.body.message); // does not reveal which emails exist
      expect(
        (
          await request(app)
            .post('/api/auth/reset-password')
            .send({ token: 'invalid-token-123', password: 'newpass123' })
        ).status,
      ).toBe(400);
    });
  });

  describe('match results', () => {
    async function makeUser(name: string, rating = 1000) {
      const user = await User.create({
        username: name,
        usernameLower: name,
        email: `${name}@example.com`,
        passwordHash: 'x',
      });
      await PlayerProfile.create({
        userId: user._id,
        username: name,
        usernameLower: name,
        displayName: name,
        rating,
      });
      return String(user._id);
    }

    function room(
      a: string,
      b: string,
      ranked: boolean,
      id = `room-${Math.random()}`,
    ): Room {
      const player = (userId: string, seat: 0 | 1) => ({
        seat,
        kind: 'human' as const,
        userId,
        username: userId,
        displayName: userId,
        avatar: null,
        rating: 1000,
        rank: 'Amateur',
        level: 1,
        difficulty: null,
        ready: true,
        connected: true,
        disconnectedAt: null,
      });
      return {
        id,
        code: 'ABCDEF',
        visibility: 'matchmaking',
        mode: 'online',
        queue: ranked ? 'ranked' : 'casual',
        ranked,
        status: 'COMPLETED',
        hostId: null,
        players: [player(a, 0), player(b, 1)],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        seed: 1,
        seq: 30,
        game: { shotCount: 30, winner: 0 } as never,
        matchId: null,
        readyDeadline: null,
        turnReadyAt: null,
        shotDeadline: null,
        shotClockSeconds: 45,
        processedShots: [],
        rematchVotes: [],
        rematchRoomId: null,
        result: null,
        stats: { shots: [15, 15], pocketed: [8, 4], fouls: [1, 2] },
        consecutiveTimeouts: [0, 0],
      };
    }

    it('applies ratings, XP and stats exactly once even under concurrent duplicate submissions', async () => {
      const a = await makeUser('winner1');
      const b = await makeUser('loser1');
      const r = room(a, b, true);
      await gateway.createMatch(r);
      const results = await Promise.all(
        [1, 2, 3, 4].map(() =>
          gateway.finalize({
            room: r,
            winnerSeat: 0,
            reason: 'Pocketed the 8 ball',
            abandonedBy: null,
          }),
        ),
      );
      expect(new Set(results.map((x) => JSON.stringify(x))).size).toBe(1);

      const pa = await PlayerProfile.findOne({ userId: a }).lean();
      const pb = await PlayerProfile.findOne({ userId: b }).lean();
      expect(pa!.wins).toBe(1);
      expect(pa!.totalMatches).toBe(1);
      expect(pb!.losses).toBe(1);
      expect(pa!.rating).toBeGreaterThan(1000);
      expect(pb!.rating).toBeLessThan(1000);
      expect(pa!.rating - 1000).toBe(1000 - pb!.rating);
      expect(pa!.xp).toBeGreaterThan(pb!.xp);
      expect(pa!.winStreak).toBe(1);
      const match = await Match.findOne({ roomId: r.id }).lean();
      expect(match!.resultProcessed).toBe(true);
      expect(match!.rewardsApplied).toBe(true);
    });

    it('casual games give XP but never change rating', async () => {
      const a = await makeUser('casual_a');
      const b = await makeUser('casual_b');
      const r = room(a, b, false);
      await gateway.createMatch(r);
      await gateway.finalize({
        room: r,
        winnerSeat: 1,
        reason: 'x',
        abandonedBy: null,
      });
      const pa = await PlayerProfile.findOne({ userId: a }).lean();
      expect(pa!.rating).toBe(1000);
      expect(pa!.xp).toBeGreaterThan(0);
    });

    it('voids games abandoned before they really started', async () => {
      const a = await makeUser('early_a');
      const b = await makeUser('early_b');
      const r = {
        ...room(a, b, true),
        game: { shotCount: 1, winner: 0 } as never,
      };
      await gateway.createMatch(r);
      const result = await gateway.finalize({
        room: r,
        winnerSeat: 0,
        reason: 'Opponent left',
        abandonedBy: 1,
      });
      expect(result.counted).toBe(false);
      const pa = await PlayerProfile.findOne({ userId: a }).lean();
      expect(pa!.wins).toBe(0);
      expect(pa!.xp).toBe(0);
    });

    it('counts conceded games towards the daily limit too', async () => {
      const a = await makeUser('concede_a');
      const b = await makeUser('concede_b');
      const outcomes = [];
      for (let i = 0; i < 6; i++) {
        const r = room(a, b, true);
        await gateway.createMatch(r);
        const { counted } = await gateway.finalize({
          room: r,
          winnerSeat: 0,
          reason: 'Opponent conceded',
          abandonedBy: 1,
        });
        outcomes.push(counted);
      }
      expect(outcomes).toEqual([true, true, true, true, false, false]);
    });

    it('stops counting games between the same two accounts after the daily limit (anti-farming)', async () => {
      const a = await makeUser('farm_a');
      const b = await makeUser('farm_b');
      const outcomes = [];
      for (let i = 0; i < 6; i++) {
        const r = room(a, b, true);
        await gateway.createMatch(r);
        outcomes.push(
          (
            await gateway.finalize({
              room: r,
              winnerSeat: 0,
              reason: 'x',
              abandonedBy: null,
            })
          ).counted,
        );
      }
      expect(outcomes.slice(0, 4).every(Boolean)).toBe(true);
      expect(outcomes.slice(4).some(Boolean)).toBe(false);
    });
  });
});
