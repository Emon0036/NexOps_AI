import { parseDatabaseConfig } from '../../backend/src/config/database.js';
import { runMigrations } from '../../backend/src/db/migrator.js';
import { createDatabasePool } from '../../backend/src/db/pool.js';
import { assertSafeTestDatabase } from '../../backend/src/db/testDatabaseGuard.js';
import { resetTestDatabase } from '../../backend/tests/db/testDatabase.js';

/**
 * Gives every e2e run a fresh schema in the isolated TEST database. The same guard as the SQL
 * suite applies: local host, name ending in _test, never the app database.
 */
export default async function globalSetup() {
  const { config, issues } = parseDatabaseConfig(process.env, 'TEST_DB_');
  if (!config) {
    throw new Error(
      `E2E needs the isolated MySQL test database (TEST_DB_*, see docs/DATABASE.md):\n  - ${issues.join('\n  - ')}`,
    );
  }
  assertSafeTestDatabase(config, parseDatabaseConfig(process.env, 'DB_').config);
  const pool = createDatabasePool(config);
  try {
    await resetTestDatabase(pool);
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
