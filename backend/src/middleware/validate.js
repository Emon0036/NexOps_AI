import { AppError } from '../shared/errors.js';

/**
 * Validates and replaces request parts with their parsed values. Schemas should be strict
 * objects, so unknown fields (e.g. `role`, `user_id`) are rejected rather than ignored.
 * Error details list paths and messages only, never the submitted values.
 * @param {{ body?: import('zod').ZodType, params?: import('zod').ZodType, query?: import('zod').ZodType }} schemas
 */
export function validate(schemas) {
  return function validateRequest(req, res, next) {
    const issues = [];
    const parsed = {};
    for (const part of ['params', 'query', 'body']) {
      const schema = schemas[part];
      if (!schema) continue;
      const input = part === 'body' ? (req.body ?? {}) : req[part];
      const result = schema.safeParse(input);
      if (result.success) {
        parsed[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          issues.push({
            location: part,
            path: issue.path.join('.'),
            message: issue.code === 'unrecognized_keys' ? 'Unknown field.' : issue.message,
            ...(issue.code === 'unrecognized_keys' ? { fields: issue.keys } : {}),
          });
        }
      }
    }
    if (issues.length > 0) {
      return next(new AppError(400, 'VALIDATION_FAILED', 'Some fields are invalid.', { issues }));
    }
    // Express 5 exposes req.query as a getter, so parsed values live on req.valid.
    req.valid = parsed;
    return next();
  };
}
