import { containsPattern } from '../../shared/sql.js';
/** All Messenger statements are scoped by the business resolved by the route or verified locally. */

export async function listChannels(db, businessId) {
  const [rows] = await db.execute(
    `SELECT id, platform, external_account_id, display_name, status, last_synced_at,
            webhook_subscribed_at, scan_mode, last_scan_attempt_at, created_at
       FROM channels WHERE business_id=? AND status<>'disconnected' ORDER BY id`,
    [businessId],
  );
  return rows;
}

export async function findChannel(db, businessId, channelId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT id, business_id, platform, external_account_id, display_name, status,
            token_ciphertext, token_nonce, token_auth_tag, last_synced_at, webhook_subscribed_at,
            scan_mode, last_scan_attempt_at
       FROM channels WHERE business_id=? AND id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId, channelId],
  );
  return rows[0] ?? null;
}

export async function upsertVerifiedPage(conn, { businessId, pageId, displayName, encrypted }) {
  const [existingRows] = await conn.execute(
    `SELECT id, business_id, status FROM channels
      WHERE platform='facebook_messenger' AND external_account_id=?
        AND status<>'disconnected' FOR UPDATE`,
    [pageId],
  );
  const existing = existingRows[0];
  if (existing && String(existing.business_id) !== String(businessId)) {
    const error = new Error('This Facebook Page is already connected to another business.');
    error.code = 'PAGE_ALREADY_CONNECTED';
    throw error;
  }
  if (existing) {
    await conn.execute(
      `UPDATE channels SET display_name=?, token_ciphertext=?, token_nonce=?, token_auth_tag=?,
         status='connected', last_synced_at=NULL, scan_mode='auto', last_scan_attempt_at=NULL
       WHERE business_id=? AND id=?`,
      [
        displayName,
        encrypted.ciphertext,
        encrypted.nonce,
        encrypted.authTag,
        businessId,
        existing.id,
      ],
    );
    return String(existing.id);
  }

  const [disconnected] = await conn.execute(
    `SELECT id FROM channels WHERE business_id=? AND platform='facebook_messenger'
       AND external_account_id=? AND status='disconnected' ORDER BY id DESC LIMIT 1 FOR UPDATE`,
    [businessId, pageId],
  );
  if (disconnected[0]) {
    await conn.execute(
      `UPDATE channels SET display_name=?, token_ciphertext=?, token_nonce=?, token_auth_tag=?,
         status='connected', last_synced_at=NULL, scan_mode='auto', last_scan_attempt_at=NULL
       WHERE business_id=? AND id=?`,
      [
        displayName,
        encrypted.ciphertext,
        encrypted.nonce,
        encrypted.authTag,
        businessId,
        disconnected[0].id,
      ],
    );
    return String(disconnected[0].id);
  }

  const [result] = await conn.execute(
    `INSERT INTO channels
       (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
     VALUES (?,'facebook_messenger',?,?,?,?,?) RETURNING id`,
    [businessId, pageId, displayName, encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
  );
  return String(result.insertId);
}

export async function disconnectChannel(conn, businessId, channelId) {
  const [result] = await conn.execute(
    `UPDATE channels SET status='disconnected', token_ciphertext=NULL, token_nonce=NULL,
       token_auth_tag=NULL, webhook_subscribed_at=NULL WHERE business_id=? AND id=? AND status<>'disconnected'`,
    [businessId, channelId],
  );
  return result.affectedRows > 0;
}

export async function touchChannelSync(conn, businessId, channelId) {
  await conn.execute(
    `UPDATE channels SET last_synced_at=clock_timestamp(), last_scan_attempt_at=clock_timestamp()
      WHERE business_id=? AND id=? AND status='connected'`,
    [businessId, channelId],
  );
}

/**
 * Sets auto/manual scan for one connected Page. Switching to auto clears the last attempt so
 * the worker picks the Page up on its next poll instead of waiting out the scan interval.
 */
export async function updateChannelScanMode(conn, businessId, channelId, scanMode) {
  const [result] = await conn.execute(
    `UPDATE channels
        SET scan_mode=?,
            last_scan_attempt_at=CASE WHEN ?='auto' THEN NULL ELSE last_scan_attempt_at END
      WHERE business_id=? AND id=? AND status='connected'`,
    [scanMode, scanMode, businessId, channelId],
  );
  return result.affectedRows > 0;
}

/**
 * Connected auto-scan Pages whose last attempt is at least `dueBefore`, oldest first; with
 * `businessIds`, only Pages of those businesses.
 */
export async function listDueAutoScanChannels(db, dueBefore, limit = 20, businessIds = null) {
  if (businessIds?.length === 0) return [];
  const scope = businessIds ? `AND business_id IN (${businessIds.map(() => '?').join(',')})` : '';
  const [rows] = await db.execute(
    `SELECT id, business_id, last_scan_attempt_at
       FROM channels
      WHERE status='connected' AND scan_mode='auto'
        AND (last_scan_attempt_at IS NULL OR last_scan_attempt_at<=?) ${scope}
      ORDER BY last_scan_attempt_at IS NOT NULL, last_scan_attempt_at, id
      LIMIT ?`,
    [dueBefore, ...(businessIds ?? []), limit],
  );
  return rows;
}

/**
 * Claims one auto-scan by stamping the attempt time, but only while the Page is still due.
 * The conditional update is the cross-process guard: a second worker (or an overlapping poll)
 * sees the fresh timestamp and its claim affects no rows.
 */
export async function claimAutoScanChannel(db, businessId, channelId, dueBefore) {
  const [result] = await db.execute(
    `UPDATE channels SET last_scan_attempt_at=clock_timestamp()
      WHERE business_id=? AND id=? AND status='connected' AND scan_mode='auto'
        AND (last_scan_attempt_at IS NULL OR last_scan_attempt_at<=?)`,
    [businessId, channelId, dueBefore],
  );
  return result.affectedRows > 0;
}

/** Local id of an already-imported Meta message, or null when this sync is the first to see it. */
export async function findMessageIdByExternalId(conn, businessId, conversationId, externalId) {
  const [rows] = await conn.execute(
    `SELECT id FROM messages
      WHERE business_id=? AND conversation_id=? AND external_message_id=?`,
    [businessId, conversationId, externalId],
  );
  return rows[0] ? String(rows[0].id) : null;
}

/** Already-imported Meta messages of one conversation by their Meta id, read in one query. */
export async function findImportedMessages(conn, businessId, conversationId, externalIds) {
  if (externalIds.length === 0) return new Map();
  const [rows] = await conn.execute(
    `SELECT id, external_message_id, message_text, sender_name, sent_at, delivery_status
       FROM messages
      WHERE business_id=? AND conversation_id=?
        AND external_message_id IN (${externalIds.map(() => '?').join(',')})`,
    [businessId, conversationId, ...externalIds],
  );
  return new Map(rows.map((row) => [row.external_message_id, row]));
}

export async function upsertContact(conn, businessId, channelId, contact) {
  await conn.execute(
    `INSERT INTO channel_contacts (business_id,channel_id,external_user_id,display_name)
     VALUES (?,?,?,?)
     ON CONFLICT (business_id, channel_id, external_user_id) DO UPDATE SET
       display_name=CASE WHEN EXCLUDED.display_name='Messenger user'
         THEN channel_contacts.display_name ELSE EXCLUDED.display_name END`,
    [businessId, channelId, contact.id, contact.name],
  );
  const [rows] = await conn.execute(
    `SELECT id FROM channel_contacts
      WHERE business_id=? AND channel_id=? AND external_user_id=? FOR UPDATE`,
    [businessId, channelId, contact.id],
  );
  return String(rows[0].id);
}

export async function upsertConversation(conn, businessId, channelId, contactId, conversation) {
  const [rows] = await conn.execute(
    `SELECT id FROM conversations
      WHERE business_id=? AND channel_id=? AND external_conversation_id=? FOR UPDATE`,
    [businessId, channelId, conversation.id],
  );
  if (rows[0]) {
    await conn.execute(
      `UPDATE conversations SET contact_id=?,
         last_message_at=CASE
           WHEN last_message_at IS NULL OR ? > last_message_at THEN ? ELSE last_message_at END
        WHERE business_id=? AND id=?`,
      [contactId, conversation.updatedAt, conversation.updatedAt, businessId, rows[0].id],
    );
    return String(rows[0].id);
  }

  const placeholderId = `webhook:${contactId}`;
  const [placeholderRows] = await conn.execute(
    `SELECT id FROM conversations
      WHERE business_id=? AND channel_id=? AND contact_id=? AND external_conversation_id=?
      FOR UPDATE`,
    [businessId, channelId, contactId, placeholderId],
  );
  if (placeholderRows[0]) {
    await conn.execute(
      `UPDATE conversations SET external_conversation_id=?,
         last_message_at=CASE
           WHEN last_message_at IS NULL OR ? > last_message_at THEN ? ELSE last_message_at END
        WHERE business_id=? AND id=?`,
      [
        conversation.id,
        conversation.updatedAt,
        conversation.updatedAt,
        businessId,
        placeholderRows[0].id,
      ],
    );
    return String(placeholderRows[0].id);
  }

  const [result] = await conn.execute(
    `INSERT INTO conversations
       (business_id,channel_id,contact_id,external_conversation_id,last_message_at)
     VALUES (?,?,?,?,?) RETURNING id`,
    [businessId, channelId, contactId, conversation.id, conversation.updatedAt],
  );
  return String(result.insertId);
}

export async function upsertMessage(conn, businessId, conversationId, message) {
  await conn.execute(
    `INSERT INTO messages
       (business_id,conversation_id,external_message_id,direction,message_text,sender_name,
        sent_at,delivery_status)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT (business_id, conversation_id, external_message_id) DO UPDATE SET
       message_text=EXCLUDED.message_text,sender_name=EXCLUDED.sender_name,
       sent_at=EXCLUDED.sent_at,
       delivery_status=CASE WHEN messages.delivery_status IN ('delivered','read')
         THEN messages.delivery_status ELSE EXCLUDED.delivery_status END`,
    [
      businessId,
      conversationId,
      message.id,
      message.direction,
      message.text,
      message.senderName,
      message.sentAt,
      message.direction === 'inbound' ? 'received' : 'accepted',
    ],
  );
}

export async function listConversations(db, businessId, { status, search, limit = 100 }) {
  const clauses = ['c.business_id=?', "ch.status='connected'"];
  const params = [businessId];
  if (status && ['open', 'pending', 'resolved'].includes(status)) {
    clauses.push('c.status=?');
    params.push(status);
  }
  if (status === 'unread') {
    clauses.push(`EXISTS (SELECT 1 FROM messages unread
      WHERE unread.business_id=c.business_id AND unread.conversation_id=c.id
        AND unread.direction='inbound' AND unread.read_at IS NULL)`);
  }
  if (search) {
    clauses.push(`(cc.display_name ILIKE ? OR EXISTS (
      SELECT 1 FROM messages searched WHERE searched.business_id=c.business_id
        AND searched.conversation_id=c.id AND searched.message_text ILIKE ?))`);
    params.push(containsPattern(search), containsPattern(search));
  }
  const [rows] = await db.execute(
    `SELECT c.id,c.status,c.last_message_at,ch.display_name AS page_name,cc.display_name AS contact_name,
       cc.external_user_id,
       (SELECT COUNT(*) FROM messages unread
         WHERE unread.business_id=c.business_id AND unread.conversation_id=c.id
           AND unread.direction='inbound' AND unread.read_at IS NULL) AS unread_count,
       EXISTS (SELECT 1 FROM messages unknown
         WHERE unknown.business_id=c.business_id AND unknown.conversation_id=c.id
           AND unknown.direction='outbound' AND unknown.unknown_reviewed_at IS NULL
           AND (unknown.delivery_status='unknown'
             OR (unknown.delivery_status='pending'
               AND unknown.sent_at < clock_timestamp() - INTERVAL '5 minutes')))
         AS has_unknown_delivery,
       (SELECT unknown.message_text FROM messages unknown
         WHERE unknown.business_id=c.business_id AND unknown.conversation_id=c.id
           AND unknown.direction='outbound' AND unknown.unknown_reviewed_at IS NULL
           AND (unknown.delivery_status='unknown'
             OR (unknown.delivery_status='pending'
               AND unknown.sent_at < clock_timestamp() - INTERVAL '5 minutes'))
         ORDER BY unknown.sent_at, unknown.id LIMIT 1) AS unknown_delivery_text,
       (SELECT unknown.sent_at FROM messages unknown
         WHERE unknown.business_id=c.business_id AND unknown.conversation_id=c.id
           AND unknown.direction='outbound' AND unknown.unknown_reviewed_at IS NULL
           AND (unknown.delivery_status='unknown'
             OR (unknown.delivery_status='pending'
               AND unknown.sent_at < clock_timestamp() - INTERVAL '5 minutes'))
         ORDER BY unknown.sent_at, unknown.id LIMIT 1) AS unknown_delivery_at,
       (SELECT m.message_text FROM messages m
         WHERE m.business_id=c.business_id AND m.conversation_id=c.id
         ORDER BY m.sent_at DESC,m.id DESC LIMIT 1) AS latest_text,
       (SELECT m.direction FROM messages m
         WHERE m.business_id=c.business_id AND m.conversation_id=c.id
         ORDER BY m.sent_at DESC,m.id DESC LIMIT 1) AS latest_direction,
       (SELECT CONCAT(r.outcome, ':', COALESCE(r.reason, '')) FROM ai_autopilot_runs r
         WHERE r.business_id=c.business_id AND r.conversation_id=c.id
         ORDER BY r.id DESC LIMIT 1) AS autopilot_last
      FROM conversations c
      JOIN channels ch ON ch.business_id=c.business_id AND ch.id=c.channel_id
      JOIN channel_contacts cc ON cc.business_id=c.business_id AND cc.channel_id=c.channel_id AND cc.id=c.contact_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY c.last_message_at DESC,c.id DESC LIMIT ?`,
    [...params, limit],
  );
  return rows;
}

export async function findConversation(db, businessId, conversationId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT c.id,c.business_id,c.channel_id,c.contact_id,c.external_conversation_id,c.status,
       cc.external_user_id,cc.display_name AS contact_name,ch.external_account_id AS page_id,
       ch.status AS channel_status,ch.token_ciphertext,ch.token_nonce,ch.token_auth_tag
      FROM conversations c
      JOIN channel_contacts cc ON cc.business_id=c.business_id AND cc.channel_id=c.channel_id AND cc.id=c.contact_id
      JOIN channels ch ON ch.business_id=c.business_id AND ch.id=c.channel_id
      WHERE c.business_id=? AND c.id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [businessId, conversationId],
  );
  return rows[0] ?? null;
}

export async function findOutgoingByRequestId(conn, businessId, conversationId, requestId) {
  const [rows] = await conn.execute(
    `SELECT id,external_message_id,direction,message_text,sender_name,author_kind,sent_at,delivery_status
       FROM messages
      WHERE business_id=? AND conversation_id=? AND client_request_id=?`,
    [businessId, conversationId, requestId],
  );
  return rows[0] ?? null;
}

export async function markInboundRead(conn, businessId, conversationId) {
  await conn.execute(
    `UPDATE messages SET read_at=clock_timestamp()
      WHERE business_id=? AND conversation_id=? AND direction='inbound' AND read_at IS NULL`,
    [businessId, conversationId],
  );
}

export async function listMessages(db, businessId, conversationId, limit = 100) {
  const [rows] = await db.execute(
    `SELECT id,external_message_id,direction,message_text,sender_name,author_kind,sent_at,delivery_status,read_at,unknown_reviewed_at
      FROM messages WHERE business_id=? AND conversation_id=?
      ORDER BY sent_at DESC,id DESC LIMIT ?`,
    [businessId, conversationId, limit],
  );
  return rows.reverse();
}

export async function latestInboundAt(db, businessId, conversationId) {
  const [rows] = await db.execute(
    `SELECT MAX(sent_at) AS latest FROM messages
      WHERE business_id=? AND conversation_id=? AND direction='inbound'`,
    [businessId, conversationId],
  );
  return rows[0]?.latest ?? null;
}

export async function insertPendingMessage(
  conn,
  businessId,
  conversationId,
  text,
  senderName,
  requestId,
  authorKind = 'person',
) {
  const [result] = await conn.execute(
    `INSERT INTO messages
       (business_id,conversation_id,client_request_id,direction,message_text,sender_name,author_kind,
        sent_at,delivery_status)
     VALUES (?,?,?,'outbound',?,?,?,clock_timestamp(),'pending') RETURNING id`,
    [businessId, conversationId, requestId, text, senderName, authorKind],
  );
  return String(result.insertId);
}

export async function finishOutgoingMessage(db, businessId, messageId, { status, externalId }) {
  await db.execute(
    `UPDATE messages SET delivery_status=?,external_message_id=?
      WHERE business_id=? AND id=?`,
    [status, externalId ?? null, businessId, messageId],
  );
}

export async function updateConversationStatus(db, businessId, conversationId, status) {
  const [result] = await db.execute(
    `UPDATE conversations SET status=? WHERE business_id=? AND id=?`,
    [status, businessId, conversationId],
  );
  return result.affectedRows > 0;
}

/**
 * Marks every unreviewed unknown (or stale pending) outbound reply in one conversation as
 * checked in Meta. Persisted, so the warning stays gone across reloads and devices.
 * Idempotent: a second call affects no rows.
 */
/** Whether a conversation still has an unreviewed unknown (or stale pending) outbound reply. */
export async function hasUnknownDelivery(conn, businessId, conversationId) {
  const [rows] = await conn.execute(
    `SELECT EXISTS (SELECT 1 FROM messages
       WHERE business_id=? AND conversation_id=? AND direction='outbound'
         AND unknown_reviewed_at IS NULL
         AND (delivery_status='unknown'
           OR (delivery_status='pending'
             AND sent_at < clock_timestamp() - INTERVAL '5 minutes'))) AS has_unknown`,
    [businessId, conversationId],
  );
  // EXISTS is a pg boolean; Number(true)===1 and Number(false)===0, so this also held for MySQL's '0'/'1'.
  return Number(rows[0]?.has_unknown) === 1;
}

export async function acknowledgeUnknownDelivery(conn, businessId, conversationId, userId) {
  const [result] = await conn.execute(
    `UPDATE messages
        SET unknown_reviewed_at=clock_timestamp(), unknown_reviewed_by=?
      WHERE business_id=? AND conversation_id=? AND direction='outbound'
        AND unknown_reviewed_at IS NULL
        AND (delivery_status='unknown'
          OR (delivery_status='pending'
            AND sent_at < clock_timestamp() - INTERVAL '5 minutes'))`,
    [userId, businessId, conversationId],
  );
  return result.affectedRows;
}

/** How far apart a local unconfirmed reply and Meta's copy may be and still be the same send. */
export const RECONCILE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Reconciles a Page message Meta reports (sync import or webhook echo) with the local reply
 * whose delivery was never confirmed: same conversation, same text, sent within the window,
 * oldest first, one-to-one. The local row gains Meta's id and 'accepted' instead of a
 * duplicate row being inserted and the unknown row warning forever. Returns the local id, or
 * null when nothing matches (different text or time never merges).
 */
export async function reconcileOutboundMessage(
  conn,
  businessId,
  conversationId,
  { externalId, text, sentAt },
) {
  const sent = new Date(sentAt);
  const [rows] = await conn.execute(
    `SELECT id FROM messages
      WHERE business_id=? AND conversation_id=? AND direction='outbound'
        AND external_message_id IS NULL
        AND delivery_status IN ('unknown', 'pending')
        AND message_text=? AND sent_at BETWEEN ? AND ?
      ORDER BY sent_at, id LIMIT 1 FOR UPDATE`,
    [
      businessId,
      conversationId,
      text,
      new Date(sent.valueOf() - RECONCILE_WINDOW_MS),
      new Date(sent.valueOf() + RECONCILE_WINDOW_MS),
    ],
  );
  if (!rows[0]) return null;
  await conn.execute(
    `UPDATE messages
        SET external_message_id=?, delivery_status='accepted', sent_at=?
      WHERE business_id=? AND conversation_id=? AND id=?`,
    [externalId, sent, businessId, conversationId, rows[0].id],
  );
  return String(rows[0].id);
}
