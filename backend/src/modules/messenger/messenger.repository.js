/** All Messenger statements are scoped by the business resolved by the route or verified locally. */

export async function listChannels(db, businessId) {
  const [rows] = await db.execute(
    `SELECT id, platform, external_account_id, display_name, status, last_synced_at,
            webhook_subscribed_at, created_at
       FROM channels WHERE business_id=? AND status<>'disconnected' ORDER BY id`,
    [businessId],
  );
  return rows;
}

export async function findChannel(db, businessId, channelId, { forUpdate = false } = {}) {
  const [rows] = await db.execute(
    `SELECT id, business_id, platform, external_account_id, display_name, status,
            token_ciphertext, token_nonce, token_auth_tag, last_synced_at, webhook_subscribed_at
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
         status='connected', last_synced_at=NULL WHERE business_id=? AND id=?`,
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
         status='connected', last_synced_at=NULL WHERE business_id=? AND id=?`,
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
     VALUES (?,'facebook_messenger',?,?,?,?,?)`,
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
    `UPDATE channels SET last_synced_at=UTC_TIMESTAMP(3)
      WHERE business_id=? AND id=? AND status='connected'`,
    [businessId, channelId],
  );
}

export async function upsertContact(conn, businessId, channelId, contact) {
  await conn.execute(
    `INSERT INTO channel_contacts (business_id,channel_id,external_user_id,display_name)
     VALUES (?,?,?,?)
     ON DUPLICATE KEY UPDATE display_name=IF(VALUES(display_name)='Messenger user', display_name, VALUES(display_name))`,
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
     VALUES (?,?,?,?,?)`,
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
     ON DUPLICATE KEY UPDATE message_text=VALUES(message_text),sender_name=VALUES(sender_name),
       sent_at=VALUES(sent_at),
       delivery_status=IF(delivery_status IN ('delivered','read'),delivery_status,VALUES(delivery_status))`,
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
    clauses.push(`(cc.display_name LIKE ? OR EXISTS (
      SELECT 1 FROM messages searched WHERE searched.business_id=c.business_id
        AND searched.conversation_id=c.id AND searched.message_text LIKE ?))`);
    params.push(`%${search}%`, `%${search}%`);
  }
  const [rows] = await db.execute(
    `SELECT c.id,c.status,c.last_message_at,ch.display_name AS page_name,cc.display_name AS contact_name,
       cc.external_user_id,
       (SELECT COUNT(*) FROM messages unread
         WHERE unread.business_id=c.business_id AND unread.conversation_id=c.id
           AND unread.direction='inbound' AND unread.read_at IS NULL) AS unread_count,
       EXISTS (SELECT 1 FROM messages unknown
         WHERE unknown.business_id=c.business_id AND unknown.conversation_id=c.id
           AND unknown.direction='outbound' AND unknown.delivery_status='unknown') AS has_unknown_delivery,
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
    `UPDATE messages SET read_at=UTC_TIMESTAMP(3)
      WHERE business_id=? AND conversation_id=? AND direction='inbound' AND read_at IS NULL`,
    [businessId, conversationId],
  );
}

export async function listMessages(db, businessId, conversationId, limit = 100) {
  const [rows] = await db.execute(
    `SELECT id,external_message_id,direction,message_text,sender_name,author_kind,sent_at,delivery_status,read_at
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
     VALUES (?,?,?,'outbound',?,?,?,UTC_TIMESTAMP(3),'pending')`,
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
