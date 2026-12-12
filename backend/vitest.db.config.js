import { defineConfig } from 'vitest/config';

// Integration tests against the isolated MySQL test database (TEST_DB_*). Files share one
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
