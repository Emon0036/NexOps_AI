import { randomUUID } from 'node:crypto';

/**
 * Assigns a server-generated request ID and logs one structured line per completed request.
 * Client-supplied request IDs are ignored so they cannot be used for log injection.
 * Only the path (no query string) is logged, so tokens in URLs never reach the logs.
 * @param {import('pino').Logger} logger
 */
export function requestContext(logger) {
  return function attachRequestContext(req, res, next) {
    const requestId = randomUUID();
    const startedAt = process.hrtime.bigint();

    req.id = requestId;
    req.log = logger.child({ requestId });
    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      req.log[level](
        {
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          durationMs: Math.round(durationMs * 10) / 10,
        },
        'request completed',
      );
    });

    next();
  };
}
