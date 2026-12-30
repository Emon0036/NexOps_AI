/**
 * SQL for users and sessions. Every statement uses placeholders; nothing is interpolated.
 * `db` is a pool or a transaction connection.
 */

/** @typedef {import('../../db/pool.js').PgPool | import('../../db/pool.js').PgConnection} Db */

const PUBLIC_USER_COLUMNS = 'id, name, email, status, created_at';

/** @param {Db} db @param {string} email  Already normalized. */
export async function findUserByEmail(db, email) {
  const [rows] = await db.execute(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE email = ?`,
    [email],
  );
  return rows[0] ?? null;
}

/** @param {Db} db @param {string} userId */
export async function findUserById(db, userId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE id = ?${forUpdate ? ' FOR UPDATE' : ''}`,
    [userId],
  );
  return rows[0] ?? null;
}

/** @param {Db} db */
export async function insertUser(db, { name, email, passwordHash }) {
  const [result] = await db.execute(
    'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?) RETURNING id',
    [name, email, passwordHash],
  );
  return String(result.insertId);
}

/** @param {Db} db */
export async function updatePasswordHash(db, userId, passwordHash) {
  await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, userId]);
}

/** @param {Db} db */
export async function insertSession(db, { userId, refreshTokenHash, expiresAt }) {
  const [result] = await db.execute(
    'INSERT INTO sessions (user_id, refresh_token_hash, expires_at) VALUES (?, ?, ?) RETURNING id',
    [userId, refreshTokenHash, expiresAt],
  );
  return String(result.insertId);
}

/**
 * Loads the session and user for an access token and checks they are still valid. Called on
 * every authenticated request, so a revoked session or disabled user is refused immediately.
 * @param {Db} db
 */
export async function findActiveSessionUser(db, { sessionId, userId }) {
  const [rows] = await db.execute(
    `SELECT u.id, u.name, u.email, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > clock_timestamp()
        AND u.status = 'active'`,
    [sessionId, userId],
  );
  return rows[0] ?? null;
}

/**
 * Finds the session whose current OR previous refresh token has this hash, locking the row so
 * concurrent refreshes of the same session are processed one at a time.
 * @param {Db} db  Must be a transaction connection.
 * @param {Buffer} tokenHash
 */
export async function lockSessionByTokenHash(db, tokenHash) {
  const [rows] = await db.execute(
    `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, s.rotated_at,
            (s.refresh_token_hash = ?) AS is_current,
            u.status AS user_status
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.refresh_token_hash = ? OR s.previous_token_hash = ?
      FOR UPDATE`,
    [tokenHash, tokenHash, tokenHash],
  );
  return rows[0] ?? null;
}

/** @param {Db} db */
export async function rotateSessionToken(db, { sessionId, oldHash, newHash }) {
  await db.execute(
    `UPDATE sessions
        SET previous_token_hash = ?, refresh_token_hash = ?, rotated_at = clock_timestamp()
      WHERE id = ?`,
    [oldHash, newHash, sessionId],
  );
}

/** @param {Db} db */
export async function revokeSession(db, sessionId, reason) {
  const [result] = await db.execute(
    `UPDATE sessions SET revoked_at = clock_timestamp(), revoked_reason = ?
      WHERE id = ? AND revoked_at IS NULL`,
    [reason, sessionId],
  );
  return result.affectedRows;
}

/** @param {Db} db */
export async function revokeAllUserSessions(db, userId, reason) {
  const [result] = await db.execute(
    `UPDATE sessions SET revoked_at = clock_timestamp(), revoked_reason = ?
      WHERE user_id = ? AND revoked_at IS NULL`,
    [reason, userId],
  );
  return result.affectedRows;
}
