import type { NextFunction, Request, Response } from 'express';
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

export function authMiddleware(redis: Redis) {
  const readUser = async (req: Request) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return null;
    try {
      const claims = verifyAccessToken(header.slice(7));
      if (await redis.sismember(SUSPENDED_SET, claims.sub))
        throw forbidden('Your account is suspended.');
      return claims;
    } catch (error) {
      if (error instanceof Error && 'status' in error) throw error;
      throw unauthorized('Your session has expired. Please sign in again.');
    }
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
