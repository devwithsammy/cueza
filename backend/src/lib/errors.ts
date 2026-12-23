export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code?: string) =>
  new HttpError(400, message, code);
export const unauthorized = (message = 'Please sign in.') =>
  new HttpError(401, message, 'UNAUTHORIZED');
export const forbidden = (message = 'You are not allowed to do that.') =>
  new HttpError(403, message, 'FORBIDDEN');
export const notFound = (message = 'Not found.') =>
  new HttpError(404, message, 'NOT_FOUND');
export const conflict = (message: string, code?: string) =>
  new HttpError(409, message, code);
export const tooManyRequests = (message: string) =>
  new HttpError(429, message, 'RATE_LIMITED');

/** Error raised from socket handlers; its message is safe to show to the player. */
export class GameError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
