#!/usr/bin/env node
/**
 * Upgrade rehearsal (Commerce E08). Restores a mysqldump of a real database into the isolated
 * TEST_DB_* database, applies every pending migration, and checks that no existing row was lost.
 * Run it before applying migrations to a database that holds real data:
 *
 *   npm run db:rehearse -w backend -- --dump=D:/backups/nexops_dev-before-0022.sql
 *
 * Safety: it only ever writes to TEST_DB_* (local host, name ending in _test, not DB_*), the same
 * guard the test suites use. The dump is read, never changed. Output names tables and counts
 * only, never credentials, hosts or row contents.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import mysql from 'mysql2/promise';
import { parseDatabaseConfig } from '../src/config/database.js';
import { runMigrations } from '../src/db/migrator.js';
import { createDatabasePool } from '../src/db/pool.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values: args } = parseArgs({ options: { dump: { type: 'string' } } });
const fail = (message) => {
  console.error(`rehearse: ${message}`);
  process.exit(1);
};
if (!args.dump || !existsSync(args.dump))
  fail('--dump=<path to a mysqldump .sql file> is required');

const { config, issues } = parseDatabaseConfig(process.env, 'TEST_DB_');
if (!config) fail(`TEST_DB_* is not configured:\n  - ${issues.join('\n  - ')}`);
try {
  assertSafeTestDatabase(config, parseDatabaseConfig(process.env, 'DB_').config);
} catch (error) {
  fail(error.message);
}

const dump = readFileSync(args.dump, 'utf8');
// A dump that switches or creates databases could write outside the test database.
if (/^\s*(USE|CREATE\s+DATABASE|DROP\s+DATABASE|DELIMITER)\b/im.test(dump)) {
  fail(
    'the dump switches, creates or drops databases, or defines routines; dump one database with --no-create-db',
  );
}
if (!/-- Dump completed/.test(dump)) fail('the dump has no completion footer; it may be truncated');

const connection = await mysql.createConnection({
  host: config.host,
  port: config.port,
  database: config.database,
  user: config.user,
  password: config.password,
  allowPublicKeyRetrieval: config.sslMode === 'disabled',
  ssl: config.sslMode === 'disabled' ? undefined : { rejectUnauthorized: true },
  charset: 'utf8mb4',
  timezone: 'Z',
  supportBigNumbers: true,
  bigNumberStrings: true,
  // Needed to replay a dump; allowed only on this guarded test connection.
  multipleStatements: true,
});

async function tableCounts() {
  const [tables] = await connection.query(
    `SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  const counts = new Map();
  for (const { name } of tables) {
    const [[row]] = await connection.query(`SELECT COUNT(*) AS n FROM ${mysql.escapeId(name)}`);
    counts.set(name, Number(row.n));
  }
  return counts;
}

let exitCode = 0;
try {
  const [[{ name }]] = await connection.query('SELECT DATABASE() AS name');
  if (!/_test$/.test(name ?? '')) fail('refusing: the connected database is not a *_test database');

  // Start from an empty test schema.
  const [existing] = await connection.query(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()',
  );
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of existing) await connection.query(`DROP TABLE ${mysql.escapeId(table.name)}`);
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');

  console.log('rehearse: restoring the dump into the test database');
  await connection.query(dump);
  const before = await tableCounts();
  const [[{ n: appliedBefore }]] = await connection.query(
    'SELECT COUNT(*) AS n FROM schema_migrations',
  );
  console.log(
    `rehearse: baseline has ${before.size} tables and ${appliedBefore} applied migrations`,
  );

  const pool = createDatabasePool(config);
  try {
    const result = await runMigrations(pool, { log: (m) => console.log(`rehearse: ${m}`) });
    console.log(`rehearse: ${result.applied.length} migrations applied`);
    const status = await runMigrations(pool, { dryRun: true });
    if (status.pending.length) throw new Error(`${status.pending.length} migrations still pending`);
  } finally {
    await pool.end();
  }

  const after = await tableCounts();
  const lost = [];
  for (const [table, count] of before) {
    if (table === 'schema_migrations') continue;
    const now = after.get(table);
    if (now === undefined || now < count) lost.push(`${table}: ${count} -> ${now ?? 'missing'}`);
  }
  console.log('rehearse: table rows before -> after');
  for (const [table, count] of after) {
    const was = before.has(table) ? before.get(table) : 'new';
    console.log(`rehearse:   ${table} ${was} -> ${count}`);
  }
  if (lost.length) {
    exitCode = 1;
    console.error(`rehearse: FAILED, rows lost:\n  - ${lost.join('\n  - ')}`);
  } else {
    console.log('rehearse: PASS. Every baseline row is still present and no migration is pending.');
  }
} catch (error) {
  exitCode = 1;
  // Driver errors: code only; messages can contain host or user names.
  console.error(`rehearse: failed (${error?.code ?? error?.message ?? 'UNKNOWN'})`);
} finally {
  await connection.end();
}
process.exitCode = exitCode;
