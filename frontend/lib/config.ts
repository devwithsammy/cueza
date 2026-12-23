export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4002';

/** Support link. Empty when not set, and then nothing is shown. */
export const COFFEE_URL =
  process.env.NEXT_PUBLIC_BUY_ME_A_COFFEE_URL?.trim() ?? '';
