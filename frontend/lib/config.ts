export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4002';

export const assetUrl = (path: string | null | undefined) =>
  !path ? null : path.startsWith('http') ? path : `${API_URL}${path}`;
