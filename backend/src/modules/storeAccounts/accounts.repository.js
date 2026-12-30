/**
 * Customer account queries (Commerce 2.2 E01C). Every statement is scoped by the store business
 * id that came from the published store slug, never from the request body.
 */

const ACCOUNT_COLUMNS =
  'a.id, a.business_id, a.email, a.email_verified_at, a.name, a.phone, a.status, a.created_at, a.notify_order_updates, a.notify_request_updates';

export async function insertAccount(conn, { businessId, email, passwordHash, name }) {
  const [result] = await conn.execute(
    `INSERT INTO customer_accounts (business_id, email, password_hash, name)
     VALUES (?, ?, ?, ?) RETURNING id`,
    [businessId, email, passwordHash, name],
  );
  return String(result.insertId);
}

/** For sign-in: includes the password hash. */
export async function findAccountByEmail(db, businessId, email) {
  const [rows] = await db.execute(
    `SELECT ${ACCOUNT_COLUMNS}, a.password_hash
       FROM customer_accounts a WHERE a.business_id = ? AND a.email = ?`,
    [businessId, email],
  );
  return rows[0] ?? null;
}

export async function lockAccount(conn, businessId, accountId) {
  const [rows] = await conn.execute(
    `SELECT ${ACCOUNT_COLUMNS}, a.password_hash
       FROM customer_accounts a WHERE a.business_id = ? AND a.id = ? FOR UPDATE`,
    [businessId, accountId],
  );
  return rows[0] ?? null;
}

export async function findAccount(db, businessId, accountId) {
  const [rows] = await db.execute(
    `SELECT ${ACCOUNT_COLUMNS} FROM customer_accounts a WHERE a.business_id = ? AND a.id = ?`,
    [businessId, accountId],
  );
  return rows[0] ?? null;
}

export async function updateAccount(conn, businessId, accountId, fields) {
  const sets = [];
  const values = [];
  for (const [column, value] of Object.entries(fields)) {
    sets.push(`${column} = ?`);
    values.push(value);
  }
  if (sets.length === 0) return;
  await conn.execute(
    `UPDATE customer_accounts SET ${sets.join(', ')} WHERE business_id = ? AND id = ?`,
    [...values, businessId, accountId],
  );
}

export async function setPassword(conn, businessId, accountId, passwordHash) {
  await conn.execute(
    `UPDATE customer_accounts SET password_hash = ?, password_changed_at = clock_timestamp()
      WHERE business_id = ? AND id = ?`,
    [passwordHash, businessId, accountId],
  );
}

export async function markLoggedIn(conn, businessId, accountId) {
  await conn.execute(
    'UPDATE customer_accounts SET last_login_at = clock_timestamp() WHERE business_id = ? AND id = ?',
    [businessId, accountId],
  );
}

/**
 * Deletes an account and everything only it uses. What the store keeps (orders, requests,
 * promotion uses, reviews) loses its link to the account; reviews also lose the name. Sessions,
 * email links, cart, wishlist and saved chats are removed by their foreign keys.
 */
export async function closeAccount(conn, businessId, accountId) {
  const key = [businessId, accountId];
  const account = await lockAccount(conn, businessId, accountId);
  if (!account) return { orders: 0 };
  await conn.execute(
    `UPDATE product_reviews r SET author_name = 'Former customer' FROM orders o
      WHERE o.business_id = r.business_id AND o.id = r.order_id
        AND o.business_id = ? AND o.customer_account_id = ?`,
    key,
  );
  for (const table of ['order_requests', 'promotion_redemptions'])
    await conn.execute(
      `UPDATE ${table} SET customer_account_id = NULL
        WHERE business_id = ? AND customer_account_id = ?`,
      key,
    );
  const [orders] = await conn.execute(
    `UPDATE orders SET customer_account_id = NULL, updated_at = updated_at
      WHERE business_id = ? AND customer_account_id = ?`,
    key,
  );
  // Only a confirmed address is proven to be this person's.
  if (account.email_verified_at)
    await conn.execute(
      'DELETE FROM newsletter_subscribers WHERE business_id = ? AND lower(email) = lower(?)',
      [businessId, account.email],
    );
  await conn.execute(
    'DELETE FROM customer_addresses WHERE business_id = ? AND account_id = ?',
    key,
  );
  await conn.execute('DELETE FROM customer_accounts WHERE business_id = ? AND id = ?', key);
  return { orders: orders.affectedRows };
}

// --- Sessions ------------------------------------------------------------------------------

export async function insertSession(conn, { businessId, accountId, tokenHash, expiresAt }) {
  const [result] = await conn.execute(
    `INSERT INTO customer_sessions (business_id, account_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?) RETURNING id`,
    [businessId, accountId, tokenHash, expiresAt],
  );
  return String(result.insertId);
}

/**
 * The live session behind a cookie, with its account, for this store only. Expired, idle,
 * revoked and disabled-account sessions are not returned.
 */
export async function findLiveSession(db, businessId, tokenHash, idleSeconds) {
  const [rows] = await db.execute(
    `SELECT s.id AS session_id, s.last_seen_at, ${ACCOUNT_COLUMNS}
       FROM customer_sessions s
       JOIN customer_accounts a ON a.business_id = s.business_id AND a.id = s.account_id
      WHERE s.business_id = ? AND s.token_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > clock_timestamp()
        AND s.last_seen_at > clock_timestamp() - make_interval(secs => ?)
        AND a.status = 'active'`,
    [businessId, tokenHash, String(idleSeconds)],
  );
  return rows[0] ?? null;
}

export async function touchSession(db, sessionId) {
  await db.execute(
    'UPDATE customer_sessions SET last_seen_at = clock_timestamp() WHERE id = ? AND revoked_at IS NULL',
    [sessionId],
  );
}

/** Revokes the session behind a presented cookie, whichever account it belongs to in this store. */
export async function revokeSessionByToken(conn, businessId, tokenHash, reason) {
  await conn.execute(
    `UPDATE customer_sessions SET revoked_at = clock_timestamp(), revoked_reason = ?
      WHERE business_id = ? AND token_hash = ? AND revoked_at IS NULL`,
    [reason, businessId, tokenHash],
  );
}

export async function revokeSession(conn, businessId, sessionId, reason) {
  await conn.execute(
    `UPDATE customer_sessions SET revoked_at = clock_timestamp(), revoked_reason = ?
      WHERE business_id = ? AND id = ? AND revoked_at IS NULL`,
    [reason, businessId, sessionId],
  );
}

export async function revokeAccountSessions(conn, businessId, accountId, reason) {
  const [result] = await conn.execute(
    `UPDATE customer_sessions SET revoked_at = clock_timestamp(), revoked_reason = ?
      WHERE business_id = ? AND account_id = ? AND revoked_at IS NULL`,
    [reason, businessId, accountId],
  );
  return result.affectedRows;
}

// --- Single-use email tokens ----------------------------------------------------------------

export async function insertToken(
  conn,
  { businessId, accountId, purpose, tokenHash, newEmail, expiresAt },
) {
  await conn.execute(
    `INSERT INTO customer_tokens (business_id, account_id, purpose, token_hash, new_email, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [businessId, accountId, purpose, tokenHash, newEmail ?? null, expiresAt],
  );
}

/** Marks every unused token of these purposes as used, so only the newest link works. */
export async function retireTokens(conn, businessId, accountId, purposes) {
  await conn.query(
    `UPDATE customer_tokens SET used_at = clock_timestamp()
      WHERE business_id = ? AND account_id = ? AND purpose IN (?) AND used_at IS NULL`,
    [businessId, accountId, purposes],
  );
}

/**
 * Locks an unused, unexpired token of the given purposes. Concurrent uses of the same link
 * queue on this lock; only the first one finds it unused.
 */
export async function lockUsableToken(conn, businessId, tokenHash, purposes) {
  const [rows] = await conn.query(
    `SELECT id, account_id, purpose, new_email FROM customer_tokens
      WHERE business_id = ? AND token_hash = ? AND purpose IN (?)
        AND used_at IS NULL AND expires_at > clock_timestamp()
      FOR UPDATE`,
    [businessId, tokenHash, purposes],
  );
  return rows[0] ?? null;
}

export async function useToken(conn, tokenId) {
  const [result] = await conn.execute(
    'UPDATE customer_tokens SET used_at = clock_timestamp() WHERE id = ? AND used_at IS NULL',
    [tokenId],
  );
  return result.affectedRows === 1;
}

export async function emailTaken(db, businessId, email, exceptAccountId) {
  const [rows] = await db.execute(
    'SELECT 1 FROM customer_accounts WHERE business_id = ? AND email = ? AND id <> ? LIMIT 1',
    [businessId, email, exceptAccountId ?? '0'],
  );
  return rows.length > 0;
}

// --- Addresses ------------------------------------------------------------------------------

const ADDRESS_COLUMNS =
  'id, label, recipient_name, phone, line, area, city, is_default, created_at, updated_at';

export async function listAddresses(db, businessId, accountId) {
  const [rows] = await db.execute(
    `SELECT ${ADDRESS_COLUMNS} FROM customer_addresses
      WHERE business_id = ? AND account_id = ?
      ORDER BY is_default DESC, id DESC`,
    [businessId, accountId],
  );
  return rows;
}

export async function findAddress(db, businessId, accountId, addressId) {
  const [rows] = await db.execute(
    `SELECT ${ADDRESS_COLUMNS} FROM customer_addresses
      WHERE business_id = ? AND account_id = ? AND id = ?`,
    [businessId, accountId, addressId],
  );
  return rows[0] ?? null;
}

export async function countAddresses(conn, businessId, accountId) {
  const [[row]] = await conn.execute(
    'SELECT COUNT(*) AS n FROM customer_addresses WHERE business_id = ? AND account_id = ?',
    [businessId, accountId],
  );
  return Number(row.n);
}

export async function insertAddress(conn, businessId, accountId, a) {
  const [result] = await conn.execute(
    `INSERT INTO customer_addresses
       (business_id, account_id, label, recipient_name, phone, line, area, city, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, FALSE) RETURNING id`,
    [businessId, accountId, a.label, a.recipientName, a.phone, a.line, a.area, a.city],
  );
  return String(result.insertId);
}

const ADDRESS_FIELD_COLUMNS = {
  label: 'label',
  recipientName: 'recipient_name',
  phone: 'phone',
  line: 'line',
  area: 'area',
  city: 'city',
};

export async function updateAddress(conn, businessId, accountId, addressId, patch) {
  const sets = [];
  const values = [];
  for (const [field, column] of Object.entries(ADDRESS_FIELD_COLUMNS)) {
    if (patch[field] === undefined) continue;
    sets.push(`${column} = ?`);
    values.push(patch[field]);
  }
  if (sets.length === 0) return;
  await conn.execute(
    `UPDATE customer_addresses SET ${sets.join(', ')}
      WHERE business_id = ? AND account_id = ? AND id = ?`,
    [...values, businessId, accountId, addressId],
  );
}

/** Makes one address the default: the old default is cleared first (unique default column). */
export async function setDefaultAddress(conn, businessId, accountId, addressId) {
  await conn.execute(
    `UPDATE customer_addresses SET is_default = FALSE
      WHERE business_id = ? AND account_id = ? AND is_default = TRUE AND id <> ?`,
    [businessId, accountId, addressId],
  );
  await conn.execute(
    `UPDATE customer_addresses SET is_default = TRUE
      WHERE business_id = ? AND account_id = ? AND id = ?`,
    [businessId, accountId, addressId],
  );
}

export async function deleteAddress(conn, businessId, accountId, addressId) {
  const [result] = await conn.execute(
    'DELETE FROM customer_addresses WHERE business_id = ? AND account_id = ? AND id = ?',
    [businessId, accountId, addressId],
  );
  return result.affectedRows === 1;
}

/** The newest remaining address, to become the default after the default is deleted. */
export async function newestAddressId(conn, businessId, accountId) {
  const [rows] = await conn.execute(
    `SELECT id FROM customer_addresses WHERE business_id = ? AND account_id = ?
      ORDER BY id DESC LIMIT 1`,
    [businessId, accountId],
  );
  return rows[0] ? String(rows[0].id) : null;
}
