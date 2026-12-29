#!/usr/bin/env node
/**
 * Commands for the cloud database, run from the development machine. See docs/DEPLOY.md.
 *
 *   npm run cloud:status                      what is in the cloud database (reads only)
 *   npm run cloud:copy                        first copy: local database and photos -> empty cloud
 *   npm run cloud:backup                      save the cloud database to a file on this computer
 *   npm run cloud:restore -- --file=<backup>  load a backup into an empty cloud database
 *
 * The cloud settings (CLOUD_DB_*) live in backend/.env.cloud, apart from the DB_* settings that
 * `npm run dev` uses, so development always stays on the local database. The local database is
 * only ever read here, and a cloud database that holds data is never overwritten.
 */
import { existsSync, readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { parseDatabaseConfig } from '../src/config/database.js';
import { DEFAULT_MEDIA_DIR } from '../src/config/env.js';
import { countPendingMigrations, MigrationError, runMigrations } from '../src/db/migrator.js';
import { createDatabasePool } from '../src/db/pool.js';
import {
  copyMediaFiles,
  dumpDatabase,
  loadIntoEmptyDatabase,
  tableCounts,
  TransferError,
} from '../src/db/transfer.js';

const BACKEND = fileURLToPath(new URL('..', import.meta.url));
const say = (message) => console.log(`cloud: ${message}`);
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { file: { type: 'string' } },
});

function readEnv(name) {
  const file = join(BACKEND, name);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : null;
}

function database(source, prefix, fileName) {
  const { config, issues } = parseDatabaseConfig(source, prefix);
  if (!config) {
    throw new TransferError(`please check backend/${fileName}:\n  - ${issues.join('\n  - ')}`);
  }
  return config;
}

function cloudSettings() {
  const env = readEnv('.env.cloud');
  if (!env) {
    throw new TransferError(
      'backend/.env.cloud does not exist yet. Copy backend/.env.cloud.example to that name and fill it in',
    );
  }
  const ca = env.CLOUD_DB_CA_PATH;
  if (ca && !isAbsolute(ca)) env.CLOUD_DB_CA_PATH = join(BACKEND, ca);
  const config = database(env, 'CLOUD_DB_', '.env.cloud');
  if (config.sslMode !== 'verify' || !config.caPath) {
    throw new TransferError('CLOUD_DB_SSL_MODE must be verify, with CLOUD_DB_CA_PATH set');
  }
  const local = parseDatabaseConfig(localEnv(), 'DB_').config;
  if (
    local &&
    local.host.toLowerCase() === config.host.toLowerCase() &&
    local.port === config.port &&
    local.database.toLowerCase() === config.database.toLowerCase()
  ) {
    throw new TransferError('CLOUD_DB_* and DB_* point to the same database; keep them separate');
  }
  return { config, backupDir: resolve(BACKEND, env.BACKUP_DIR || '../../db-backups') };
}

// Real environment variables win over the file, as they do for the server.
const localEnv = () => ({ ...readEnv('.env'), ...process.env });

const stamp = () => new Date().toISOString().replace(/[-:]|\.\d+/g, '');
const sizeOf = async (file) => `${((await stat(file)).size / 1e6).toFixed(1)} MB`;

async function status(pool) {
  const counts = await tableCounts(pool);
  if (!counts.has('schema_migrations')) {
    say('connected securely. The cloud database is empty; run cloud:copy for the first copy');
    return;
  }
  const pending = await countPendingMigrations(pool);
  const [[size]] = await pool.query(
    `SELECT ROUND(SUM(data_length + index_length) / 1000000, 1) AS mb
       FROM information_schema.tables WHERE table_schema = DATABASE()`,
  );
  say('connected securely');
  say(
    pending
      ? `${pending} database updates are waiting; Render applies them at its next deploy`
      : 'the database structure is up to date',
  );
  for (const table of ['businesses', 'users', 'products', 'customers', 'orders', 'media_blobs']) {
    if (counts.has(table))
      say(`${counts.get(table)} ${table === 'media_blobs' ? 'photos' : table}`);
  }
  say(`about ${size.mb} MB used`);
}

async function finishLoad(pool) {
  const { applied } = await runMigrations(pool);
  if (applied.length) say(`${applied.length} newer database updates applied to the cloud copy`);
}

async function copy(pool, backupDir) {
  const env = localEnv();
  const source = database(env, 'DB_', '.env');
  const file = join(backupDir, `local-before-cloud-copy-${stamp()}.sql`);
  const localPool = createDatabasePool(source);
  let before;
  let after;
  try {
    before = await tableCounts(localPool);
    say('reading the local database (it is not changed)');
    await dumpDatabase(source, file);
    after = await tableCounts(localPool);
  } finally {
    await localPool.end();
  }
  say(`saved a backup of it: ${file}`);
  say('loading it into the cloud database; this can take a few minutes');
  const loaded = await loadIntoEmptyDatabase(pool, file, (counts) => {
    // The app may be in use during the copy, so a count may lie between the two readings.
    const wrong = [...before.keys()].filter((name) => {
      const range = [before.get(name), after.get(name) ?? 0];
      const count = counts.get(name) ?? -1;
      return count < Math.min(...range) || count > Math.max(...range);
    });
    if (wrong.length) {
      throw new TransferError(`row counts differ in ${wrong.join(', ')}; the copy was undone`);
    }
  });
  say(`${loaded.size} tables copied and every row count matches`);
  await finishLoad(pool);
  const photos = await copyMediaFiles(pool, env.MEDIA_LOCAL_DIR || DEFAULT_MEDIA_DIR);
  say(`${photos.copied} photos copied`);
  if (photos.missing) say(`WARNING: ${photos.missing} photos have no file on this computer`);
  say('done. Your local database is unchanged and stays in use for development');
}

const COMMANDS = {
  status: ({ pool }) => status(pool),
  copy: ({ pool, backupDir }) => copy(pool, backupDir),
  async backup({ config, backupDir }) {
    const file = join(backupDir, `cloud-${stamp()}.sql`);
    await dumpDatabase(config, file);
    say(`backup saved: ${file} (${await sizeOf(file)}). It holds customer data; keep it private`);
  },
  async restore({ pool }) {
    if (!values.file || !existsSync(values.file)) {
      throw new TransferError('name an existing backup: npm run cloud:restore -- --file=<path>');
    }
    const loaded = await loadIntoEmptyDatabase(pool, resolve(values.file));
    say(`${loaded.size} tables restored`);
    await finishLoad(pool);
  },
};

let pool;
try {
  const command = Object.hasOwn(COMMANDS, positionals[0] ?? '') && COMMANDS[positionals[0]];
  if (!command) throw new TransferError(`use one of: ${Object.keys(COMMANDS).join(', ')}`);
  const settings = cloudSettings();
  pool = createDatabasePool(settings.config);
  await command({ ...settings, pool });
} catch (error) {
  // Driver errors: code only; their messages can contain the host or user name.
  const known = error instanceof TransferError || error instanceof MigrationError;
  console.error(`cloud: ${known ? error.message : `failed (${error?.code ?? 'UNKNOWN'})`}`);
  process.exitCode = 1;
} finally {
  await pool?.end();
}
