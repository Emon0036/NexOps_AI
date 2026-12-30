/**
 * Meta OAuth flow records. Lookups by state hash are global (the state is the only thing Meta
 * echoes back); every later lookup is scoped by business and checked against user and session.
 * `live` is computed by Postgres (a boolean; readers use Number(flow.live), which maps
 * true->1 / false->0 as it did MySQL's 1/0) so expiry never depends on the app server's clock.
 */

const FLOW_COLUMNS = `id, business_id, user_id, session_id, status, pages_ciphertext, pages_nonce,
  pages_auth_tag, expires_at, (expires_at > clock_timestamp()) AS live`;

/** Ends flows past their expiry (scrubbing any stored Pages) and deletes day-old records. */
export async function expireStaleFlows(db) {
  await db.execute(
    `UPDATE meta_oauth_flows
        SET status='expired', pages_ciphertext=NULL, pages_nonce=NULL, pages_auth_tag=NULL
      WHERE id IN (SELECT id FROM meta_oauth_flows
        WHERE status IN ('pending','exchanging','authorized')
          AND expires_at <= clock_timestamp() LIMIT 500)`,
  );
  await db.execute(
    `DELETE FROM meta_oauth_flows
      WHERE id IN (SELECT id FROM meta_oauth_flows
        WHERE expires_at <= clock_timestamp() - INTERVAL '1 day' LIMIT 500)`,
  );
}

export async function insertFlow(db, { businessId, userId, sessionId, stateHash, ttlSeconds }) {
  const [result] = await db.execute(
    `INSERT INTO meta_oauth_flows (business_id, user_id, session_id, state_hash, expires_at)
     VALUES (?, ?, ?, ?, clock_timestamp() + make_interval(secs => ?)) RETURNING id`,
    [businessId, userId, sessionId, stateHash, ttlSeconds],
  );
  const [rows] = await db.execute(`SELECT expires_at FROM meta_oauth_flows WHERE id=?`, [
    result.insertId,
  ]);
  return { id: String(result.insertId), expiresAt: rows[0].expires_at };
}

export async function findFlowByStateForUpdate(conn, stateHash) {
  const [rows] = await conn.execute(
    `SELECT ${FLOW_COLUMNS} FROM meta_oauth_flows WHERE state_hash=? FOR UPDATE`,
    [stateHash],
  );
  return rows[0] ?? null;
}

export async function findFlowForUpdate(conn, businessId, flowId) {
  const [rows] = await conn.execute(
    `SELECT ${FLOW_COLUMNS} FROM meta_oauth_flows WHERE business_id=? AND id=? FOR UPDATE`,
    [businessId, flowId],
  );
  return rows[0] ?? null;
}

/** Moves a flow from one status to another; returns false if it was no longer in `from`. */
export async function transitionFlow(db, flowId, from, to) {
  const [result] = await db.execute(
    `UPDATE meta_oauth_flows SET status=?
      WHERE id=? AND status=? AND pages_ciphertext IS NULL`,
    [to, flowId, from],
  );
  return result.affectedRows === 1;
}

/** Ends a flow and scrubs any stored Pages. */
export async function finishFlow(db, flowId, status) {
  await db.execute(
    `UPDATE meta_oauth_flows
        SET status=?, pages_ciphertext=NULL, pages_nonce=NULL, pages_auth_tag=NULL
      WHERE id=? AND status IN ('pending','exchanging','authorized')`,
    [status, flowId],
  );
}

export async function authorizeFlow(db, flowId, encrypted, ttlSeconds) {
  const [result] = await db.execute(
    `UPDATE meta_oauth_flows
        SET status='authorized', pages_ciphertext=?, pages_nonce=?, pages_auth_tag=?,
            expires_at=clock_timestamp() + make_interval(secs => ?)
      WHERE id=? AND status='exchanging'`,
    [encrypted.ciphertext, encrypted.nonce, encrypted.authTag, ttlSeconds, flowId],
  );
  if (result.affectedRows !== 1) return null;
  const [rows] = await db.execute(`SELECT expires_at FROM meta_oauth_flows WHERE id=?`, [flowId]);
  return rows[0].expires_at;
}

/** The caller's active role in an active business, or null. */
export async function activeRole(db, businessId, userId) {
  const [rows] = await db.execute(
    `SELECT m.role FROM business_members m JOIN businesses b ON b.id=m.business_id
      WHERE m.business_id=? AND m.user_id=? AND m.status='active' AND b.status='active'`,
    [businessId, userId],
  );
  return rows[0]?.role ?? null;
}

/** For each Page ID: which business (if any) has it connected or invalid. */
export async function activePageOwners(db, pageIds) {
  if (pageIds.length === 0) return new Map();
  const [rows] = await db.execute(
    `SELECT external_account_id, business_id FROM channels
      WHERE platform='facebook_messenger' AND status<>'disconnected'
        AND external_account_id IN (${pageIds.map(() => '?').join(',')})`,
    pageIds,
  );
  return new Map(rows.map((row) => [row.external_account_id, String(row.business_id)]));
}

export async function setWebhookSubscribed(db, businessId, channelId, subscribed) {
  await db.execute(
    `UPDATE channels SET webhook_subscribed_at=${subscribed ? 'clock_timestamp()' : 'NULL'}
      WHERE business_id=? AND id=? AND status='connected'`,
    [businessId, channelId],
  );
}
