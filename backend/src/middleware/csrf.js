import { AppError } from '../shared/errors.js';
import { cookieNames, setCsrfCookie } from '../shared/security/cookies.js';
import { hmac, randomToken, safeEqual } from '../shared/security/tokens.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Paths exempt from Origin and CSRF checks because they are not browser requests and carry
 * their own authentication (the Meta route validates its HMAC signature).
 */
export const CSRF_EXEMPT_PATHS = Object.freeze([
  '/v1/webhooks/meta',
  '/v1/external/orders',
  '/v1/webhooks/woocommerce',
]);

/** The CSRF token for a key: HMAC-SHA256(CSRF_SECRET, key). */
export function csrfTokenFor(auth, key) {
  return hmac(auth.csrfSecret, key);
}

/**
 * Issues a fresh CSRF key cookie and returns its token. Called by GET /auth/csrf when no valid
 * key exists, and at every sign-in so a key planted before login cannot be reused.
 * @param {import('express').Response} res
 * @param {import('../config/env.js').AuthConfig} auth
 */
export function issueCsrfToken(res, auth) {
  const key = randomToken();
  setCsrfCookie(res, auth, key);
  return csrfTokenFor(auth, key);
}

/**
 * Returns the token for the request's existing CSRF key, or issues a new key.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('../config/env.js').AuthConfig} auth
 */
export function currentOrNewCsrfToken(req, res, auth) {
  const key = req.cookies?.[cookieNames(auth).csrf];
  return typeof key === 'string' && KEY_PATTERN.test(key)
    ? csrfTokenFor(auth, key)
    : issueCsrfToken(res, auth);
}

/**
 * Rejects state-changing requests whose Origin is not exactly the app origin. Browsers always
 * send Origin on cross-site and same-site fetch POSTs; a missing Origin is rejected too.
 * @param {{ appOrigin: string }} config
 */
export function requireTrustedOrigin(config) {
  return function checkOrigin(req, res, next) {
    if (SAFE_METHODS.has(req.method) || CSRF_EXEMPT_PATHS.includes(req.path)) return next();
    if (req.headers.origin !== config.appOrigin) {
      return next(new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.'));
    }
    return next();
  };
}

/**
 * Signed double-submit CSRF check for every state-changing request, including login, register,
 * refresh and logout. The key lives in an HttpOnly cookie; the client sends the matching token
 * (obtained from GET /api/v1/auth/csrf) in the X-CSRF-Token header. A cross-site attacker can
 * neither read the token nor compute it without CSRF_SECRET.
 * @param {{ auth: import('../config/env.js').AuthConfig }} config
 */
export function requireCsrfToken(config) {
  const names = cookieNames(config.auth);
  return function checkCsrf(req, res, next) {
    if (SAFE_METHODS.has(req.method) || CSRF_EXEMPT_PATHS.includes(req.path)) return next();
    const key = req.cookies?.[names.csrf];
    const header = req.get('X-CSRF-Token');
    const valid =
      typeof key === 'string' &&
      KEY_PATTERN.test(key) &&
      typeof header === 'string' &&
      safeEqual(header, csrfTokenFor(config.auth, key));
    if (!valid) {
      return next(new AppError(403, 'CSRF_INVALID', 'Security token is missing or invalid.'));
    }
    return next();
  };
}
