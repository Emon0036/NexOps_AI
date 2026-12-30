import { withTransaction } from '../../db/pool.js';
import { AppError } from '../../shared/errors.js';
import { hashPassword, verifyPassword } from '../../shared/security/passwords.js';
import { hashToken, randomToken, signAccessToken } from '../../shared/security/tokens.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import * as repo from './auth.repository.js';

/**
 * A refresh token that was rotated within this window is treated as a concurrent refresh from
 * another tab (no tokens issued, session kept). Reuse after the window is a replay: the session
 * is revoked.
 */
export const REFRESH_REUSE_GRACE_MS = 30_000;

const INVALID_CREDENTIALS = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
const SESSION_EXPIRED = () =>
  new AppError(401, 'UNAUTHENTICATED', 'Your session has ended. Please sign in again.');

/** @param {{ id: string|number, name: string, email: string }} row */
export function publicUser(row) {
  return { id: String(row.id), name: row.name, email: row.email };
}

/**
 * @typedef {object} SessionTokens
 * @property {string} sessionId
 * @property {string} accessToken
 * @property {string} refreshToken
 * @property {Date} refreshExpiresAt
 */

/**
 * Creates a session with a fresh refresh token (stored hashed) and signs its access token.
 * @param {import('../../db/pool.js').PgConnection} conn
 * @param {import('../../config/env.js').AuthConfig} auth
 * @param {string} userId
 * @returns {Promise<SessionTokens>}
 */
async function createSession(conn, auth, userId) {
  const refreshToken = randomToken();
  const refreshExpiresAt = new Date(Date.now() + auth.refreshTokenTtlSeconds * 1000);
  const sessionId = await repo.insertSession(conn, {
    userId,
    refreshTokenHash: hashToken(refreshToken),
    expiresAt: refreshExpiresAt,
  });
  const accessToken = await signAccessToken(auth, { userId, sessionId });
  return { sessionId, accessToken, refreshToken, refreshExpiresAt };
}

/**
 * Revokes the session behind a refresh token the browser still holds, so signing in always
 * starts a new session instead of continuing an old (possibly planted) one.
 */
async function revokePresentedSession(conn, presentedRefreshToken) {
  if (!presentedRefreshToken) return;
  const session = await repo.lockSessionByTokenHash(conn, hashToken(presentedRefreshToken));
  if (session && !session.revoked_at) await repo.revokeSession(conn, session.id, 'logout');
}

/**
 * @param {{ db: import('../../db/pool.js').PgPool, auth: import('../../config/env.js').AuthConfig }} deps
 * @param {{ name: string, email: string, password: string }} input  Validated and normalized.
 * @param {{ requestId: string, presentedRefreshToken?: string }} context
 */
export async function register({ db, auth }, input, context) {
  if (auth.registrationMode !== 'open') {
    throw new AppError(
      403,
      'REGISTRATION_CLOSED',
      'Sign-up is not available. Ask an administrator for an account.',
    );
  }
  const passwordHash = await hashPassword(input.password, auth.bcryptCost);
  try {
    return await withTransaction(db, async (conn) => {
      const userId = await repo.insertUser(conn, {
        name: input.name,
        email: input.email,
        passwordHash,
      });
      await revokePresentedSession(conn, context.presentedRefreshToken);
      const tokens = await createSession(conn, auth, userId);
      await insertAuditLog(conn, {
        action: 'user.registered',
        resourceType: 'user',
        resourceId: userId,
        actorUserId: userId,
        requestId: context.requestId,
      });
      return { user: { id: userId, name: input.name, email: input.email }, tokens };
    });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw error;
  }
}

/**
 * Verifies credentials with one generic failure for unknown email, wrong password and disabled
 * account, and comparable timing in all three cases.
 * @param {{ db: import('../../db/pool.js').PgPool, auth: import('../../config/env.js').AuthConfig }} deps
 * @param {{ email: string, password: string }} input
 * @param {{ requestId: string, presentedRefreshToken?: string }} context
 */
export async function login({ db, auth }, input, context) {
  const user = await repo.findUserByEmail(db, input.email);
  const passwordOk = await verifyPassword(input.password, user?.password_hash, auth.bcryptCost);

  if (!user || !passwordOk || user.status !== 'active') {
    if (user) {
      await insertAuditLog(db, {
        action: 'auth.login_failed',
        resourceType: 'user',
        resourceId: String(user.id),
        actorUserId: String(user.id),
        requestId: context.requestId,
        metadata: { reason: user.status !== 'active' ? 'disabled' : 'password' },
      });
    }
    throw INVALID_CREDENTIALS();
  }

  const userId = String(user.id);
  const tokens = await withTransaction(db, async (conn) => {
    await revokePresentedSession(conn, context.presentedRefreshToken);
    const created = await createSession(conn, auth, userId);
    await insertAuditLog(conn, {
      action: 'auth.login',
      resourceType: 'session',
      resourceId: created.sessionId,
      actorUserId: userId,
      requestId: context.requestId,
    });
    return created;
  });
  return { user: publicUser(user), tokens };
}

/**
 * Rotates a refresh token. Exactly one of three outcomes:
 * - current token of a live session: new refresh + access tokens (the old one becomes
 *   `previous_token_hash`);
 * - previous token reused within the grace window: 409 REFRESH_CONFLICT, nothing changes (a
 *   parallel tab already rotated; the browser now holds the new cookie);
 * - previous token reused later: replay; the session is revoked and 401 returned.
 * @param {{ db: import('../../db/pool.js').PgPool, auth: import('../../config/env.js').AuthConfig }} deps
 * @param {string | undefined} refreshToken
 * @param {{ requestId: string }} context
 * @returns {Promise<SessionTokens & { userId: string }>}
 */
export async function refresh({ db, auth }, refreshToken, context) {
  if (typeof refreshToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(refreshToken)) {
    throw SESSION_EXPIRED();
  }
  const presentedHash = hashToken(refreshToken);

  const outcome = await withTransaction(db, async (conn) => {
    const session = await repo.lockSessionByTokenHash(conn, presentedHash);
    if (!session || session.revoked_at || session.expires_at <= new Date()) {
      return { kind: 'invalid' };
    }
    if (session.user_status !== 'active') {
      await repo.revokeSession(conn, session.id, 'user_disabled');
      return { kind: 'invalid' };
    }
    const userId = String(session.user_id);
    const sessionId = String(session.id);

    if (Number(session.is_current) !== 1) {
      const rotatedAgo = Date.now() - new Date(session.rotated_at).getTime();
      if (rotatedAgo <= REFRESH_REUSE_GRACE_MS) return { kind: 'conflict' };
      await repo.revokeSession(conn, sessionId, 'replay_detected');
      await insertAuditLog(conn, {
        action: 'auth.refresh_replay_detected',
        resourceType: 'session',
        resourceId: sessionId,
        actorUserId: userId,
        requestId: context.requestId,
      });
      return { kind: 'replay' };
    }

    const nextRefreshToken = randomToken();
    await repo.rotateSessionToken(conn, {
      sessionId,
      oldHash: presentedHash,
      newHash: hashToken(nextRefreshToken),
    });
    return {
      kind: 'rotated',
      tokens: {
        userId,
        sessionId,
        refreshToken: nextRefreshToken,
        refreshExpiresAt: new Date(session.expires_at),
        accessToken: await signAccessToken(auth, { userId, sessionId }),
      },
    };
  });

  if (outcome.kind === 'conflict') {
    throw new AppError(
      409,
      'REFRESH_CONFLICT',
      'The session was just refreshed. Retry the request.',
    );
  }
  if (outcome.kind !== 'rotated') throw SESSION_EXPIRED();
  return outcome.tokens;
}

/** Revokes the current session. */
export async function logout({ db }, { userId, sessionId }, context) {
  await withTransaction(db, async (conn) => {
    await repo.revokeSession(conn, sessionId, 'logout');
    await insertAuditLog(conn, {
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: sessionId,
      actorUserId: userId,
      requestId: context.requestId,
    });
  });
}

/** Revokes every session of the user, on all devices. */
export async function logoutAll({ db }, { userId }, context) {
  return withTransaction(db, async (conn) => {
    const revoked = await repo.revokeAllUserSessions(conn, userId, 'logout');
    await insertAuditLog(conn, {
      action: 'auth.logout_all',
      resourceType: 'user',
      resourceId: userId,
      actorUserId: userId,
      requestId: context.requestId,
      metadata: { sessionsRevoked: revoked },
    });
    return revoked;
  });
}

/**
 * Changes the password after checking the current one, revokes every session (all devices),
 * then starts one new session for this browser.
 * @param {{ db: import('../../db/pool.js').PgPool, auth: import('../../config/env.js').AuthConfig }} deps
 * @param {{ userId: string }} subject
 * @param {{ currentPassword: string, newPassword: string }} input
 * @param {{ requestId: string }} context
 */
export async function changePassword({ db, auth }, { userId }, input, context) {
  const user = await repo.findUserById(db, userId);
  const ok = await verifyPassword(input.currentPassword, user?.password_hash, auth.bcryptCost);
  if (!user || !ok) {
    throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.', {
      issues: [
        { location: 'body', path: 'currentPassword', message: 'Current password is incorrect.' },
      ],
    });
  }
  if (input.currentPassword === input.newPassword) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Some fields are invalid.', {
      issues: [
        {
          location: 'body',
          path: 'newPassword',
          message: 'Choose a password you have not used here.',
        },
      ],
    });
  }

  const passwordHash = await hashPassword(input.newPassword, auth.bcryptCost);
  const tokens = await withTransaction(db, async (conn) => {
    await repo.findUserById(conn, userId, { forUpdate: true });
    await repo.updatePasswordHash(conn, userId, passwordHash);
    const revoked = await repo.revokeAllUserSessions(conn, userId, 'password_change');
    const created = await createSession(conn, auth, userId);
    await insertAuditLog(conn, {
      action: 'auth.password_changed',
      resourceType: 'user',
      resourceId: userId,
      actorUserId: userId,
      requestId: context.requestId,
      metadata: { sessionsRevoked: revoked },
    });
    return created;
  });
  return { user: publicUser(user), tokens };
}
