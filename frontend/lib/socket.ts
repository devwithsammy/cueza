'use client';

import { io, type Socket } from 'socket.io-client';
import { SOCKET_URL } from './config';
import { refreshAccessToken, useAuth } from './stores/auth';

let socket: Socket | null = null;

/**
 * The single Socket.IO connection. Its auth callback runs on every
 * (re)connection, so an expired access token is refreshed automatically
 * before the handshake.
 */
export function getSocket(): Socket {
  if (socket) return socket;
  socket = io(SOCKET_URL, {
    transports: ['websocket', 'polling'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    auth: (cb) => {
      const token = useAuth.getState().accessToken;
      if (token) cb({ token });
      else void refreshAccessToken().then((t) => cb({ token: t }));
    },
  });
  socket.on('connect_error', (error) => {
    if (error.message === 'UNAUTHORIZED') {
      void refreshAccessToken().then((t) => {
        if (t) setTimeout(() => socket?.connect(), 300);
      });
    }
  });
  return socket;
}

export function connectSocket() {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}

export type Ack<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

export class SocketError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Emit with acknowledgement; rejects with SocketError on a server-side error or timeout. */
export function request<T = any>(
  event: string,
  payload: unknown = {},
  timeoutMs = 10_000,
): Promise<T> {
  const s = connectSocket();
  return new Promise((resolve, reject) => {
    s.timeout(timeoutMs).emit(
      event,
      payload,
      (err: Error | null, res: Ack<T>) => {
        if (err)
          return reject(
            new SocketError('TIMEOUT', 'The server did not answer in time.'),
          );
        if (!res?.ok)
          return reject(
            new SocketError(
              res?.error?.code ?? 'ERROR',
              res?.error?.message ?? 'Something went wrong.',
            ),
          );
        resolve(res.data);
      },
    );
  });
}
