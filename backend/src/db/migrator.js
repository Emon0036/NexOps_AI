import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireAdvisoryLock, createDatabasePool } from './pool.js';

/** The repository's migrations folder (`database/migrations`). */
export const MIGRATIONS_DIR = fileURLToPath(
  new URL('../../../database/migrations/', import.meta.url),
);

const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;
export const LOCK_NAME = 'nexops_schema_migrations';
const LOCK_TIMEOUT_SECONDS = 10;

const HISTORY_TABLE_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version char(4) PRIMARY KEY,
  name varchar(100) NOT NULL,
  checksum char(64) NOT NULL,
  execution_ms integer NOT NULL,
  applied_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
)`;

/** A migration problem that needs a person: an edited, missing, out-of-order or failing file. */
export class MigrationError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

/**
 * @typedef {object} Migration
 * @property {string} version  Four-digit order prefix, e.g. '0001'.
 * @property {string} name     File name without extension.
 * @property {string} checksum SHA-256 of the file contents.
 * @property {string[]} statements
 */

/**
 * Splits a migration into statements. Migrations are trusted repository files written as one
 * statement per `;` at the end of a line, with `--` comment lines; no dollar-quoted bodies
 * spanning lines (the one trigger function in 0001 is written on a single line for this).
 * @param {string} sql
 * @returns {string[]}
 */
export function splitStatements(sql) {
  const withoutComments = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/**
 * Reads and validates every migration file in order. Any unexpected file name is an error, so a
 * misnamed migration can never be skipped silently.
 * @param {string} [dir]
 * @returns {Migration[]}
 */
export function loadMigrations(dir = MIGRATIONS_DIR) {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const seen = new Set();

  return files.map((file) => {
    const match = FILE_PATTERN.exec(file);
    if (!match) {
      throw new MigrationError(`Migration file name must look like 0001_name.sql: ${file}`);
    }
    const [, version] = match;
    if (seen.has(version)) throw new MigrationError(`Duplicate migration version ${version}`);
    seen.add(version);

    // Normalize line endings so the checksum is the same on Windows and Linux checkouts.
    const contents = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n');
    const statements = splitStatements(contents);
    if (statements.length === 0) throw new MigrationError(`Migration ${file} is empty`);
    return {
      version,
      name: file.slice(0, -'.sql'.length),
      checksum: createHash('sha256').update(contents).digest('hex'),
      statements,
    };
  });
}

/**
 * Compares the files with the history table and returns the migrations still to apply.
 * @param {Migration[]} migrations
 * @param {{ version: string, name: string, checksum: string }[]} applied
 * @param {{ allowNewer?: boolean }} [options]  Accept a database that a later release already
 *   updated, so a host can roll back to this build. Migrations are additive, so older code runs on it.
 * @returns {Migration[]}
 */
export function planMigrations(migrations, applied, { allowNewer = false } = {}) {
  const newest = migrations.at(-1)?.version ?? '';
  const byVersion = new Map(migrations.map((migration) => [migration.version, migration]));
  for (const row of applied) {
    const file = byVersion.get(row.version);
    if (!file) {
      if (allowNewer && row.version > newest) continue;
      throw new MigrationError(`Applied migration ${row.name} has no file in this checkout`);
    }
    if (file.checksum !== row.checksum || file.name !== row.name) {
      throw new MigrationError(
        `Migration ${file.name} was changed after it was applied; add a new migration instead`,
      );
    }
  }

  const appliedVersions = new Set(applied.map((row) => row.version));
  const latestApplied = applied.reduce((max, row) => (row.version > max ? row.version : max), '');
  const pending = migrations.filter((migration) => !appliedVersions.has(migration.version));
  const outOfOrder = pending.find((migration) => migration.version < latestApplied);
  if (outOfOrder) {
    throw new MigrationError(
      `Migration ${outOfOrder.name} is older than the latest applied migration; renumber it`,
    );
  }
  return pending;
}

/**
 * @param {import('./pool.js').PgConnection | import('./pool.js').PgPool} connection
 */
async function readHistory(connection) {
  const [rows] = await connection.query(
    'SELECT version, name, checksum FROM schema_migrations ORDER BY version',
  );
  return rows;
}

/**
 * How many migrations of this build the database does not have yet. Read-only and lock-free, for
 * the startup check; edited or missing files are the migration command's business.
 */
export async function countPendingMigrations(pool, dir = MIGRATIONS_DIR) {
  const history = await readHistory(pool).catch((error) => {
    // An empty database: everything is pending. (The adapter maps 42P01 to
    // ER_NO_SUCH_TABLE; accept the raw SQLSTATE too for pools that bypass it.)
    if (
      error?.code === 'ER_NO_SUCH_TABLE' ||
      error?.sqlState === '42P01' ||
      error?.code === '42P01'
    )
      return [];
    throw error;
  });
  const applied = new Set(history.map((row) => row.version));
  return loadMigrations(dir).filter((m) => !applied.has(m.version)).length;
}

/**
 * A pool for migrations: the direct (non-pooler) endpoint when DIRECT_DATABASE_URL is
 * configured, because the session advisory lock below does not survive PgBouncer
 * transaction pooling. Locally there is only one string, so this is the app config.
 * @param {import('../config/database.js').DatabaseConfig} config
 * @param {{ logger?: import('pino').Logger }} [options]
 */
export function createMigrationPool(config, options) {
  const direct = config.direct ?? config;
  // The advisory lock holds one connection for the whole run; migrations need another.
  return createDatabasePool(
    { ...direct, poolMax: Math.max(2, direct.poolMax ?? direct.connectionLimit ?? 2) },
    options,
  );
}

/**
 * Applies pending migrations in order, holding a session advisory lock so two runners
 * cannot interleave. The pool must be on the direct endpoint (createMigrationPool).
 * Each migration's statements and its history row commit in ONE transaction: Postgres
 * DDL is transactional, so a failure rolls the whole file back and the fix is simply
 * to correct the cause and re-run — no partial schema to repair by hand.
 *
 * @param {import('./pool.js').PgPool} pool
 * @param {{ dir?: string, dryRun?: boolean, allowNewer?: boolean, log?: (message: string) => void }} [options]
 * @returns {Promise<{ applied: string[], pending: string[], alreadyApplied: number }>}
 */
export async function runMigrations(
  pool,
  { dir = MIGRATIONS_DIR, dryRun = false, allowNewer = false, log } = {},
) {
  const migrations = loadMigrations(dir);
  const unlock = await acquireAdvisoryLock(pool, LOCK_NAME, LOCK_TIMEOUT_SECONDS);
  if (!unlock) {
    throw new MigrationError('Another migration run holds the lock; try again later');
  }
  try {
    await pool.query(HISTORY_TABLE_SQL);
    const history = await readHistory(pool);
    const pending = planMigrations(migrations, history, { allowNewer });
    if (dryRun) {
      return { applied: [], pending: pending.map((m) => m.name), alreadyApplied: history.length };
    }

    const applied = [];
    for (const migration of pending) {
      const startedAt = Date.now();
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        for (const [index, statement] of migration.statements.entries()) {
          try {
            await connection.query(statement);
          } catch (error) {
            // Privilege errors can name the account; keep that out of the output.
            const reason = String(error.message).replace(/'[^']*'@'[^']*'/g, '<account>');
            throw new MigrationError(
              `Migration ${migration.name} failed at statement ${index + 1} of ` +
                `${migration.statements.length} (${error.sqlState ?? error.code ?? 'error'}: ${reason}). ` +
                'The whole migration was rolled back; fix the cause, then re-run.',
              { cause: error },
            );
          }
        }
        await connection.execute(
          'INSERT INTO schema_migrations (version, name, checksum, execution_ms) VALUES (?, ?, ?, ?)',
          [migration.version, migration.name, migration.checksum, Date.now() - startedAt],
        );
        await connection.commit();
      } catch (error) {
        await connection.rollback().catch(() => connection.destroy());
        throw error;
      } finally {
        connection.release();
      }
      applied.push(migration.name);
      log?.(`applied ${migration.name}`);
    }
    return { applied, pending: [], alreadyApplied: history.length };
  } finally {
    await unlock();
  }
}
