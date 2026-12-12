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
 * Creates the structured JSON logger.
 * @param {{ logLevel: string }} config
 * @param {import('pino').DestinationStream} [destination] Optional stream (used by tests).
 */
export function createLogger(config, destination) {
  return pino(
    {
      level: config.logLevel,
      base: { service: 'nexops-backend' },
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
