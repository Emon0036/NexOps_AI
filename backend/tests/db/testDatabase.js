import mysql from 'mysql2/promise';
import { parseDatabaseConfig } from '../../src/config/database.js';
import { runMigrations } from '../../src/db/migrator.js';
import { createDatabasePool } from '../../src/db/pool.js';
import { assertSafeTestDatabase } from '../../src/db/testDatabaseGuard.js';

/**
 * Reads TEST_DB_* and enforces the safety guard. Throws (so the suite FAILS, never skips) when
 * the isolated test database is not configured.
 * @returns {import('../../src/config/database.js').DatabaseConfig}
 */
export function testDatabaseConfig() {
  const { config, issues } = parseDatabaseConfig(process.env, 'TEST_DB_');
  if (!config) {
    throw new Error(
      'The isolated MySQL test database is not configured (see docs/DATABASE.md):\n  - ' +
        issues.join('\n  - '),
    );
  }
  assertSafeTestDatabase(config, parseDatabaseConfig(process.env, 'DB_').config);
  return config;
}

/** @param {Partial<import('../../src/config/database.js').DatabaseConfig>} [overrides] */
export function createTestPool(overrides = {}) {
  return createDatabasePool({ ...testDatabaseConfig(), ...overrides });
}

/**
 * Drops every table in the test database. Re-checks the connected schema name first, so it can
 * only ever run against a `*_test` database.
 * @param {import('mysql2/promise').Pool} pool
 */
export async function resetTestDatabase(pool) {
  const connection = await pool.getConnection();
  try {
    const [[{ name }]] = await connection.query('SELECT DATABASE() AS name');
    if (!/_test$/.test(name ?? '')) throw new Error('Refusing to reset a non-test database');
    const [tables] = await connection.query(
      'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()',
    );
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of tables) await connection.query(`DROP TABLE ${mysql.escapeId(table.name)}`);
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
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
