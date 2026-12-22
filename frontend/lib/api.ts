import { API_URL } from './config';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

type TokenSource = {
  get(): string | null;
  /** Obtain a fresh access token using the refresh cookie; null if signed out. */
  refresh(): Promise<string | null>;
};

let tokens: TokenSource = { get: () => null, refresh: async () => null };
export function setTokenSource(source: TokenSource) {
  tokens = source;
}

interface Options extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Skip the automatic refresh-and-retry on 401. */
  noRetry?: boolean;
}

/**
 * JSON fetch against the Tamatsuki API. Sends the in-memory access token and,
 * if it has expired, refreshes it once (rotating the httpOnly refresh cookie)
 * and retries.
 */
export async function api<T = unknown>(
  path: string,
  options: Options = {},
): Promise<T> {
  const { body, noRetry, headers, ...rest } = options;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const doFetch = (token: string | null) =>
    fetch(`${API_URL}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        ...(isForm || body === undefined
          ? {}
          : { 'Content-Type': 'application/json' }),
        'X-Requested-With': 'tamatsuki',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body:
        body === undefined
          ? undefined
          : isForm
            ? (body as FormData)
            : JSON.stringify(body),
    });

  let response: Response;
  try {
    response = await doFetch(tokens.get());
    if (response.status === 401 && !noRetry) {
      const fresh = await tokens.refresh();
      if (fresh) response = await doFetch(fresh);
    }
  } catch {
    throw new ApiError(
      0,
      'Could not reach the server. Check your connection and try again.',
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiError(
      response.status,
      data.message ?? 'Something went wrong.',
      data.code,
    );
  return data as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}
