/**
 * A random id for de-duplicating requests. `crypto.randomUUID` only exists on
 * HTTPS and localhost, so a phone opening the dev server over http://192.168.x.x
 * does not have it; `getRandomValues` works everywhere.
 */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
