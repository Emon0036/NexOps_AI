/**
 * An ILIKE pattern that matches `value` anywhere, with the user's own `%`, `_` and `\` treated
 * as literal characters (Postgres' default LIKE escape character is the backslash). Callers use
 * ILIKE so search stays case-insensitive, as it was under MySQL's ci collation.
 * @param {string} value
 */
export const containsPattern = (value) => `%${String(value).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
