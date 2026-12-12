import { AppError } from '../shared/errors.js';

/** Converts any unmatched route into a 404 error envelope. */
export function notFoundHandler(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', 'The requested resource was not found.'));
}

/**
 * Maps known body-parser failures to safe client errors.
 * @param {any} err
 * @returns {AppError | null}
 */
function fromBodyParserError(err) {
  if (err?.type === 'entity.too.large') {
    return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
  }
  if (err?.type === 'entity.parse.failed') {
    return new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
  if (err?.type === 'encoding.unsupported' || err?.type === 'charset.unsupported') {
    return new AppError(415, 'UNSUPPORTED_ENCODING', 'Unsupported request encoding.');
  }
  return null;
}

/**
 * Central error handler. Always responds with the standard error envelope:
 *   { error: { code, message, requestId, details? } }
 * Unexpected errors are logged in full but returned as a generic 500, so stack traces,
 * SQL and internal messages never reach the client.
 */
// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity.
export function errorHandler(err, req, res, next) {
  const appError = err instanceof AppError ? err : fromBodyParserError(err);
  const log = req.log;

  if (appError) {
    if (appError.status >= 500) log?.error({ err }, 'request failed');
  } else {
    log?.error({ err }, 'unhandled error');
  }

  const status = appError?.status ?? 500;
  const body = {
    error: {
      code: appError?.code ?? 'INTERNAL_ERROR',
      message: appError?.message ?? 'An unexpected error occurred.',
      requestId: req.id,
    },
  };
  if (appError?.details !== undefined) body.error.details = appError.details;

  if (res.headersSent) {
    res.end();
    return;
  }
  res.status(status).json(body);
}
