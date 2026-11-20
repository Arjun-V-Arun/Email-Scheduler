import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 20000,
    env: { JWT_SECRET: 'test-secret-at-least-16-chars', NODE_ENV: 'test', LOG_LEVEL: 'silent' },
  },
});
