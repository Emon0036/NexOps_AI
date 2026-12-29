/**
 * Auth cookie policy. All cookies are HttpOnly and SameSite=Lax. Over https (always in
 * production) they are Secure and use the __Host-/__Secure- prefixes, which stop subdomains from
 * overwriting them. Local development over http://localhost is the explicit exception: no Secure
 * flag and no prefix, because browsers refuse both on plain http.
 *
 * - access:  short-lived JWT, sent to the whole API (Path=/).
 * - refresh: opaque rotating token, sent only to /api/v1/auth (narrow path).
 * - csrf:    random key that the CSRF token is derived from (Path=/).
 */

export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/** @param {import('../../config/env.js').AuthConfig} auth */
export function cookieNames(auth) {
  return auth.secureCookies
    ? {
        access: '__Host-nexops_access',
        refresh: '__Secure-nexops_refresh',
        csrf: '__Host-nexops_csrf',
      }
    : { access: 'nexops_access', refresh: 'nexops_refresh', csrf: 'nexops_csrf' };
}

/**
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {string} path
 * @param {number} [maxAgeMs]
 */
function options(auth, path, maxAgeMs) {
  return {
    httpOnly: true,
    secure: auth.secureCookies,
    sameSite: 'lax',
    path,
    ...(maxAgeMs === undefined ? {} : { maxAge: maxAgeMs }),
  };
}

/**
 * Sets the access and refresh cookies for a session.
 * @param {import('express').Response} res
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {{ accessToken: string, refreshToken: string, refreshExpiresAt: Date }} tokens
 */
export function setSessionCookies(res, auth, { accessToken, refreshToken, refreshExpiresAt }) {
  const names = cookieNames(auth);
  res.cookie(names.access, accessToken, options(auth, '/', auth.accessTokenTtlSeconds * 1000));
  const refreshMaxAge = Math.max(0, refreshExpiresAt.getTime() - Date.now());
  res.cookie(names.refresh, refreshToken, options(auth, REFRESH_COOKIE_PATH, refreshMaxAge));
}

/**
 * @param {import('express').Response} res
 * @param {import('../../config/env.js').AuthConfig} auth
 */
export function clearSessionCookies(res, auth) {
  const names = cookieNames(auth);
  res.clearCookie(names.access, options(auth, '/'));
  res.clearCookie(names.refresh, options(auth, REFRESH_COOKIE_PATH));
}

/**
 * @param {import('express').Response} res
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {string} key
 */
export function setCsrfCookie(res, auth, key) {
  // Session cookie (no Max-Age): a new key is issued per browser session and at sign-in.
  res.cookie(cookieNames(auth).csrf, key, options(auth, '/'));
}
