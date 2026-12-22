import jwt from 'jsonwebtoken';
import { config } from '../config';

export interface AccessClaims {
  sub: string;
  username: string;
  role: 'user' | 'admin';
}

export function signAccessToken(claims: AccessClaims): string {
  return jwt.sign(claims, config.jwt.accessSecret, {
    expiresIn: config.jwt.accessTtlSeconds,
    issuer: 'tamatsuki',
    audience: 'tamatsuki-api',
  });
}

export function verifyAccessToken(token: string): AccessClaims {
  const decoded = jwt.verify(token, config.jwt.accessSecret, {
    issuer: 'tamatsuki',
    audience: 'tamatsuki-api',
  });
  if (typeof decoded === 'string' || !decoded.sub)
    throw new Error('Invalid token');
  return { sub: decoded.sub, username: decoded.username, role: decoded.role };
}
