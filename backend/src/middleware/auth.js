import { findActiveSessionUser } from '../modules/auth/auth.repository.js';
import { AppError } from '../shared/errors.js';
import { cookieNames } from '../shared/security/cookies.js';
import { hasCapability } from '../shared/security/permissions.js';
import { verifyAccessToken } from '../shared/security/tokens.js';

const BUSINESS_ID_PATTERN = /^[1-9]\d{0,19}$/;

const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');

/**
 * Authenticates the request from the access-token cookie: verifies the JWT, then confirms in
 * MySQL that the session is still active and the user is still enabled. Sets `req.auth`.
 * @param {{ db: import('../db/pool.js').PgPool, config: import('../config/env.js').AppConfig }} deps
 */
export function requireAuth({ db, config }) {
  const { access } = cookieNames(config.auth);
  return async function authenticate(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const claims = await verifyAccessToken(config.auth, req.cookies?.[access]);
    if (!claims) return next(unauthenticated());
    const user = await findActiveSessionUser(db, claims);
    if (!user) return next(unauthenticated());
    req.auth = {
      userId: claims.userId,
      sessionId: claims.sessionId,
      user: { id: String(user.id), name: user.name, email: user.email },
    };
    return next();
  };
}

/**
 * Resolves the tenant from the route (`:businessId`) and loads the caller's ACTIVE membership in
 * an ACTIVE business. Anything else answers 404, so the existence of other businesses is never
 * revealed. Sets `req.membership = { businessId, role }`. Never reads business or role from the
 * body, query or token.
 * @param {{ db: import('../db/pool.js').PgPool }} deps
 */
export function resolveBusinessMembership({ db }) {
  return async function loadMembership(req, res, next) {
    const businessId = req.params.businessId;
    if (!req.auth) return next(unauthenticated());
    if (typeof businessId !== 'string' || !BUSINESS_ID_PATTERN.test(businessId)) {
      return next(new AppError(404, 'NOT_FOUND', 'The requested resource was not found.'));
    }
    const [rows] = await db.execute(
      `SELECT m.role
         FROM business_members m
         JOIN businesses b ON b.id = m.business_id
        WHERE m.business_id = ? AND m.user_id = ?
          AND m.status = 'active' AND b.status = 'active'`,
      [businessId, req.auth.userId],
    );
    if (rows.length === 0) {
      return next(new AppError(404, 'NOT_FOUND', 'The requested resource was not found.'));
    }
    req.membership = { businessId, role: rows[0].role };
    return next();
  };
}

/**
 * Requires a capability for the caller's role in the current business (deny by default).
 * @param {string} capability
 */
export function requirePermission(capability) {
  return function checkPermission(req, res, next) {
    if (!req.membership || !hasCapability(req.membership.role, capability)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this.'));
    }
    return next();
  };
}
