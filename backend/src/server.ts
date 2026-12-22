import { createAdapter } from '@socket.io/redis-adapter';
import mongoose from 'mongoose';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { createApp } from './app';
import { config } from './config';
import { SUSPENDED_SET } from './lib/auth';
import { GameError } from './lib/errors';
import { logger } from './lib/logger';
import { createRedis } from './lib/redis';
import { verifyAccessToken } from './lib/tokens';
import { PlayerProfile, User } from './models/user';
import { Waitlist } from './models/waitlist';
import { MatchmakingService } from './modules/matchmaking/matchmaking.service';
import {
  gateway as matchGateway,
  reconcileRewards,
} from './modules/progression/results.service';
import { createEmitter, registerGateway } from './modules/realtime/gateway';
import { RoomService } from './modules/rooms/room.service';
import { RoomStore, TimerQueue } from './modules/rooms/store';
import { Presence } from './modules/social/presence';
import { notify } from './modules/social/social.routes';

async function main() {
  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 20,
  });
  await Promise.all(
    mongoose.modelNames().map((name) => mongoose.model(name).init()),
  );
  await Waitlist.init();

  const redis = createRedis('main');
  const pub = createRedis('pub');
  const sub = pub.duplicate();

  const http = createServer();
  const io = new Server(http, {
    cors: { origin: config.corsOrigins, credentials: true },
    adapter: createAdapter(pub, sub),
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 16_000,
  });

  const emitter = createEmitter(io);
  const presence = new Presence(redis);
  const store = new RoomStore(redis);
  const rooms = new RoomService(store, matchGateway, emitter, {
    ...config.game,
    botDelayMs: 900,
    settleMs: 350,
  });
  const timers = new TimerQueue(redis, (job) => rooms.handleTimer(job));
  rooms.setTimers(timers);

  const matchmaking = new MatchmakingService(redis, async (a, b, pool) => {
    const room = await rooms.createMatchedRoom(a, b, pool === 'ranked');
    for (const userId of [a, b]) {
      if (room)
        emitter.toUser(userId, 'matchmaking:found', { roomId: room.id });
      else
        emitter.toUser(userId, 'matchmaking:cancelled', {
          reason: 'The match could not be started. Please search again.',
        });
    }
  });

  const push = (userId: string, event: string, payload: unknown) =>
    emitter.toUser(userId, event, payload);
  const app = createApp({ redis, rooms, matchmaking, presence, push });
  http.on('request', app);

  const stopGateway = registerGateway({
    io,
    redis,
    rooms,
    matchmaking,
    presence,
    gateway: matchGateway,
    async authenticate(token) {
      const claims = verifyAccessToken(token);
      const user = await User.findById(claims.sub)
        .select('status username role')
        .lean();
      if (!user || user.status !== 'active')
        throw new Error('Account unavailable');
      return {
        userId: claims.sub,
        username: user.username,
        role: user.role as 'user' | 'admin',
      };
    },
    async sendInvite(from, toUserId, room) {
      const target = await PlayerProfile.findOne({ userId: toUserId })
        .select('settings.allowInvites')
        .lean();
      if (target?.settings?.allowInvites === 'nobody')
        throw new GameError(
          'INVITES_OFF',
          'That player is not accepting invitations.',
        );
      await notify(push, toUserId, 'match-invite', {
        from: from.username,
        userId: from.userId,
        roomId: room.id,
        code: room.code,
      });
      emitter.toUser(toUserId, 'invite:received', {
        from: from.username,
        roomId: room.id,
        code: room.code,
      });
    },
  });

  // Rebuild the fast suspension lookup from the database
  const suspended = await User.find({ status: 'suspended' })
    .select('_id')
    .lean();
  await redis.del(SUSPENDED_SET);
  if (suspended.length)
    await redis.sadd(SUSPENDED_SET, ...suspended.map((u) => String(u._id)));

  await reconcileRewards();
  timers.start();
  matchmaking.start();

  http.listen(config.port, () =>
    logger.info(`Tamatsuki API on http://localhost:${config.port}`),
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    timers.stop();
    matchmaking.stop();
    stopGateway();
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    try {
      io.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await mongoose.disconnect();
      await Promise.all([redis.quit(), pub.quit(), sub.quit()]);
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  logger.fatal(
    { err: error },
    'Failed to start. Are MongoDB and Redis running?',
  );
  process.exit(1);
});
