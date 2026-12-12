import { ApiError } from '../../lib/apiClient.js';

/**
 * Turns an API failure into a form-level message and per-field messages. Messages come from the
 * server's safe error envelope, or are generic.
 * @param {unknown} error
 * @returns {{ message: string, fields: Record<string, string> }}
 */
export function describeAuthError(error) {
  if (!(error instanceof ApiError)) {
    return { message: 'Something went wrong. Please try again.', fields: {} };
  }
  const fields = {};
  for (const issue of error.details?.issues ?? []) {
    if (issue.path && !fields[issue.path]) fields[issue.path] = issue.message;
  }
  if (error.status === 0)
    return { message: 'Could not reach the server. Check your connection.', fields };
  if (error.status === 429) return { message: error.message, fields };
  if (error.status === 400 && Object.keys(fields).length > 0) {
    return { message: 'Please correct the highlighted fields.', fields };
  }
  if (error.status >= 500)
    return { message: 'The server had a problem. Please try again.', fields };
  return { message: error.message, fields };
}
