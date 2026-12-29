import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createDatabasePool } from '../src/db/pool.js';
import { createLogger } from '../src/shared/logger.js';

export const TEST_ORIGIN = 'http://localhost:5173';

/**
 * A real database target that nothing listens on (local port 1). Unit tests that never touch the
 * database use it; readiness tests use it to exercise the genuine connection-failure path.
 * Tests that need SQL use the isolated TEST_DB_* database instead (tests/db).
 */
export const UNREACHABLE_DB_ENV = Object.freeze({
  DB_HOST: '127.0.0.1',
  DB_PORT: '1',
  DB_NAME: 'nexops_unreachable',
  DB_USER: 'unit_test',
  DB_PASSWORD: 'unit-test-password',
});

/**
 * Test-only auth settings. The secrets are fixed, public test values (never used outside tests),
 * and bcrypt cost 4 keeps tests fast; config only accepts a cost below 12 when NODE_ENV=test.
 */
export const TEST_AUTH_ENV = Object.freeze({
  JWT_ACCESS_SECRET: 'test-only-jwt-access-key-0123456789-abcdefghijklmnop',
  CSRF_SECRET: 'test-only-csrf-key-0123456789-abcdefghijklmnopqrstuvw',
  BCRYPT_COST: '4',
});

/** Builds a validated test config; overrides use env-variable names. */
export function testConfig(overrides = {}) {
  // Non-test modes get their real rules: cost 12, and closed sign-up in production.
  const productionRules =
    overrides.NODE_ENV === 'production'
      ? {
          BCRYPT_COST: '12',
          REGISTRATION_MODE: 'closed',
          MEDIA_LOCAL_DIR: 'storage/media-test',
          TRUST_PROXY_HOPS: '1',
        }
      : overrides.NODE_ENV === 'development'
        ? { BCRYPT_COST: '12' }
        : {};
  return loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: TEST_ORIGIN,
    LOG_LEVEL: 'silent',
    ...UNREACHABLE_DB_ENV,
    ...TEST_AUTH_ENV,
    ...productionRules,
    ...overrides,
  });
}

/** Creates the real application with a silent logger and a lazily connecting pool. */
export function buildTestApp(overrides = {}) {
  const config = testConfig(overrides);
  const logger = createLogger(config);
  return createApp({ config, logger, db: createDatabasePool(config.database) });
}
