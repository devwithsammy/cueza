import type { NextFunction, Request, Response } from 'express';
import { User } from '../models/user';
import { forbidden, unauthorized } from './errors';
import type { Redis } from './redis';
import { verifyAccessToken, type AccessClaims } from './tokens';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessClaims;
  }
}

/** Suspensions take effect immediately: suspended ids are kept in a Redis set checked on every request. */
export const SUSPENDED_SET = 'users:suspended';

/**
 * Check a verified token against the account as it is now. Suspending, changing
 * a password, signing out everywhere or changing a role therefore takes effect
 * at once instead of when the token expires. Used for HTTP and for sockets.
 */
export async function currentUser(claims: AccessClaims): Promise<AccessClaims> {
  const user = await User.findById(claims.sub)
    .select('status username role tokenVersion')
    .lean();
  if (!user || (user.tokenVersion ?? 0) !== claims.tv)
    throw unauthorized('Your session has expired. Please sign in again.');
  if (user.status !== 'active') throw forbidden('Your account is suspended.');
  return {
    sub: claims.sub,
    username: user.username,
    role: user.role as AccessClaims['role'],
    tv: claims.tv,
  };
}

export function authMiddleware(redis: Redis) {
  const readUser = async (req: Request) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    let claims: AccessClaims;
    try {
      claims = verifyAccessToken(header.slice(7));
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    if (await redis.sismember(SUSPENDED_SET, claims.sub))
      throw forbidden('Your account is suspended.');
    return currentUser(claims);
  };

  return {
    requireAuth: async (req: Request, _res: Response, next: NextFunction) => {
      const user = await readUser(req);
      if (!user) throw unauthorized();
      req.user = user;
      next();
    },
    optionalAuth: async (req: Request, _res: Response, next: NextFunction) => {
      try {
        req.user = (await readUser(req)) ?? undefined;
      } catch {
        req.user = undefined;
      }
      next();
    },
    requireAdmin: async (req: Request, _res: Response, next: NextFunction) => {
      const user = await readUser(req);
      if (!user) throw unauthorized();
      if (user.role !== 'admin') throw forbidden();
      req.user = user;
      next();
    },
  };
}
