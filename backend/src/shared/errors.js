/**
 * An expected, client-facing error. Its message and code are safe to return in responses.
 * Anything that is not an AppError is treated as an internal error and sanitized.
 */
export class AppError extends Error {
  /**
   * @param {number} status HTTP status code.
   * @param {string} code Stable machine-readable code, e.g. 'NOT_FOUND'.
   * @param {string} message Human-readable, non-sensitive message.
   * @param {unknown} [details] Optional non-sensitive details (e.g. validation issues).
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
