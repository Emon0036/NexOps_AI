import { parseDatabaseUrl } from '../../backend/src/config/database.js';
import { runMigrations } from '../../backend/src/db/migrator.js';
import { createDatabasePool } from '../../backend/src/db/pool.js';
import { assertSafeTestDatabase } from '../../backend/src/db/testDatabaseGuard.js';
import { resetTestDatabase } from '../../backend/tests/db/testDatabase.js';

/**
 * Gives every e2e run a fresh schema in the isolated TEST database. The same guard as the SQL
 * suite applies: local host, name ending in _test, never the app database.
 */
export default async function globalSetup() {
  const { config, issues } = parseDatabaseUrl(process.env, 'TEST_DATABASE_URL');
  if (!config) {
    throw new Error(
      `E2E needs the isolated Postgres test database (TEST_DATABASE_URL, see backend/.env.example):\n  - ${issues.join('\n  - ')}`,
    );
  }
  assertSafeTestDatabase(config, parseDatabaseUrl(process.env, 'DATABASE_URL').config);
  if (config.host.toLowerCase().includes('neon.tech')) {
    throw new Error('TEST_DATABASE_URL must never point at Neon');
  }
  const pool = createDatabasePool(config);
  try {
    await resetTestDatabase(pool);
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
