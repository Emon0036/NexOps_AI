import { execFile, spawn } from 'node:child_process';
import { createReadStream, existsSync, openSync, closeSync, readdirSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import mysql from 'mysql2/promise';
import { STORAGE_KEY_PATTERN } from '../shared/storage/mediaStorage.js';
import { LOCK_NAME } from './migrator.js';

/** A problem the person running the command can act on. Messages never hold credentials. */
export class TransferError extends Error {}

const run = promisify(execFile);
const HISTORY = 'schema_migrations';

/** Finds mysqldump: MYSQLDUMP_PATH, then PATH, then the newest MySQL Server folder on Windows. */
export async function findMysqldump(env = process.env) {
  const root = join(env.ProgramFiles ?? 'C:\\Program Files', 'MySQL');
  const installed = existsSync(root)
    ? readdirSync(root)
        .filter((name) => name.startsWith('MySQL Server '))
        .sort()
        .reverse()
        .map((name) => join(root, name, 'bin', 'mysqldump.exe'))
        .filter((path) => existsSync(path))
    : [];
  for (const candidate of [env.MYSQLDUMP_PATH, 'mysqldump', ...installed]) {
    if (!candidate) continue;
    const found = await run(candidate, ['--version']).then(
      ({ stdout }) => !/mariadb/i.test(stdout),
      () => false,
    );
    if (found) return candidate;
  }
  throw new TransferError('mysqldump was not found; set MYSQLDUMP_PATH to its full path');
}

/**
 * Writes a consistent copy of one database to `file`. Reads only. The file appears under its
 * final name only when it is complete.
 * @param {import('../config/database.js').DatabaseConfig} config
 * @param {string} file
 */
export async function dumpDatabase(config, file) {
  if (existsSync(file)) throw new TransferError(`${file} already exists`);
  if (config.sslMode === 'verify' && !config.caPath) {
    throw new TransferError('the CA certificate file is needed (…CA_PATH)');
  }
  const binary = await findMysqldump();
  const args = [
    '--no-defaults',
    `--host=${config.host}`,
    `--port=${config.port}`,
    `--user=${config.user}`,
    '--protocol=TCP',
    ...(config.sslMode === 'verify'
      ? ['--ssl-mode=VERIFY_IDENTITY', `--ssl-ca=${config.caPath}`]
      : ['--ssl-mode=DISABLED', '--get-server-public-key']),
    '--single-transaction',
    '--set-gtid-purged=OFF',
    '--no-tablespaces',
    '--skip-add-drop-table',
    '--skip-add-locks',
    '--skip-disable-keys',
    '--hex-blob',
    '--default-character-set=utf8mb4',
    config.database,
  ];
  await mkdir(dirname(file), { recursive: true });
  const partial = `${file}.partial`;
  const out = openSync(partial, 'wx');
  let stderr = '';
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      const child = spawn(binary, args, {
        // The password travels in the child's environment, never on its command line.
        env: { ...process.env, MYSQL_PWD: config.password },
        stdio: ['ignore', out, 'pipe'],
        windowsHide: true,
      });
      child.stderr.on('data', (chunk) => (stderr += chunk));
      child.on('error', reject);
      child.on('close', resolve);
    });
  } finally {
    closeSync(out);
  }
  if (code !== 0 || !(await isCompleteDump(partial))) {
    await rm(partial, { force: true });
    const errorCode = /error:? (\d+)/i.exec(stderr)?.[1];
    throw new TransferError(
      `mysqldump failed${errorCode ? ` (MySQL error ${errorCode})` : ''}; no file was kept`,
    );
  }
  await rename(partial, file);
}

/** mysqldump writes its footer last, so a cut-off file has none. */
export async function isCompleteDump(file) {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, 200);
    const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString('utf8').includes('-- Dump completed');
  } finally {
    await handle.close();
  }
}

/**
 * Yields the statements of a mysqldump file one at a time. mysqldump escapes line breaks inside
 * values, so a statement ends exactly where a line ends with `;`.
 * @param {string} file
 */
export async function* dumpStatements(file) {
  let statement = '';
  const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!statement && (line.startsWith('--') || !line.trim())) continue;
    statement += (statement ? '\n' : '') + line;
    if (!line.endsWith(';')) continue;
    if (/^(USE|CREATE\s+DATABASE|DROP\s+DATABASE|DELIMITER)\b/i.test(statement)) {
      throw new TransferError('the file switches, creates or drops databases; it was not loaded');
    }
    yield statement.slice(0, -1);
    statement = '';
  }
  if (statement.trim()) throw new TransferError('the file ends in the middle of a statement');
}

/** Rows per table. @returns {Promise<Map<string, number>>} */
export async function tableCounts(db) {
  const [tables] = await db.query(
    `SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  const counts = new Map();
  for (const { name } of tables) {
    const [[row]] = await db.query(`SELECT COUNT(*) AS n FROM ${mysql.escapeId(name)}`);
    counts.set(name, Number(row.n));
  }
  return counts;
}

async function dropTables(connection, names) {
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const name of names) {
    await connection.query(`DROP TABLE IF EXISTS ${mysql.escapeId(name)}`);
  }
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');
}

/**
 * Loads a dump into a database that holds no data. A database with a single row in any table is
 * refused, so this can never overwrite anything. If loading fails, the tables it made are removed
 * again and the command can simply be repeated. Holds the migration lock throughout, so a server
 * starting at the same moment cannot change the schema underneath it.
 * @param {import('mysql2/promise').Pool} pool
 * @param {string} file
 * @param {(counts: Map<string, number>) => void} [verify]  Throws to reject the loaded data.
 */
export async function loadIntoEmptyDatabase(pool, file, verify) {
  if (!(await isCompleteDump(file))) {
    throw new TransferError('the file has no completion footer; it may be cut off');
  }
  const connection = await pool.getConnection();
  try {
    const [[lock]] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', [LOCK_NAME]);
    if (Number(lock.acquired) !== 1) {
      throw new TransferError(
        'a server is updating this database right now; try again in a minute',
      );
    }
    const existing = await tableCounts(connection);
    const filled = [...existing].filter(([name, count]) => name !== HISTORY && count > 0);
    if (filled.length) {
      throw new TransferError(
        `the target database already holds data (${filled.length} tables with rows). Nothing was changed`,
      );
    }
    // Only empty tables are left, e.g. from a first server start.
    await dropTables(connection, existing.keys());
    try {
      for await (const statement of dumpStatements(file)) await connection.query(statement);
      const counts = await tableCounts(connection);
      verify?.(counts);
      return counts;
    } catch (error) {
      try {
        await dropTables(connection, (await tableCounts(connection)).keys());
      } catch {
        throw new TransferError(
          `the connection was lost (${error?.code ?? 'UNKNOWN'}) and the target now holds an incomplete copy. Empty that database before trying again`,
        );
      }
      throw error;
    }
  } finally {
    // The dump changes session settings: close this connection (which also frees the lock).
    connection.destroy();
  }
}

/**
 * Copies image files into media_blobs for every media_assets row that has none yet.
 * @param {import('mysql2/promise').Pool} pool
 * @param {string} dir  The local media folder; only read.
 * @returns {Promise<{ copied: number, missing: number }>}
 */
export async function copyMediaFiles(pool, dir) {
  const [rows] = await pool.query(
    `SELECT a.storage_key AS storageKey FROM media_assets a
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
