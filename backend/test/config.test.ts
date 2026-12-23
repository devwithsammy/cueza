import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Keep the developer's own .env out of these tests
vi.mock('dotenv/config', () => ({}));

const STRONG = 'k3J9x'.repeat(10);

async function load(nodeEnv: string | undefined, secret: string | undefined) {
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.stubEnv('JWT_ACCESS_SECRET', secret);
  return (await import('../src/config')).config;
}

describe('configuration safety', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('COOKIE_SECURE', undefined);
    vi.stubEnv('API_DOCS', undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['short', 'too-short'],
    ['a placeholder', 'local-compose-secret-change-me-0123456789'],
  ])('refuses to start in production when the secret is %s', async (_, s) => {
    await expect(load('production', s)).rejects.toThrow('JWT_ACCESS_SECRET');
  });

  it.each([undefined, '', 'staging'])(
    'applies production rules when NODE_ENV is %j',
    async (nodeEnv) => {
      await expect(load(nodeEnv, undefined)).rejects.toThrow(
        'JWT_ACCESS_SECRET',
      );
      vi.resetModules();
      const config = await load(nodeEnv, STRONG);
      expect(config.isProd).toBe(true);
      expect(config.cookieSecure).toBe(true);
      expect(config.docsEnabled).toBe(false);
    },
  );

  it('still runs without a secret in development', async () => {
    expect((await load('development', undefined)).isProd).toBe(false);
  });
});
