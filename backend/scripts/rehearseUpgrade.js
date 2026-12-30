#!/usr/bin/env node
/**
 * Upgrade rehearsal (Commerce E08). Restores a pg_dump (custom format) of a real database
 * into the isolated TEST_DATABASE_URL database, applies every pending migration, and checks
 * that no existing row was lost. Run it before applying migrations to a database that holds
 * real data:
 *
 *   npm run db:rehearse -w backend -- --dump=D:/backups/nexops_dev-before-0022.dump
 *
 * For real-data rehearsals a Neon branch is usually better (docs/DEPLOY.md); this script is
 * for local dump files. Safety: it only ever writes to TEST_DATABASE_URL (local host, name
 * ending in _test, not DATABASE_URL, never neon.tech), the same guard the test suites use.
 * The dump is read, never changed. Output names tables and counts only, never credentials,
 * hosts or row contents.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseDatabaseUrl } from '../src/config/database.js';
import { runMigrations } from '../src/db/migrator.js';
import { createDatabasePool } from '../src/db/pool.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';
import { loadIntoEmptyDatabase, tableCounts } from '../src/db/transfer.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values: args } = parseArgs({ options: { dump: { type: 'string' } } });
const fail = (message) => {
  console.error(`rehearse: ${message}`);
  process.exit(1);
};
if (!args.dump || !existsSync(args.dump)) {
  fail('--dump=<path to a pg_dump custom-format .dump file> is required');
}

const { config, issues } = parseDatabaseUrl(process.env, 'TEST_DATABASE_URL');
if (!config) fail(`TEST_DATABASE_URL is not configured:\n  - ${issues.join('\n  - ')}`);
try {
  assertSafeTestDatabase(config, parseDatabaseUrl(process.env, 'DATABASE_URL').config);
  if (config.host.toLowerCase().includes('neon.tech')) {
    throw new Error('TEST_DATABASE_URL must never point at Neon');
  }
} catch (error) {
  fail(error.message);
}

const pool = createDatabasePool(config);
let exitCode = 0;
try {
  const [[{ name }]] = await pool.query('SELECT current_database() AS name');
  if (!/_test$/.test(name ?? '')) fail('refusing: the connected database is not a *_test database');

  // Start from an empty test schema. This also clears sequences, types and functions.
  await pool.query('DROP SCHEMA public CASCADE');
  await pool.query('CREATE SCHEMA public');

  console.log('rehearse: restoring the dump into the test database');
  const before = await loadIntoEmptyDatabase(pool, args.dump);
  console.log(
    `rehearse: baseline has ${before.size} tables and ${before.get('schema_migrations') ?? 0} applied migrations`,
  );

  const result = await runMigrations(pool, { log: (m) => console.log(`rehearse: ${m}`) });
  console.log(`rehearse: ${result.applied.length} migrations applied`);
  const status = await runMigrations(pool, { dryRun: true });
  if (status.pending.length) throw new Error(`${status.pending.length} migrations still pending`);

  const after = await tableCounts(pool);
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
  await pool.end();
}
process.exitCode = exitCode;
