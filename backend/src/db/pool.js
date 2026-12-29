import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';

/**
 * Session settings applied to every pooled connection: UTC for all TIMESTAMP/NOW() handling and
 * strict SQL so invalid values, zero dates and silent engine substitution fail instead of being
 * coerced.
 */
const SESSION_SQL =
  "SET time_zone = '+00:00', sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE," +
  "ERROR_FOR_DIVISION_BY_ZERO,ONLY_FULL_GROUP_BY,NO_ENGINE_SUBSTITUTION'";

/**
 * @param {import('../config/database.js').DatabaseConfig} config
 * @returns {import('mysql2').SslOptions | undefined}
 */
function sslOptions(config) {
  if (config.sslMode === 'disabled') return undefined;
  const ca = config.caCert ?? (config.caPath ? readFileSync(config.caPath, 'utf8') : undefined);
  return { rejectUnauthorized: true, ...(ca ? { ca } : {}) };
}

/**
 * Creates the mysql2 connection pool. Connections open lazily on first use.
 *
 * Type handling: DATETIME values are read and written as UTC; BIGINT and DECIMAL come back as
 * strings so IDs and money never pass through JavaScript floating point.
 *
 * @param {import('../config/database.js').DatabaseConfig} config
 * @param {{ logger?: import('pino').Logger }} [options]
 * @returns {import('mysql2/promise').Pool}
 */
export function createDatabasePool(config, { logger } = {}) {
  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: sslOptions(config),
    // Without TLS, MySQL 8's caching_sha2_password login fetches the server's RSA key. That is
    // only unsafe when the network can be intercepted; `disabled` is accepted solely for a
    // loopback host outside production (config/database.js), so it is allowed only there.
    allowPublicKeyRetrieval: config.sslMode === 'disabled',
    charset: 'utf8mb4',
    timezone: 'Z',
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    multipleStatements: false,
    connectionLimit: config.connectionLimit,
    maxIdle: config.connectionLimit,
    idleTimeout: 60_000,
    queueLimit: 100,
    connectTimeout: 10_000,
    enableKeepAlive: true,
  });

  // `connection` hands over the callback-style core connection; commands on one connection run
  // in order, so these settings apply before any query from the application.
  pool.on('connection', (connection) => {
    connection.query(SESSION_SQL, (error) => {
      if (error) {
        logger?.error({ err: { code: error.code } }, 'database session setup failed');
        connection.destroy();
      }
    });
  });

  return pool;
}

/**
 * Checks that the database answers within the time limit. Never throws, and never returns error
 * details, so callers can expose the result publicly.
 * @param {import('mysql2/promise').Pool} pool
 * @param {{ timeoutMs?: number, logger?: import('pino').Logger }} [options]
 * @returns {Promise<boolean>}
 */
export async function pingDatabase(pool, { timeoutMs = 2_000, logger } = {}) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      pool.query({ sql: 'SELECT 1', timeout: timeoutMs }).then(() => 'ok'),
      timeout,
    ]);
    if (outcome !== 'ok') logger?.warn('database ping timed out');
    return outcome === 'ok';
  } catch (error) {
    // Log the driver code only: messages can contain the host name or user.
    logger?.warn({ err: { code: error?.code ?? 'UNKNOWN' } }, 'database ping failed');
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs `work` inside one transaction on a dedicated connection. Commits when it resolves and
 * rolls back when it throws (the error is re-thrown). Use for multi-row invariants.
 * DDL statements commit implicitly in MySQL and must not be used inside.
 * @template T
 * @param {import('mysql2/promise').Pool} pool
 * @param {(connection: import('mysql2/promise').PoolConnection) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function withTransaction(pool, work) {
  const connection = await pool.getConnection();
  let destroyed = false;
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // The connection is in an unknown state: never hand it back to the pool.
      connection.destroy();
      destroyed = true;
    }
    throw error;
  } finally {
    if (!destroyed) connection.release();
  }
}
