import { AI_DIFFICULTIES, COMPUTER_DIFFICULTIES } from '@tamatsuki/engine';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, {
  type ErrorRequestHandler,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import path from 'node:path';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { config } from './config';
import { openApiSpec } from './docs/openapi';
import { authMiddleware } from './lib/auth';
import { HttpError } from './lib/errors';
import { logger } from './lib/logger';
import { mongooseErrorHandler } from './lib/mongoose-errors';
import { makeLimiter } from './lib/rate-limit';
import type { Redis } from './lib/redis';
import { adminRoutes } from './modules/admin/admin.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { leaderboardRoutes } from './modules/leaderboards/leaderboards';
import { matchesRoutes } from './modules/matches/matches.routes';
import type { MatchmakingService } from './modules/matchmaking/matchmaking.service';
import { getEconomySettings } from './modules/progression/settings.service';
import type { RoomService } from './modules/rooms/room.service';
import type { Presence } from './modules/social/presence';
import { socialRoutes, type Push } from './modules/social/social.routes';
import { usersRoutes } from './modules/users/users.routes';

export interface AppDeps {
  redis: Redis;
  rooms: RoomService;
  matchmaking: MatchmakingService;
  presence: Presence;
  push: Push;
}

export function createApp(deps: AppDeps) {
  const app = express();
  const mw = authMiddleware(deps.redis);

  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());
  app.use(
    pinoHttp<Request, Response>({
      logger,
      // Log only what identifies the request; the defaults dump every header.
      serializers: {
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: req.url,
          remoteAddress: req.remoteAddress,
        }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        return res.statusCode >= 400 ? 'warn' : 'info';
      },
      customSuccessMessage: (req, res, responseTime) =>
        `${req.method} ${req.originalUrl} ${res.statusCode} ${Math.round(responseTime)}ms`,
      customErrorMessage: (req, res, error) =>
        `${req.method} ${req.originalUrl} ${res.statusCode} ${error.message}`,
      autoLogging: {
        ignore: (req) => req.url?.startsWith('/api/health') ?? false,
      },
    }),
  );
  app.use('/api', makeLimiter(deps.redis, 'api', 60 * 1000, 300));

  // Uploaded avatars; served cross-origin so the web app can display them.
  app.use(
    '/uploads',
    helmet.crossOriginResourcePolicy({ policy: 'cross-origin' }),
    express.static(path.resolve(config.uploadsDir), {
      maxAge: '7d',
      index: false,
      dotfiles: 'deny',
    }),
  );

  // API documentation (Swagger UI). Off in production unless API_DOCS=1.
  if (config.docsEnabled) {
    app.get('/api/docs.json', (_req, res) => {
      res.json(openApiSpec);
    });
    app.use(
      '/api/docs',
      swaggerUi.serve,
      swaggerUi.setup(openApiSpec, { customSiteTitle: 'Tamatsuki API docs' }),
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/ready', async (_req, res) => {
    const mongoOk = mongoose.connection.readyState === 1;
    const redisOk = await deps.redis
      .ping()
      .then((p) => p === 'PONG')
      .catch(() => false);
    res
      .status(mongoOk && redisOk ? 200 : 503)
      .json({ mongo: mongoOk, redis: redisOk });
  });

  app.get('/api/config', async (_req, res) => {
    const { ranks, xp } = await getEconomySettings();
    res.json({
      ranks,
      levelBase: xp.levelBase,
      difficulties: { computer: COMPUTER_DIFFICULTIES, ai: AI_DIFFICULTIES },
      shotClockSeconds: config.game.shotClockSeconds,
      reconnectGraceSeconds: config.game.reconnectGraceSeconds,
    });
  });

  app.use('/api/auth', authRoutes(deps.redis, mw));
  app.use('/api/users', usersRoutes(deps.redis, mw, deps.presence));
  app.use('/api/matches', matchesRoutes(mw));
  app.use('/api/leaderboards', leaderboardRoutes(deps.redis, mw));
  app.use(
    '/api/social',
    socialRoutes(deps.redis, mw, deps.presence, deps.push),
  );
  app.get('/api/rooms/public', mw.requireAuth, async (_req, res) => {
    res.json({ rooms: await deps.rooms.listPublicRooms() });
  });
  app.use(
    '/api/admin',
    adminRoutes({
      redis: deps.redis,
      mw,
      rooms: deps.rooms,
      matchmaking: deps.matchmaking,
      presence: deps.presence,
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Not found.' });
  });

  const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
    if (error instanceof HttpError) {
      res
        .status(error.status)
        .json({ message: error.message, code: error.code });
      return;
    }
    if (error?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ message: 'That file is too large (max 1 MB).' });
      return;
    }
    const status =
      typeof error?.status === 'number' && error.status < 500
        ? error.status
        : 500;
    if (status === 500) req.log?.error({ err: error }, 'Unhandled error');
    res
      .status(status)
      .json({
        message: status === 500 ? 'Something went wrong.' : 'Invalid request.',
      });
  };
  app.use(mongooseErrorHandler);
  app.use(errorHandler);

  return app;
}
