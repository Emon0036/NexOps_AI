/**
 * A LIKE pattern that matches `value` anywhere, with the user's own `%`, `_` and `\` treated as
 * literal characters (MySQL's default LIKE escape character is the backslash).
 * @param {string} value
 */
export const containsPattern = (value) => `%${String(value).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
