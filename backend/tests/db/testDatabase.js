import { parseDatabaseUrl } from '../../src/config/database.js';
import { runMigrations } from '../../src/db/migrator.js';
import { createDatabasePool } from '../../src/db/pool.js';
import { assertSafeTestDatabase } from '../../src/db/testDatabaseGuard.js';

/**
 * Reads TEST_DATABASE_URL and enforces the safety guard. Throws (so the suite FAILS, never
 * skips) when the isolated test database is not configured.
 * @returns {import('../../src/config/database.js').DatabaseConfig}
 */
export function testDatabaseConfig() {
  const { config, issues } = parseDatabaseUrl(process.env, 'TEST_DATABASE_URL');
  if (!config) {
    throw new Error(
      'The isolated Postgres test database is not configured (see backend/.env.example):\n  - ' +
        issues.join('\n  - '),
    );
  }
  assertSafeTestDatabase(config, parseDatabaseUrl(process.env, 'DATABASE_URL').config);
  // Belt-and-braces on top of the loopback rule: a pasted Neon string must never be reset.
  if (config.host.toLowerCase().includes('neon.tech')) {
    throw new Error('TEST_DATABASE_URL must never point at Neon');
  }
  return config;
}

/** @param {Partial<import('../../src/config/database.js').DatabaseConfig>} [overrides] */
export function createTestPool(overrides = {}) {
  return createDatabasePool({ ...testDatabaseConfig(), ...overrides });
}

/**
 * Drops everything in the test database's public schema. Re-checks the connected database
 * name first, so it can only ever run against a `*_test` database. Dropping the schema also
 * clears sequences, types and functions the migrations create.
 * @param {ReturnType<typeof createDatabasePool>} pool
 */
export async function resetTestDatabase(pool) {
  const connection = await pool.getConnection();
  try {
    const [[{ name }]] = await connection.query('SELECT current_database() AS name');
    if (!/_test$/.test(name ?? '')) throw new Error('Refusing to reset a non-test database');
    await connection.query('DROP SCHEMA public CASCADE');
    await connection.query('CREATE SCHEMA public');
  } finally {
    connection.release();
  }
}

/** Fresh schema: drop everything, then apply all repository migrations. */
export async function freshMigratedDatabase(pool) {
  await resetTestDatabase(pool);
  return runMigrations(pool);
}

let sequence = 0;
/** A unique, normalized email for one test row. */
export function uniqueEmail(label = 'user') {
  sequence += 1;
  return `${label}.${Date.now()}.${sequence}@example.test`;
}
