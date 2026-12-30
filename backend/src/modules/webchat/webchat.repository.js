/**
 * Website chat data access. Public calls resolve the business from a published store slug and
 * the chat from its token hash; staff calls are scoped by the verified membership's business.
 */

const SESSION_COLUMNS = `id, business_id, status, customer_messages, staff_unread, last_message_at,
  last_preview, handoff_at, assigned_user_id, customer_account_id, created_at, updated_at,
  (SELECT a.name FROM customer_accounts a
    WHERE a.business_id = web_chat_sessions.business_id
      AND a.id = web_chat_sessions.customer_account_id) AS account_name`;
const MESSAGE_COLUMNS = `id, author, body, client_message_id, reply_to_id, cards, staff_user_id,
  staff_name, created_at`;

export async function findChatStore(db, slug) {
  const [rows] = await db.execute(
    `SELECT s.business_id, s.slug, s.display_name, s.ai_chat_enabled, s.shipping_policy,
            s.returns_policy, s.free_delivery_min, b.name AS business_name, b.currency,
            ai.disclosure_accepted_at
       FROM storefronts s
       JOIN businesses b ON b.id = s.business_id AND b.status = 'active'
       LEFT JOIN ai_settings ai ON ai.business_id = s.business_id
      WHERE s.slug = ? AND s.status = 'published'`,
    [slug],
  );
  return rows[0] ?? null;
}

/** With an account, the chat is that shopper's from the start and its token is never given out. */
export async function insertSession(db, businessId, tokenHash, accountId = null) {
  const [result] = await db.execute(
    `INSERT INTO web_chat_sessions (business_id, token_hash, customer_account_id, account_linked_at)
     VALUES (?, ?, ?, CASE WHEN ?::bigint IS NULL THEN NULL ELSE clock_timestamp() END)
     RETURNING id`,
    [businessId, tokenHash, accountId, accountId],
  );
  return String(result.insertId);
}

/**
 * A live guest chat by its token; chats past the retention window count as gone. A chat saved to
 * an account is never opened by a token.
 */
export async function findSessionByToken(db, businessId, tokenHash, retentionDays) {
  const [rows] = await db.execute(
    `SELECT ${SESSION_COLUMNS} FROM web_chat_sessions
      WHERE business_id=? AND token_hash=? AND customer_account_id IS NULL
        AND updated_at >= clock_timestamp() - make_interval(days => ?)`,
    [businessId, tokenHash, String(retentionDays)],
  );
  return rows[0] ?? null;
}

/** The account's current chat: the one started or saved last, within the retention window. */
export async function findSessionByAccount(db, businessId, accountId, retentionDays) {
  const [rows] = await db.execute(
    `SELECT ${SESSION_COLUMNS} FROM web_chat_sessions
      WHERE business_id=? AND customer_account_id=?
        AND updated_at >= clock_timestamp() - make_interval(days => ?)
      ORDER BY account_linked_at DESC, id DESC LIMIT 1`,
    [businessId, accountId, String(retentionDays)],
  );
  return rows[0] ?? null;
}

/** Moves a guest chat to an account and retires its token. False if it is no longer a guest's. */
export async function attachSession(db, businessId, sessionId, accountId, tokenHash) {
  const [result] = await db.execute(
    `UPDATE web_chat_sessions
        SET customer_account_id=?, account_linked_at=clock_timestamp(), token_hash=?
      WHERE business_id=? AND id=? AND customer_account_id IS NULL`,
    [accountId, tokenHash, businessId, sessionId],
  );
  return result.affectedRows === 1;
}

export async function deleteAccountSessions(db, businessId, accountId) {
  const [result] = await db.execute(
    'DELETE FROM web_chat_sessions WHERE business_id=? AND customer_account_id=?',
    [businessId, accountId],
  );
  return result.affectedRows;
}

/** Orders among `numbers` that this account placed: the only order data a chat ever shows. */
export async function ownOrders(db, businessId, accountId, numbers) {
  if (numbers.length === 0) return [];
  const [rows] = await db.query(
    `SELECT order_number, status, created_at FROM orders
      WHERE business_id=? AND customer_account_id=? AND lower(order_number) IN (?)`,
    [businessId, accountId, numbers.map((n) => String(n).toLowerCase())],
  );
  return rows;
}

export async function publishedFaq(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT id, title, body FROM store_content
      WHERE business_id=? AND kind='faq' AND status='published' ORDER BY position, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

/** Titles of FAQ entries that are still published. */
export async function faqTitles(db, businessId, ids) {
  if (ids.length === 0) return [];
  const [rows] = await db.query(
    `SELECT id, title FROM store_content
      WHERE business_id=? AND kind='faq' AND status='published' AND id IN (?)`,
    [businessId, ids],
  );
  return rows;
}

export async function findSession(db, businessId, sessionId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT ${SESSION_COLUMNS} FROM web_chat_sessions
      WHERE business_id=? AND id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId, sessionId],
  );
  return rows[0] ?? null;
}

export async function deleteSession(db, businessId, sessionId) {
  const [result] = await db.execute('DELETE FROM web_chat_sessions WHERE business_id=? AND id=?', [
    businessId,
    sessionId,
  ]);
  return result.affectedRows > 0;
}

/** Deletes chats with no activity for `days` days, in bounded batches. Messages cascade. */
export async function purgeInactive(db, days, batch = 500) {
  const [result] = await db.execute(
    `DELETE FROM web_chat_sessions
      WHERE id IN (SELECT id FROM web_chat_sessions
                    WHERE updated_at < clock_timestamp() - make_interval(days => ?)
                    ORDER BY updated_at LIMIT ?)`,
    [String(days), String(batch)],
  );
  return result.affectedRows;
}

export async function insertMessage(db, businessId, sessionId, message) {
  const [result] = await db.execute(
    `INSERT INTO web_chat_messages
       (business_id, session_id, author, body, client_message_id, reply_to_id, cards,
        staff_user_id, staff_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      businessId,
      sessionId,
      message.author,
      message.body,
      message.clientMessageId ?? null,
      message.replyToId ?? null,
      message.cards ? JSON.stringify(message.cards) : null,
      message.staffUserId ?? null,
      message.staffName ?? null,
    ],
  );
  return String(result.insertId);
}

export async function findMessageByClientId(db, businessId, sessionId, clientMessageId) {
  const [rows] = await db.execute(
    `SELECT ${MESSAGE_COLUMNS} FROM web_chat_messages
      WHERE business_id=? AND session_id=? AND client_message_id=?`,
    [businessId, sessionId, clientMessageId],
  );
  return rows[0] ?? null;
}

export async function findReplyTo(db, businessId, sessionId, messageId) {
  const [rows] = await db.execute(
    `SELECT ${MESSAGE_COLUMNS} FROM web_chat_messages
      WHERE business_id=? AND session_id=? AND reply_to_id=?`,
    [businessId, sessionId, messageId],
  );
  return rows[0] ?? null;
}

export async function findMessage(db, businessId, sessionId, messageId) {
  const [rows] = await db.execute(
    `SELECT ${MESSAGE_COLUMNS} FROM web_chat_messages
      WHERE business_id=? AND session_id=? AND id=?`,
    [businessId, sessionId, messageId],
  );
  return rows[0] ?? null;
}

/** Messages after an ID (oldest first), or the latest `limit` when after is absent. */
export async function listMessages(db, businessId, sessionId, { after, limit }) {
  if (after) {
    const [rows] = await db.execute(
      `SELECT ${MESSAGE_COLUMNS} FROM web_chat_messages
        WHERE business_id=? AND session_id=? AND id>?
        ORDER BY id LIMIT ?`,
      [businessId, sessionId, after, String(limit)],
    );
    return rows;
  }
  const [rows] = await db.execute(
    `SELECT ${MESSAGE_COLUMNS} FROM web_chat_messages
      WHERE business_id=? AND session_id=?
      ORDER BY id DESC LIMIT ?`,
    [businessId, sessionId, String(limit)],
  );
  return rows.reverse();
}

export async function countAiRepliesSince(db, businessId, sessionId, since) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) AS count FROM web_chat_messages
      WHERE business_id=? AND session_id=? AND author='ai' AND created_at>=?`,
    [businessId, sessionId, since],
  );
  return Number(row.count);
}

/** Records a customer message on the chat: counters, preview, and closed chats reopen. */
export async function touchForCustomer(db, businessId, sessionId, preview) {
  await db.execute(
    `UPDATE web_chat_sessions
        SET customer_messages = customer_messages + 1,
            staff_unread = LEAST(staff_unread + 1, 9999),
            last_message_at = clock_timestamp(),
            last_preview = ?,
            status = CASE WHEN status = 'closed' THEN 'waiting' ELSE status END,
            handoff_at = CASE WHEN status IN ('closed', 'waiting') AND handoff_at IS NULL
                              THEN clock_timestamp() ELSE handoff_at END
      WHERE business_id=? AND id=?`,
    [preview, businessId, sessionId],
  );
}

export async function touchForReply(db, businessId, sessionId, preview) {
  await db.execute(
    `UPDATE web_chat_sessions SET last_message_at = clock_timestamp(), last_preview = ?
      WHERE business_id=? AND id=?`,
    [preview, businessId, sessionId],
  );
}

export async function setStatus(db, businessId, sessionId, status, { assignedUserId } = {}) {
  await db.execute(
    `UPDATE web_chat_sessions
        SET status = ?,
            handoff_at = CASE WHEN ? = 'waiting' THEN clock_timestamp()
                              WHEN ? = 'ai' THEN NULL ELSE handoff_at END,
            assigned_user_id = CASE WHEN ? = 'human' THEN ? WHEN ? = 'ai' THEN NULL
                                    ELSE assigned_user_id END
      WHERE business_id=? AND id=?`,
    [status, status, status, status, assignedUserId ?? null, status, businessId, sessionId],
  );
}

export async function markStaffRead(db, businessId, sessionId) {
  await db.execute(
    'UPDATE web_chat_sessions SET staff_unread = 0 WHERE business_id=? AND id=? AND staff_unread > 0',
    [businessId, sessionId],
  );
}

const INBOX_FILTERS = {
  open: "status IN ('waiting', 'human')",
  waiting: "status = 'waiting'",
  ai: "status = 'ai'",
  closed: "status = 'closed'",
  all: '1=1',
};

export async function listSessions(db, businessId, filter, limit) {
  const [rows] = await db.execute(
    `SELECT ${SESSION_COLUMNS} FROM web_chat_sessions
      WHERE business_id=? AND last_message_at IS NOT NULL AND ${INBOX_FILTERS[filter]}
      ORDER BY (status = 'waiting') DESC, last_message_at DESC, id DESC LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

export async function countSessions(db, businessId) {
  const [rows] = await db.execute(
    `SELECT status, COUNT(*) AS count, COALESCE(SUM((staff_unread > 0)::int), 0) AS unread
       FROM web_chat_sessions
      WHERE business_id=? AND last_message_at IS NOT NULL GROUP BY status`,
    [businessId],
  );
  return rows;
}

export async function deliveryOptions(db, businessId) {
  const [rows] = await db.execute(
    `SELECT label, fee, eta FROM storefront_delivery_options
      WHERE business_id=? ORDER BY position`,
    [businessId],
  );
  return rows;
}
