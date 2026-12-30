import { defineConfig } from 'vitest/config';

// Unit and API tests. The real-Postgres suite in tests/db runs separately (vitest.db.config.js).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    exclude: ['tests/db/**'],
  },
});
