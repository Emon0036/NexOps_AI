import pg from 'pg';

/**
 * Postgres pool with the mysql2/promise surface this codebase was written against, so the
 * ~550 `execute/query` call sites do not change shape:
 *
 *   const [rows]   = await db.execute(sql, params)  // SELECT -> rows array
 *   const [result] = await db.execute(sql, params)  // INSERT/UPDATE/DELETE -> result object
 *   result.affectedRows   (pg rowCount; for UPDATE this counts matched rows, where MySQL
 *                          counted changed rows — see reports/data-layer.md §2.7)
 *   result.insertId       (from an explicit `RETURNING id` on the INSERT; string, like
 *                          every other bigint here — callers already String() it)
 *   pool.getConnection()  -> connection with execute/query/release/destroy/
 *                            beginTransaction/commit/rollback
 *   pool.end(), withTransaction(pool, work), pingDatabase(pool)
 *   '?' placeholders, including mysql2's `IN (?)` array expansion
 *   error.code === 'ER_DUP_ENTRY' etc., mapped from SQLSTATE (kept as error.sqlState,
 *   with error.constraint / error.detail preserved)
 *
 * What the adapter deliberately does NOT translate: MySQL-only SQL syntax
 * (ON DUPLICATE KEY UPDATE, INSERT IGNORE, IF(), UTC_TIMESTAMP(3), INTERVAL ? DAY,
 * DELETE/UPDATE ... LIMIT, UPDATE ... JOIN). Those are edited explicitly at their call
 * sites so the SQL in the repo is the SQL that runs.
 *
 * Transactions: Postgres aborts the whole transaction on any error (later statements
 * fail 25P02); MySQL let a service catch ER_DUP_ENTRY mid-transaction and keep going,
 * and this codebase does that. Inside a transaction each statement therefore runs
 * under a SAVEPOINT that is rolled back on error, restoring MySQL semantics at the
 * cost of extra round trips. Deadlocks/serialization failures (40P01/40001) still
 * abort everything — callers already retry those at transaction level.
 * Explicit transaction-control statements (SAVEPOINT / RELEASE / ROLLBACK TO, and
 * BEGIN / COMMIT / plain ROLLBACK issued through execute/query) are never wrapped:
 * RELEASE of the adapter's savepoint would destroy a caller savepoint created inside
 * it (external.worker's `SAVEPOINT import_order`), and wrapping COMMIT would leave
 * the adapter releasing a savepoint in a transaction that no longer exists.
 *
 * Neon: the app pool uses the pooled (-pooler) connection string. Session-level
 * features (advisory locks for migrations) must use the direct endpoint —
 * see acquireAdvisoryLock and config/database.js.
 */

// ---------------------------------------------------------------------------
// Placeholder conversion: '?' -> '$n', with mysql2-style array expansion.
// String-literal, quoted-identifier, line/block-comment and dollar-quote aware,
// so a '?' inside '...' or a comment is never treated as a placeholder.
// Do not mix literal $n placeholders with '?' in one statement.
// ---------------------------------------------------------------------------

/**
 * @param {string} sql      SQL with '?' placeholders (Postgres dialect)
 * @param {unknown[]} [params]
 * @returns {{ text: string, values: unknown[] }}
 */
export function convertPlaceholders(sql, params = []) {
  if (!Array.isArray(params)) throw new TypeError('params must be an array');
  let text = '';
  const values = [];
  let p = 0; // next param index
  let i = 0;
  const n = sql.length;

  const pushParam = (value) => {
    values.push(normalizeParam(value));
    return `$${values.length}`;
  };

  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment
    if (ch === '-' && next === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      text += sql.slice(i, stop);
      i = stop;
      continue;
    }
    // Block comment (Postgres nests them)
    if (ch === '/' && next === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') depth += 1;
        else if (sql[j] === '*' && sql[j + 1] === '/') depth -= 1;
        j += 1;
      }
      text += sql.slice(i, j);
      i = j;
      continue;
    }
    // String literal, optionally E'...' with backslash escapes. In a plain '...'
    // (standard-conforming strings) backslash is literal and '' is the escaped quote.
    const isEscapeString =
      (ch === 'E' || ch === 'e') && next === "'" && !/[A-Za-z0-9_$]/.test(sql[i - 1] ?? '');
    if (ch === "'" || isEscapeString) {
      let j = i + (isEscapeString ? 2 : 1);
      while (j < n) {
        if (isEscapeString && sql[j] === '\\') {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      text += sql.slice(i, j);
      i = j;
      continue;
    }
    // Double-quoted identifier
    if (ch === '"') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      text += sql.slice(i, j);
      i = j;
      continue;
    }
    // Dollar-quoted string: $tag$ ... $tag$
    if (ch === '$') {
      const m = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const end = sql.indexOf(tag, i + tag.length);
        const stop = end === -1 ? n : end + tag.length;
        text += sql.slice(i, stop);
        i = stop;
        continue;
      }
    }
    // Placeholder
    if (ch === '?') {
      if (p >= params.length) {
        throw new Error(`Not enough params: placeholder #${p + 1} has no value`);
      }
      const value = params[p];
      p += 1;
      if (Array.isArray(value)) {
        // mysql2 `IN (?)` expansion. Empty array -> IN (NULL): matches nothing,
        // same net effect as the guards callers already write around empty lists.
        text += value.length === 0 ? 'NULL' : value.map((v) => pushParam(v)).join(', ');
      } else {
        text += pushParam(value);
      }
      i += 1;
      continue;
    }
    text += ch;
    i += 1;
  }

  if (p !== params.length) {
    throw new Error(`Too many params: ${params.length} given, ${p} placeholders`);
  }
  return { text, values };
}

/** Values mysql2 accepted that pg needs help with. */
function normalizeParam(value) {
  if (value === undefined) return null; // mysql2 binds undefined as NULL in execute()
  if (typeof value === 'bigint') return value.toString();
  // Date, Buffer, boolean, number, string pass through. Plain objects are left to pg
  // (JSON for jsonb); callers that write JSON columns already JSON.stringify.
  return value;
}

// ---------------------------------------------------------------------------
// Error mapping: SQLSTATE -> the ER_* codes the catch sites already test.
// Original SQLSTATE/constraint/detail are preserved on the error object.
// ---------------------------------------------------------------------------

const SQLSTATE_TO_ER = {
  23505: 'ER_DUP_ENTRY', // unique_violation
  23514: 'ER_CHECK_CONSTRAINT_VIOLATED', // check_violation
  23502: 'ER_BAD_NULL_ERROR', // not_null_violation
  22001: 'ER_DATA_TOO_LONG', // string_data_right_truncation
  22003: 'ER_DATA_OUT_OF_RANGE', // numeric_value_out_of_range
  '22P02': 'ER_TRUNCATED_WRONG_VALUE', // invalid_text_representation
  '42P01': 'ER_NO_SUCH_TABLE', // undefined_table
  42703: 'ER_BAD_FIELD_ERROR', // undefined_column
  42883: 'ER_SP_DOES_NOT_EXIST', // undefined_function
  42601: 'ER_PARSE_ERROR', // syntax_error
  '40P01': 'ER_LOCK_DEADLOCK', // deadlock_detected
  40001: 'ER_LOCK_DEADLOCK', // serialization_failure: same whole-transaction retry
  '55P03': 'ER_LOCK_WAIT_TIMEOUT', // lock_not_available (NOWAIT / lock_timeout)
  57014: 'ER_QUERY_INTERRUPTED', // query_canceled (statement_timeout)
  28000: 'ER_ACCESS_DENIED_ERROR', // invalid_authorization_specification
  '28P01': 'ER_ACCESS_DENIED_ERROR', // invalid_password
};

/** @param {Error & { code?: string, detail?: string, constraint?: string }} error */
export function mapError(error) {
  if (!error || typeof error !== 'object') return error;
  const sqlState = error.code;
  if (typeof sqlState !== 'string' || !/^[0-9A-Z]{5}$/.test(sqlState)) return error;
  error.sqlState = sqlState;
  if (sqlState === '23503') {
    // foreign_key_violation covers both MySQL directions; pg's detail says which:
    //   insert/update: 'Key (x)=(1) is not present in table "y".'
    //   delete/update: 'Key (x)=(1) is still referenced from table "z".'
    error.code = /still referenced/.test(error.detail ?? '')
      ? 'ER_ROW_IS_REFERENCED_2'
      : 'ER_NO_REFERENCED_ROW_2';
  } else if (SQLSTATE_TO_ER[sqlState]) {
    error.code = SQLSTATE_TO_ER[sqlState];
  }
  // Unmapped SQLSTATEs keep their code; error.sqlState always carries the original.
  // orderPlacement matches the constraint name inside error.message; pg's message
  // already contains it, and error.constraint carries it structured.
  return error;
}

// ---------------------------------------------------------------------------
// Result shaping: pg { rows, rowCount, command } -> mysql2 [rowsOrResult, fields]
// ---------------------------------------------------------------------------

function shapeResult(pgResult) {
  // A parameterless multi-statement query (simple protocol) returns an array of
  // results; mysql2 with multipleStatements off never produced those, so surface
  // the last statement's result.
  const result = Array.isArray(pgResult) ? pgResult.at(-1) : pgResult;
  const { rows, rowCount, command, fields } = result;
  if (command === 'SELECT' || command === 'WITH') return [rows, fields];
  return [
    {
      affectedRows: rowCount ?? 0,
      // Filled from an explicit RETURNING id (added at insertId call sites).
      // Multi-row INSERT ... RETURNING: last id; every insertId caller inserts one row.
      insertId: rows.length > 0 && 'id' in rows[0] ? rows[rows.length - 1].id : 0,
      changedRows: rowCount ?? 0, // unused in this codebase; PG has no matched/changed split
      warningStatus: 0,
    },
    fields,
  ];
}

// ---------------------------------------------------------------------------
// Client / pool wrappers
// ---------------------------------------------------------------------------

let savepointSeq = 0;

/**
 * Classifies an explicit transaction-control statement, or returns null for an
 * ordinary statement. Leading whitespace and comments are skipped; the keyword
 * must start the statement, so a column or string named e.g. "commit" in a
 * SELECT/INSERT never matches.
 * @param {string} sql
 * @returns {'begin' | 'end' | 'savepoint' | null}
 */
export function transactionControlKind(sql) {
  let rest = String(sql);
  for (;;) {
    rest = rest.trimStart();
    if (rest.startsWith('--')) {
      const end = rest.indexOf('\n');
      if (end === -1) return null;
      rest = rest.slice(end + 1);
    } else if (rest.startsWith('/*')) {
      let depth = 1;
      let j = 2;
      while (j < rest.length && depth > 0) {
        if (rest[j] === '/' && rest[j + 1] === '*') {
          depth += 1;
          j += 2;
        } else if (rest[j] === '*' && rest[j + 1] === '/') {
          depth -= 1;
          j += 2;
        } else {
          j += 1;
        }
      }
      if (depth > 0) return null;
      rest = rest.slice(j);
    } else {
      break;
    }
  }
  if (/^(?:BEGIN\b|START\s+TRANSACTION\b)/i.test(rest)) return 'begin';
  if (/^ROLLBACK\s+(?:(?:WORK|TRANSACTION)\s+)?TO\b/i.test(rest)) return 'savepoint';
  if (/^(?:COMMIT\b|END\b|ABORT\b|ROLLBACK\b)/i.test(rest)) return 'end';
  if (/^(?:SAVEPOINT\b|RELEASE\b)/i.test(rest)) return 'savepoint';
  return null;
}

export class PgConnection {
  /**
   * @param {import('pg').PoolClient} client
   * @param {{ savepointPerStatement?: boolean }} [options]
   */
  constructor(client, { savepointPerStatement = true } = {}) {
    this.client = client;
    this.savepointPerStatement = savepointPerStatement;
    this.inTransaction = false;
    this.released = false;
    // One statement at a time per connection: callers Promise.all() lookups on a
    // transaction connection, and interleaved savepoints would destroy each other
    // (RELEASE of an earlier savepoint drops later ones). pg serializes on the
    // wire anyway; this keeps the savepoint wrapper atomic per statement.
    this.queue = Promise.resolve();
  }

  #enqueue(work) {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => {});
    return run;
  }

  #run(sql, params, options = {}) {
    return this.#enqueue(() => this.#runNow(sql, params, options));
  }

  async #runNow(sql, params, { timeout } = {}) {
    const { text, values } = convertPlaceholders(sql, params);
    // See the file header: a savepoint per statement inside a transaction restores
    // MySQL's catch-and-continue semantics. Deadlocks still abort everything.
    // Transaction-control statements pass through unwrapped (see header).
    const control = transactionControlKind(sql);
    const useSavepoint = this.inTransaction && this.savepointPerStatement && !control;
    const sp = useSavepoint ? `sp_${(savepointSeq += 1)}` : null;
    if (sp) await this.client.query(`SAVEPOINT ${sp}`);
    try {
      // No values -> simple protocol, so parameterless multi-statement SQL still
      // works (dump/restore helpers). With values, pg parameterizes; never pass a
      // statement name, so PgBouncer transaction pooling stays safe.
      const query =
        values.length === 0 && !timeout
          ? this.client.query(text)
          : this.client.query({
              text,
              values,
              ...(timeout ? { query_timeout: Math.trunc(timeout) } : {}),
            });
      const result = await query;
      if (sp) await this.client.query(`RELEASE SAVEPOINT ${sp}`);
      // Keep the flag honest when BEGIN/COMMIT/ROLLBACK go through execute/query
      // instead of beginTransaction/commit/rollback.
      if (control === 'begin') this.inTransaction = true;
      else if (control === 'end') this.inTransaction = false;
      return shapeResult(result);
    } catch (error) {
      if (sp && error.code !== '40P01' && error.code !== '40001') {
        await this.client.query(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
        await this.client.query(`RELEASE SAVEPOINT ${sp}`).catch(() => {});
      }
      throw mapError(error);
    }
  }

  /** mysql2 execute() == prepared; pg parameterizes the same way. Identical here. */
  execute(sql, params = []) {
    return this.#run(sql, params);
  }

  /** mysql2 query() also accepts { sql, timeout }; timeout is pg's query_timeout. */
  query(sqlOrOptions, params = []) {
    if (sqlOrOptions && typeof sqlOrOptions === 'object') {
      return this.#run(sqlOrOptions.sql, params, { timeout: sqlOrOptions.timeout });
    }
    return this.#run(sqlOrOptions, params);
  }

  beginTransaction() {
    return this.#enqueue(async () => {
      await this.client.query('BEGIN');
      this.inTransaction = true;
    });
  }

  commit() {
    return this.#enqueue(async () => {
      await this.client.query('COMMIT');
      this.inTransaction = false;
    });
  }

  rollback() {
    return this.#enqueue(async () => {
      await this.client.query('ROLLBACK');
      this.inTransaction = false;
    });
  }

  release() {
    if (!this.released) {
      this.released = true;
      this.client.release();
    }
  }

  /** mysql2 destroy(): drop the connection instead of returning it to the pool. */
  destroy() {
    if (!this.released) {
      this.released = true;
      this.client.release(new Error('connection destroyed by caller'));
    }
  }
}

export class PgPool {
  /**
   * @param {import('pg').Pool} pool
   * @param {{ savepointPerStatement?: boolean, config?: object }} [options]
   */
  constructor(pool, options = {}) {
    this.pool = pool;
    this.options = options;
    /** The DatabaseConfig this pool was built from (transfer.js needs it for pg_dump). */
    this.config = options.config;
  }

  async #withClient(fn) {
    const client = await this.pool.connect();
    try {
      return await fn(new PgConnection(client, this.options));
    } finally {
      client.release();
    }
  }

  execute(sql, params = []) {
    return this.#withClient((conn) => conn.execute(sql, params));
  }

  query(sql, params = []) {
    return this.#withClient((conn) => conn.query(sql, params));
  }

  async getConnection() {
    const client = await this.pool.connect();
    return new PgConnection(client, this.options);
  }

  /** pg-style alias for getConnection(). */
  connect() {
    return this.getConnection();
  }

  async end() {
    await this.pool.end();
  }

  /** Quote an identifier the way mysql.escapeId did (transfer.js / testDatabase.js). */
  escapeId(name) {
    return `"${String(name).replaceAll('"', '""')}"`;
  }
}

/**
 * Wrap an existing pg Pool. Exported separately from createDatabasePool so unit
 * tests can inject a fake pool without a server.
 */
export function wrapPgPool(pgPool, options = {}) {
  return new PgPool(pgPool, { savepointPerStatement: true, ...options });
}

// ---------------------------------------------------------------------------
// Type parsers: preserve mysql2's value shapes
// ---------------------------------------------------------------------------

/**
 * mysql2 was configured: timezone 'Z', bigNumberStrings, decimalNumbers:false.
 * pg defaults already return int8 and numeric as strings, json/jsonb as parsed
 * objects, bytea as Buffer and boolean as boolean — all matching. They are pinned
 * explicitly here so a pg default change cannot silently alter money/ID handling.
 * Two differ from mysql2 and are fixed: `date` (pg 'YYYY-MM-DD' string; mysql2
 * returned a Date and operations.service calls row.expense_date.toISOString()) and
 * naive `timestamp` (pg parses in the process timezone; mysql2 treated DATETIME as
 * UTC — the schema uses timestamptz everywhere, so this is belt-and-braces).
 */
export function installTypeParsers() {
  pg.types.setTypeParser(20, (v) => v); // int8 -> string (IDs, COUNT(*), SUM(int))
  pg.types.setTypeParser(1700, (v) => v); // numeric -> string (money)
  pg.types.setTypeParser(16, (v) => v === 't'); // boolean
  pg.types.setTypeParser(114, (v) => JSON.parse(v)); // json
  pg.types.setTypeParser(3802, (v) => JSON.parse(v)); // jsonb
  pg.types.setTypeParser(17, (v) =>
    v.startsWith('\\x') ? Buffer.from(v.slice(2), 'hex') : Buffer.from(v),
  ); // bytea -> Buffer (media_blobs, token hashes)
  pg.types.setTypeParser(1082, (v) => new Date(`${v}T00:00:00.000Z`)); // date -> Date (UTC)
  pg.types.setTypeParser(1114, (v) => new Date(`${v.replace(' ', 'T')}Z`)); // timestamp -> UTC
  // 1184 timestamptz: pg's default already returns a correct Date.
}

installTypeParsers();

// ---------------------------------------------------------------------------
// Pool creation
// ---------------------------------------------------------------------------

/**
 * Creates the connection pool. Connections open lazily on first use.
 * Pass the pooled config for the app; the direct config (`config.direct`) for
 * migrations, advisory locks and pg_dump/pg_restore.
 *
 * @param {import('../config/database.js').DatabaseConfig} config
 * @param {{ logger?: import('pino').Logger }} [options]
 * @returns {PgPool}
 */
export function createDatabasePool(config, { logger } = {}) {
  const connectionString = config.url ?? config.connectionString;
  if (!connectionString) {
    throw new Error('createDatabasePool needs a config with a database url');
  }
  // sslmode is validated in config/database.js; strip it from the string handed to pg
  // so the explicit ssl option below is the single source of truth (pg would otherwise
  // warn about sslmode=require and may change its meaning in v9). channel_binding is
  // left in place — pg honours it.
  const url = new URL(connectionString);
  url.searchParams.delete('sslmode');
  const sslMode = config.sslMode ?? (url.hostname === 'localhost' ? 'disabled' : 'verify-full');

  const pool = new pg.Pool({
    connectionString: url.toString(),
    max: config.poolMax ?? config.connectionLimit ?? 5,
    // Short idle timeout so idle connections close and Neon compute can scale to
    // zero instead of burning the free CU-hour budget.
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    ssl: sslMode === 'disabled' ? false : { rejectUnauthorized: true },
    // Session timezone as a startup parameter (a SET would not stick through
    // PgBouncer transaction pooling). timestamptz math is timezone-independent;
    // this only affects rendering of any naive timestamp.
    options: '-c timezone=UTC',
  });
  pool.on('error', (error) => {
    // Idle-client errors (e.g. Neon compute scaled to zero and dropped the socket)
    // must not crash the process; pg discards the client and the next query
    // reconnects. Log the driver code only: messages can contain the host name.
    logger?.warn({ err: { code: error?.code ?? 'UNKNOWN' } }, 'idle database client error');
  });
  return wrapPgPool(pool, { config });
}

/**
 * Checks that the database answers within the time limit. Never throws, and never returns error
 * details, so callers can expose the result publicly.
 * @param {PgPool} pool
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
 * Unlike MySQL, DDL is transactional in Postgres, so migrations run inside one of these.
 * @template T
 * @param {PgPool} pool
 * @param {(connection: PgConnection) => Promise<T>} work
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

/**
 * Replacement for MySQL GET_LOCK/RELEASE_LOCK (migrator.js, transfer.js).
 * Session-level advisory lock: MUST run on a direct (non-PgBouncer) connection,
 * because transaction-mode pooling hands the session to another client between
 * statements and the lock would silently not be held. Returns an unlock function,
 * or null when the lock was not acquired within timeoutSeconds.
 * @param {PgPool} pool  pool built on the direct endpoint
 * @param {string} name
 * @param {number} [timeoutSeconds]
 * @returns {Promise<(() => Promise<void>) | null>}
 */
export async function acquireAdvisoryLock(pool, name, timeoutSeconds = 10) {
  const connection = await pool.getConnection();
  const deadline = Date.now() + timeoutSeconds * 1000;
  try {
    for (;;) {
      const [[row]] = await connection.execute(
        'SELECT pg_try_advisory_lock(hashtext(?)) AS acquired',
        [name],
      );
      if (row.acquired) break;
      if (Date.now() >= deadline) {
        connection.release();
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    let unlocked = false;
    return async () => {
      if (unlocked) return;
      unlocked = true;
      try {
        await connection.execute('SELECT pg_advisory_unlock(hashtext(?))', [name]);
        connection.release();
      } catch {
        connection.destroy(); // never return a possibly-locked session to the pool
      }
    };
  } catch (error) {
    connection.destroy();
    throw error;
  }
}
