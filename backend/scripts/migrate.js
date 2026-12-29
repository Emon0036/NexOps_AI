#!/usr/bin/env node
/**
 * Forward-only migration command. There is deliberately no "down", "reset" or "drop" command.
 *
 *   npm run db:migrate -w backend                       apply pending migrations (DB_*)
 *   npm run db:migrate -w backend -- --status           list pending migrations, change nothing
 *   npm run db:migrate -w backend -- --target=test      use the isolated TEST_DB_* database
 *   npm run db:migrate -w backend -- --allow-remote     required when the host is not local
 *   npm run db:migrate -w backend -- --allow-newer      accept a database a later release updated
 *                                                       (rolling back the live site)
 *
 * Output never includes credentials, host names or user names.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isLoopbackHost, parseDatabaseConfig } from '../src/config/database.js';
import { assertSafeTestDatabase } from '../src/db/testDatabaseGuard.js';
import { MigrationError, runMigrations } from '../src/db/migrator.js';
import { createDatabasePool } from '../src/db/pool.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { values: args } = parseArgs({
  options: {
    target: { type: 'string', default: 'app' },
    status: { type: 'boolean', default: false },
    'allow-remote': { type: 'boolean', default: false },
    'allow-newer': { type: 'boolean', default: false },
  },
});

function fail(message) {
  console.error(`migrate: ${message}`);
  process.exit(1);
}

if (!['app', 'test'].includes(args.target)) fail("--target must be 'app' or 'test'");

const isProduction = process.env.NODE_ENV === 'production';
const prefix = args.target === 'test' ? 'TEST_DB_' : 'DB_';
const { config, issues } = parseDatabaseConfig(process.env, prefix, { isProduction });
if (!config) fail(`invalid configuration:\n  - ${issues.join('\n  - ')}`);

if (args.target === 'test') {
  const app = parseDatabaseConfig(process.env, 'DB_').config;
  try {
    assertSafeTestDatabase(config, app);
  } catch (error) {
    fail(error.message);
  }
}

const location = isLoopbackHost(config.host) ? 'local' : 'remote';
if (location === 'remote' && !args['allow-remote']) {
  fail(
    `the ${prefix}* host is remote. Re-run with --allow-remote once you have approved ` +
      'schema changes on that server.',
  );
}

const pool = createDatabasePool(config);
console.log(
  `migrate: target=${args.target} host=${location} tls=${config.sslMode}${args.status ? ' (status only)' : ''}`,
);

try {
  const result = await runMigrations(pool, {
    dryRun: args.status,
    allowNewer: args['allow-newer'],
    log: (message) => console.log(`migrate: ${message}`),
  });
  if (args.status) {
    console.log(`migrate: ${result.alreadyApplied} applied, ${result.pending.length} pending`);
    for (const name of result.pending) console.log(`migrate:   pending ${name}`);
  } else {
    console.log(
      `migrate: done. ${result.applied.length} applied now, ${result.alreadyApplied} were already applied`,
    );
  }
} catch (error) {
  if (error instanceof MigrationError) {
    console.error(`migrate: ${error.message}`);
  } else {
    // Driver errors: print the code only; messages can contain the host or user name.
    console.error(`migrate: database error ${error?.code ?? 'UNKNOWN'}`);
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
