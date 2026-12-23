/**
 * Where the browser opens the Socket.IO connection. Only sockets use this: HTTP
 * calls go to `/api` on this site and are proxied (see next.config.ts), so the
 * refresh cookie is first-party even when the API is on another domain.
 */
export const SOCKET_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4002';

/** Support link. Empty when not set, and then nothing is shown. */
export const COFFEE_URL =
  process.env.NEXT_PUBLIC_BUY_ME_A_COFFEE_URL?.trim() ?? '';
