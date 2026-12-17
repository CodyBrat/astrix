import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://astrix@localhost:5433/astrix_test',
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6380/1',
      DB_POOL_SIZE: '60',
      HOLD_GRACE_SECONDS: '0',
    },
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
