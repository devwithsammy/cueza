import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Integration tests share one Redis database, so files run one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    env: { NODE_ENV: 'test' },
  },
});
