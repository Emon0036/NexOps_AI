import { defineConfig } from 'vitest/config';

// Integration tests against the isolated Postgres test database (TEST_DATABASE_URL). Files share one
// database, so they run one at a time.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/**/*.test.js'],
    setupFiles: ['tests/db/setup.js'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
