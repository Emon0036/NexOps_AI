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
 * "Duplicate entry 'person@example.com' for key …". Only the driver's code, the quoted-out message
 * and the stack frames are logged.
 */
export function serializeError(error) {
  const out = pino.stdSerializers.err(error);
  if (!out || typeof out !== 'object' || !('sqlMessage' in out || 'sql' in out)) return out;
  const text = String(out.message).replace(/'[^']*'/g, "'…'");
  const frames = String(out.stack ?? '').match(/^\s+at .*$/gm) ?? [];
  return {
    type: out.type,
    code: out.code,
    errno: out.errno,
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
