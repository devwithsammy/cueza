import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '')
    throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const env = process.env.NODE_ENV ?? 'development';
const isProd = env === 'production';

/**
 * Secrets have no defaults in production. In development and tests a
 * clearly-marked throwaway value is used so `npm run dev` works out of the box.
 */
function secret(name: string): string {
  if (isProd) return required(name);
  return process.env[name] || `dev-only-${name.toLowerCase()}-change-me`;
}

export const config = {
  env,
  isProd,
  port: Number(process.env.PORT ?? 4002),
  mongoUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/tamatsuki',
  /** Multi-document transactions need a replica set (docker compose runs one). */
  mongoTransactions: process.env.MONGO_TRANSACTIONS === '1',
  redisUrl: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:3002')
    .split(',')
    .map((o) => o.trim()),
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  appUrl: process.env.APP_URL ?? 'http://localhost:3002',
  publicApiUrl: process.env.PUBLIC_API_URL ?? 'http://localhost:4002',
  jwt: {
    accessSecret: secret('JWT_ACCESS_SECRET'),
    accessTtlSeconds: Number(process.env.JWT_ACCESS_TTL ?? 900),
    refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS ?? 30),
  },
  cookieSecure: process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === '1'
    : isProd,
  cookieDomain: process.env.COOKIE_DOMAIN || undefined,
  smtp: {
    url: process.env.SMTP_URL || '',
    from: process.env.MAIL_FROM ?? 'Tamatsuki <no-reply@tamatsuki.local>',
  },
  uploadsDir: process.env.UPLOADS_DIR ?? 'uploads',
  /** Serve Swagger UI at /api/docs. On by default outside production. */
  docsEnabled: parseInt(process.env.API_DOCS ?? "0", 10) === 1 || !isProd,
  logLevel: process.env.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),
  game: {
    shotClockSeconds: Number(process.env.SHOT_CLOCK_SECONDS ?? 45),
    readyTimeoutSeconds: Number(process.env.READY_TIMEOUT_SECONDS ?? 30),
    reconnectGraceSeconds: Number(process.env.RECONNECT_GRACE_SECONDS ?? 60),
    waitingRoomTtlSeconds: Number(process.env.WAITING_ROOM_TTL_SECONDS ?? 1800),
  },
};

export type AppConfig = typeof config;
