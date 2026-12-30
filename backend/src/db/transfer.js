import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { STORAGE_KEY_PATTERN } from '../shared/storage/mediaStorage.js';
import { LOCK_NAME } from './migrator.js';
import { acquireAdvisoryLock } from './pool.js';

/** A problem the person running the command can act on. Messages never hold credentials. */
export class TransferError extends Error {}

const run = promisify(execFile);
const HISTORY = 'schema_migrations';

/** Quote an identifier (table names come from information_schema, never from users). */
function quoteIdent(name) {
  return `"${String(name).replaceAll('"', '""')}"`;
}

/**
 * Finds a PostgreSQL client tool: the env override, then PATH, then the newest
 * PostgreSQL install folder on Windows. The tools must be version 17+ to dump a
 * Neon Postgres 17 database (older pg_dump refuses a newer server).
 */
async function findPgTool(tool, envVar, env = process.env) {
  const root = join(env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL');
  const installed = existsSync(root)
    ? readdirSync(root)
        .filter((name) => /^\d+$/.test(name))
        .sort((a, b) => Number(b) - Number(a))
        .map((name) => join(root, name, 'bin', `${tool}.exe`))
        .filter((path) => existsSync(path))
    : [];
  for (const candidate of [env[envVar], tool, ...installed]) {
    if (!candidate) continue;
    const found = await run(candidate, ['--version']).then(
      ({ stdout }) => /\(PostgreSQL\)/.test(stdout),
      () => false,
    );
    if (found) return candidate;
  }
  throw new TransferError(
    `${tool} was not found; install the PostgreSQL 17 client tools or set ${envVar} to its full path`,
  );
}

export function findPgDump(env = process.env) {
  return findPgTool('pg_dump', 'PG_DUMP_PATH', env);
}

export function findPgRestore(env = process.env) {
  return findPgTool('pg_restore', 'PG_RESTORE_PATH', env);
}

/**
 * Connection settings for pg_dump/pg_restore, passed in the child's environment —
 * never on its command line, where other processes could read the password.
 * @param {import('../config/database.js').DatabaseConfig} config
 */
function pgEnv(config) {
  return {
    ...process.env,
    PGHOST: config.host,
    PGPORT: String(config.port),
    PGUSER: config.user,
    PGDATABASE: config.database,
    PGPASSWORD: config.password,
    PGSSLMODE: config.sslMode === 'disabled' ? 'disable' : 'verify-full',
    // libpq needs a CA bundle for verify-full; 'system' (PostgreSQL 16+) uses the OS store,
    // which validates Neon's public-CA certificate.
    ...(config.sslMode === 'disabled' ? {} : { PGSSLROOTCERT: 'system' }),
  };
}

function runTool(binary, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/**
 * Writes a consistent copy of one database to `file` (pg_dump custom format, which
 * stores media_blobs bytea efficiently and carries sequence values). Reads only.
 * The file appears under its final name only when it is complete and readable.
 * @param {import('../config/database.js').DatabaseConfig} config  Direct endpoint config.
 * @param {string} file
 */
export async function dumpDatabase(config, file) {
  if (existsSync(file)) throw new TransferError(`${file} already exists`);
  const binary = await findPgDump();
  await mkdir(dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  const { code, stderr } = await runTool(
    binary,
    ['--format=custom', '--no-owner', '--no-privileges', `--file=${partial}`],
    pgEnv(config),
  );
  if (code !== 0 || !(await isCompleteDump(partial).catch(() => false))) {
    await rm(partial, { force: true });
    // pg_dump errors can echo the host/user; report only a coarse reason.
    const reason = /password authentication failed/i.test(stderr)
      ? 'the password was refused'
      : /could not connect|connection .* refused|timeout/i.test(stderr)
        ? 'the server could not be reached'
        : /server version mismatch/i.test(stderr)
          ? 'pg_dump is older than the server; install the PostgreSQL 17 client tools'
          : 'see the server logs';
    throw new TransferError(`pg_dump failed (${reason}); no file was kept`);
  }
  await rename(partial, file);
}

/** A complete custom-format dump can be listed by pg_restore; a cut-off file cannot. */
export async function isCompleteDump(file) {
  if (!existsSync(file)) return false;
  const binary = await findPgRestore();
  const { code, stdout } = await runTool(binary, ['--list', file], process.env);
  return code === 0 && stdout.includes('TABLE');
}

/** Rows per table. @returns {Promise<Map<string, number>>} */
export async function tableCounts(db) {
  const [tables] = await db.query(
    `SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  const counts = new Map();
  for (const { name } of tables) {
    const [[row]] = await db.query(`SELECT COUNT(*) AS n FROM ${quoteIdent(name)}`);
    counts.set(name, Number(row.n));
  }
  return counts;
}

/**
 * Removes every object a restore would recreate: tables (cascading to their indexes,
 * triggers and identity sequences), then the functions and standalone sequences left
 * behind — dropping tables alone leaves set_updated_at() in place, and pg_restore's
 * CREATE FUNCTION then fails on a migrated-but-empty target.
 */
async function dropPublicObjects(connection, tableNames) {
  for (const name of tableNames) {
    await connection.query(`DROP TABLE IF EXISTS ${quoteIdent(name)} CASCADE`);
  }
  const [functions] = await connection.query(
    `SELECT p.proname AS name, p.prokind AS kind,
            pg_get_function_identity_arguments(p.oid) AS args
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')`,
  );
  for (const { name, kind, args } of functions) {
    const what = kind === 'p' ? 'PROCEDURE' : 'FUNCTION';
    await connection.query(`DROP ${what} IF EXISTS ${quoteIdent(name)}(${args}) CASCADE`);
  }
  const [sequences] = await connection.query(
    `SELECT c.relname AS name FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'S'`,
  );
  for (const { name } of sequences) {
    await connection.query(`DROP SEQUENCE IF EXISTS ${quoteIdent(name)} CASCADE`);
  }
}

/**
 * Loads a dump into a database that holds no data. A database with a single row in any table is
 * refused, so this can never overwrite anything. The restore runs in one transaction, so a
 * failure leaves the target as it was and the command can simply be repeated. Holds the
 * migration advisory lock throughout, so a server starting at the same moment cannot change
 * the schema underneath it — the pool must therefore be on the direct endpoint.
 * @param {import('./pool.js').PgPool} pool  Built from the target's direct config (pool.config).
 * @param {string} file
 * @param {(counts: Map<string, number>) => void} [verify]  Throws to reject the loaded data.
 */
export async function loadIntoEmptyDatabase(pool, file, verify) {
  if (!pool.config) {
    throw new TransferError('loadIntoEmptyDatabase needs a pool built by createDatabasePool');
  }
  if (!(await isCompleteDump(file))) {
    throw new TransferError(
      'the file is not a complete pg_dump custom-format dump; it was not loaded',
    );
  }
  const binary = await findPgRestore();
  const unlock = await acquireAdvisoryLock(pool, LOCK_NAME, 10);
  if (!unlock) {
    throw new TransferError('a server is updating this database right now; try again in a minute');
  }
  try {
    const existing = await tableCounts(pool);
    const filled = [...existing].filter(([name, count]) => name !== HISTORY && count > 0);
    if (filled.length) {
      throw new TransferError(
        `the target database already holds data (${filled.length} tables with rows). Nothing was changed`,
      );
    }
    // Only empty tables are left, e.g. from a first server start. The dump recreates them.
    await dropPublicObjects(pool, existing.keys());
    const { code } = await runTool(
      binary,
      [
        '--single-transaction',
        '--exit-on-error',
        '--no-owner',
        '--no-privileges',
        // pg_restore needs -d to restore into a database at all: PGDATABASE in the
        // environment is not enough (without -d/-f it only writes a SQL script and
        // exits non-zero). The database name is not a credential; the password
        // stays in the environment via pgEnv.
        `--dbname=${pool.config.database}`,
        file,
      ],
      pgEnv(pool.config),
    );
    if (code !== 0) {
      // --single-transaction rolled the restore back; clear any empty objects it left
      // behind so the command can simply be repeated.
      await dropPublicObjects(pool, (await tableCounts(pool)).keys()).catch(() => {
        throw new TransferError(
          'the restore failed and the target could not be cleaned up. Empty that database before trying again',
        );
      });
      throw new TransferError('pg_restore failed; nothing was loaded');
    }
    const counts = await tableCounts(pool);
    try {
      verify?.(counts);
    } catch (error) {
      // The caller rejected the loaded data: undo the whole load so the target is
      // empty again and the command can be repeated, then surface their error.
      await dropPublicObjects(pool, counts.keys()).catch(() => {
        throw new TransferError(
          'the loaded data was rejected and could not be undone. Empty that database before trying again',
        );
      });
      throw error;
    }
    return counts;
  } finally {
    await unlock();
  }
}

/**
 * Copies image files into media_blobs for every media_assets row that has none yet.
 * @param {import('./pool.js').PgPool} pool
 * @param {string} dir  The local media folder; only read.
 * @returns {Promise<{ copied: number, missing: number }>}
 */
export async function copyMediaFiles(pool, dir) {
  const [rows] = await pool.query(
    `SELECT a.storage_key AS "storageKey" FROM media_assets a
       LEFT JOIN media_blobs b ON b.storage_key = a.storage_key
      WHERE b.storage_key IS NULL ORDER BY a.id`,
  );
  let copied = 0;
  let missing = 0;
  for (const { storageKey } of rows) {
    const data = STORAGE_KEY_PATTERN.test(storageKey)
      ? await readFile(join(dir, storageKey)).catch((error) => {
          if (error?.code === 'ENOENT') return null;
          throw error;
        })
      : null;
    if (!data) {
      missing += 1;
      continue;
    }
    await pool.execute('INSERT INTO media_blobs (storage_key, data) VALUES (?, ?)', [
      storageKey,
      data,
    ]);
    copied += 1;
  }
  return { copied, missing };
}
