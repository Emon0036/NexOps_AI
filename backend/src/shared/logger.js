import pino from 'pino';

/** Paths whose values must never reach log output. */
export const REDACTED_PATHS = [
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'apiKey',
  'authorization',
  'cookie',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.authorization',
  '*.cookie',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

/**
 * Database errors carry the statement, sometimes with the values in it, and messages such as
 * "Duplicate entry 'person@example.com' for key …". Postgres errors have no `sql`/`sqlMessage`;
 * the offending value rides in `detail` ("Key (email)=(person@example.com) already exists."),
 * sometimes `hint`, and in double-quoted message fragments ('invalid input syntax …: "…"').
 * Only an allowlist is logged: the driver's code/SQLSTATE, schema identifiers
 * (constraint/table/column), the quoted-out message and the stack frames — never
 * `detail`, `hint`, `sql`, `sqlMessage` or any other driver field.
 */
const DB_ERROR_FIELDS = [
  'sql',
  'sqlMessage',
  'detail',
  'hint',
  'sqlState',
  'severity',
  'constraint',
  'table',
  'column',
  'schema',
  'dataType',
  'internalQuery',
  'where',
];

export function serializeError(error) {
  const out = pino.stdSerializers.err(error);
  if (!out || typeof out !== 'object') return out;
  if (!DB_ERROR_FIELDS.some((field) => field in out)) return out;
  const text = String(out.message)
    .replace(/'[^']*'/g, "'…'")
    .replace(/"[^"]*"/g, '"…"');
  const frames = String(out.stack ?? '').match(/^\s+at .*$/gm) ?? [];
  return {
    type: out.type,
    code: out.code,
    sqlState: out.sqlState,
    errno: out.errno,
    constraint: out.constraint,
    table: out.table,
    column: out.column,
    message: text,
    stack: [text, ...frames].join('\n'),
  };
}

/**
 * Creates the structured JSON logger.
 * @param {{ logLevel: string }} config
 * @param {import('pino').DestinationStream} [destination] Optional stream (used by tests).
 */
export function createLogger(config, destination) {
  return pino(
    {
      level: config.logLevel,
      base: { service: 'nexops-backend' },
      serializers: { err: serializeError },
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
