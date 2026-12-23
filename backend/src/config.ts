import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === '')
    throw new Error(`Missing required environment variable ${name}`);
  return value;
}

// Anything that is not explicitly development or test gets production rules, so
// forgetting NODE_ENV on a server can never switch the protections off.
const env = process.env.NODE_ENV || 'production';
const isProd = env !== 'development' && env !== 'test';

const MIN_SECRET_LENGTH = 32;

/**
 * Secrets have no defaults in production, and weak or placeholder values stop
 * the server from starting. In development and tests a clearly-marked throwaway
 * value is used so `npm run dev` works with just the example .env.
 */
function secret(name: string): string {
  if (isProd) {
    const value = required(name);
    if (value.length < MIN_SECRET_LENGTH || value.includes('change-me'))
      throw new Error(
        `${name} must be a random value of at least ${MIN_SECRET_LENGTH} characters. Generate one with: node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`,
      );
    return value;
  }
  return process.env[name] || `dev-only-${name.toLowerCase()}-change-me`;
}

export const config = {
  env,
  isProd,
  port: Number(process.env.PORT ?? 4002),
  mongoUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/cueza',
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
  /** Brevo's HTTPS API. Takes priority over SMTP, which some hosts block (e.g. Render's free plan). */
  brevo: {
    apiKey: process.env.BREVO_API_KEY?.trim() || '',
  },
  smtp: {
    url: process.env.SMTP_URL || '',
    from: process.env.MAIL_FROM ?? 'Cueza <no-reply@cueza.local>',
  },
  /** Serve Swagger UI at /api/docs. On by default outside production. */
  docsEnabled: parseInt(process.env.API_DOCS ?? '0', 10) === 1 || !isProd,
  logLevel: process.env.LOG_LEVEL ?? (isProd ? 'info' : 'debug'),
  game: {
    shotClockSeconds: Number(process.env.SHOT_CLOCK_SECONDS ?? 45),
    readyTimeoutSeconds: Number(process.env.READY_TIMEOUT_SECONDS ?? 30),
    reconnectGraceSeconds: Number(process.env.RECONNECT_GRACE_SECONDS ?? 60),
    waitingRoomTtlSeconds: Number(process.env.WAITING_ROOM_TTL_SECONDS ?? 1800),
  },
};

export type AppConfig = typeof config;
