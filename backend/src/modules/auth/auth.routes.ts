import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import type { authMiddleware } from '../../lib/auth';
import { sha256 } from '../../lib/crypto';
import { badRequest, tooManyRequests } from '../../lib/errors';
import { allowEvent, clearEvent, makeLimiter } from '../../lib/rate-limit';
import type { Redis } from '../../lib/redis';
import { parse } from '../../lib/validate';
import * as auth from './auth.service';

const REFRESH_COOKIE = 'tamatsuki_rt';

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128)
  .refine(
    (p) => /[a-zA-Z]/.test(p) && /\d/.test(p),
    'Password must contain letters and numbers.',
  );

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(20)
    .regex(
      /^[a-zA-Z0-9_]+$/,
      'Username may only contain letters, numbers and underscores.',
    ),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: passwordSchema,
});
const loginSchema = z.object({
  login: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(128),
});
const tokenSchema = z.object({ token: z.string().min(10).max(200) });

const LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_SECONDS = 15 * 60;
/**
 * Counted per submitted username/email, whether or not it exists, so the limit
 * reveals neither which accounts exist nor which email belongs to a username.
 */
const loginKey = (login: string) => `login:${sha256(login.toLowerCase())}`;

function client(req: Request): auth.ClientInfo {
  return {
    ip: req.ip ?? '',
    userAgent: String(req.headers['user-agent'] ?? ''),
  };
}

function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    domain: config.cookieDomain,
    path: '/api/auth',
    maxAge: config.jwt.refreshTtlDays * 86400 * 1000,
  });
}

/**
 * The refresh token travels only in an httpOnly cookie scoped to /api/auth.
 * Cookie-authenticated endpoints also require a custom header, which a
 * cross-site form or image cannot send (CSRF protection on top of SameSite).
 */
function requireCsrfHeader(req: Request) {
  if (req.headers['x-requested-with'] !== 'tamatsuki')
    throw badRequest('Missing request header.', 'CSRF');
}

export function authRoutes(
  redis: Redis,
  mw: ReturnType<typeof authMiddleware>,
  disconnectUser: (userId: string) => void,
) {
  const r = Router();
  const strict = makeLimiter(redis, 'auth', 15 * 60 * 1000, 20);
  const refreshLimiter = makeLimiter(redis, 'refresh', 60 * 1000, 30);

  r.post('/register', strict, async (req, res) => {
    const body = parse(registerSchema, req.body);
    const out = await auth.register(body, client(req));
    setRefreshCookie(res, out.refreshToken);
    res.status(201).json({ accessToken: out.accessToken, user: out.user });
  });

  r.post('/login', strict, async (req, res) => {
    const body = parse(loginSchema, req.body);
    // Counted before the password is checked, so parallel guesses cannot slip
    // through. Holds however many IPs the guesses come from.
    const key = loginKey(body.login);
    if (!(await allowEvent(redis, key, LOGIN_ATTEMPTS, LOGIN_WINDOW_SECONDS)))
      throw tooManyRequests(
        'Too many sign-in attempts. Wait 15 minutes or reset your password.',
      );
    const out = await auth.login(body, client(req));
    await clearEvent(redis, key);
    setRefreshCookie(res, out.refreshToken);
    res.json({ accessToken: out.accessToken, user: out.user });
  });

  r.post('/refresh', refreshLimiter, async (req, res) => {
    requireCsrfHeader(req);
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) {
      res.status(401).json({ message: 'Please sign in.' });
      return;
    }
    try {
      const out = await auth.refresh(token, client(req));
      setRefreshCookie(res, out.refreshToken);
      res.json({ accessToken: out.accessToken, user: out.user });
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, {
        path: '/api/auth',
        domain: config.cookieDomain,
      });
      throw error;
    }
  });

  r.post('/logout', async (req, res) => {
    requireCsrfHeader(req);
    await auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, {
      path: '/api/auth',
      domain: config.cookieDomain,
    });
    res.json({ message: 'Signed out.' });
  });

  r.post('/logout-all', mw.requireAuth, async (req, res) => {
    await auth.logoutAll(req.user!.sub);
    disconnectUser(req.user!.sub);
    res.clearCookie(REFRESH_COOKIE, {
      path: '/api/auth',
      domain: config.cookieDomain,
    });
    res.json({ message: 'Signed out everywhere.' });
  });

  r.get('/sessions', mw.requireAuth, async (req, res) => {
    res.json({ sessions: await auth.listSessions(req.user!.sub) });
  });

  r.delete('/sessions/:id', mw.requireAuth, async (req, res) => {
    await auth.revokeSession(req.user!.sub, String(req.params.id));
    res.json({ message: 'Session revoked.' });
  });

  r.post('/verify-email', strict, async (req, res) => {
    const { token } = parse(tokenSchema, req.body);
    res.json({ user: await auth.verifyEmail(token) });
  });

  r.post('/resend-verification', mw.requireAuth, strict, async (req, res) => {
    await auth.resendVerification(req.user!.sub);
    res.json({
      message: 'If your email is not verified yet, a new link is on its way.',
    });
  });

  r.post('/forgot-password', strict, async (req, res) => {
    const { email } = parse(
      z.object({ email: z.string().trim().toLowerCase().pipe(z.email()) }),
      req.body,
    );
    await auth.forgotPassword(email);
    res.json({
      message: 'If an account uses that email, a reset link is on its way.',
    });
  });

  r.post('/reset-password', strict, async (req, res) => {
    const { token, password } = parse(
      tokenSchema.extend({ password: passwordSchema }),
      req.body,
    );
    const user = await auth.resetPassword(token, password);
    disconnectUser(user.userId);
    // The owner can sign in straight away, even if someone was guessing.
    await clearEvent(redis, loginKey(user.email));
    await clearEvent(redis, loginKey(user.usernameLower));
    res.json({ message: 'Password updated. Please sign in.' });
  });

  r.post('/change-password', mw.requireAuth, strict, async (req, res) => {
    const { current, password } = parse(
      z.object({
        current: z.string().min(1).max(128),
        password: passwordSchema,
      }),
      req.body,
    );
    await auth.changePassword(req.user!.sub, current, password);
    disconnectUser(req.user!.sub);
    res.clearCookie(REFRESH_COOKIE, {
      path: '/api/auth',
      domain: config.cookieDomain,
    });
    res.json({ message: 'Password changed. Please sign in again.' });
  });

  return r;
}
