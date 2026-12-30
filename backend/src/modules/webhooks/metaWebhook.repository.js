import { withTransaction } from '../../db/pool.js';
import {
  findMessageIdByExternalId,
  reconcileOutboundMessage,
} from '../messenger/messenger.repository.js';

/** A contact's name is requested from Meta at most once per this many days. */
export const PROFILE_RECHECK_DAYS = 7;

/**
 * Resolves only currently connected Page IDs. Unknown or disconnected Pages never acquire a
 * tenant ID and therefore cannot create tenant-scoped webhook rows.
 */
export async function findConnectedPages(db, pageIds) {
  if (pageIds.length === 0) return new Map();
  const placeholders = pageIds.map(() => '?').join(',');
  const [rows] = await db.execute(
    `SELECT id, business_id, external_account_id
       FROM channels
      WHERE platform='facebook_messenger' AND status='connected'
        AND external_account_id IN (${placeholders})`,
    pageIds,
  );
  return new Map(rows.map((row) => [row.external_account_id, row]));
}

export async function enqueueWebhookEvents(db, events) {
  if (events.length === 0) return 0;
  return withTransaction(db, async (conn) => {
    let inserted = 0;
    const batchSize = 100;
    for (let offset = 0; offset < events.length; offset += batchSize) {
      const batch = events.slice(offset, offset + batchSize);
      const rowPlaceholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',');
      const values = batch.flatMap((event) => [
        event.businessId,
        event.channelId,
        event.kind ?? 'message',
        event.eventKey,
        event.pageId,
        event.contactId,
        event.messageId,
        event.text,
        event.occurredAt,
        event.isEcho,
      ]);
      const [result] = await conn.execute(
        `INSERT INTO meta_webhook_events
           (business_id, channel_id, kind, event_key, page_id, contact_external_id,
            provider_message_id, message_text, occurred_at, is_echo)
         VALUES ${rowPlaceholders}
         ON CONFLICT (event_key) DO NOTHING`,
        values,
      );
      inserted += result.affectedRows;
    }
    return inserted;
  });
}

export async function claimWebhookEvents(db, limit, leaseExpiresAt) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.execute(
      `SELECT id, attempt_count
         FROM meta_webhook_events
        WHERE (status='pending' AND available_at<=clock_timestamp())
           OR (status='processing' AND lease_expires_at<=clock_timestamp())
        ORDER BY occurred_at, id
        LIMIT ? FOR UPDATE SKIP LOCKED`,
      [limit],
    );
    for (const row of rows) {
      await conn.execute(
        `UPDATE meta_webhook_events
            SET status='processing', attempt_count=attempt_count+1, lease_expires_at=?
          WHERE id=?`,
        [leaseExpiresAt, row.id],
      );
    }
    return rows.map((row) => ({
      id: String(row.id),
      attemptCount: Number(row.attempt_count) + 1,
    }));
  });
}

export async function processWebhookEvent(db, eventId) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.execute(
      `SELECT e.id, e.business_id, e.channel_id, e.kind, e.contact_external_id,
              e.provider_message_id, e.message_text, e.occurred_at, e.is_echo,
              c.status AS channel_status
         FROM meta_webhook_events e
         JOIN channels c ON c.business_id=e.business_id AND c.id=e.channel_id
        WHERE e.id=? FOR UPDATE`,
      [eventId],
    );
    const event = rows[0];
    if (!event || event.channel_status !== 'connected') {
      await conn.execute(
        `UPDATE meta_webhook_events
            SET status='ignored', lease_expires_at=NULL, processed_at=clock_timestamp(),
                page_id=NULL, contact_external_id=NULL, provider_message_id=NULL, message_text=NULL
          WHERE id=?`,
        [eventId],
      );
      return { ignored: true };
    }
    if (event.kind !== 'message') return applyReceipt(conn, event);

    await conn.execute(
      `INSERT INTO channel_contacts
         (business_id, channel_id, external_user_id, display_name)
       VALUES (?, ?, ?, 'Messenger user')
       ON CONFLICT (business_id, channel_id, external_user_id) DO NOTHING`,
      [event.business_id, event.channel_id, event.contact_external_id],
    );
    const [contactRows] = await conn.execute(
      `SELECT id,
              (profile_checked_at IS NULL
                OR profile_checked_at < clock_timestamp() - make_interval(days => ${PROFILE_RECHECK_DAYS})) AS profile_due
         FROM channel_contacts
        WHERE business_id=? AND channel_id=? AND external_user_id=? FOR UPDATE`,
      [event.business_id, event.channel_id, event.contact_external_id],
    );
    const contactId = String(contactRows[0].id);
    const conversationId = await ensureWebhookConversation(
      conn,
      event.business_id,
      event.channel_id,
      contactId,
      event.occurred_at,
    );
    const direction = event.is_echo ? 'outbound' : 'inbound';
    // An echo may be Meta's copy of a local reply whose delivery was never confirmed:
    // reconcile that row instead of duplicating it and warning forever.
    const existingId = await findMessageIdByExternalId(
      conn,
      event.business_id,
      conversationId,
      event.provider_message_id,
    );
    const reconciledId =
      !existingId && direction === 'outbound'
        ? await reconcileOutboundMessage(conn, event.business_id, conversationId, {
            externalId: event.provider_message_id,
            text: event.message_text,
            sentAt: event.occurred_at,
          })
        : null;
    if (!reconciledId) {
      await conn.execute(
        `INSERT INTO messages
         (business_id, conversation_id, external_message_id, direction, message_text,
          sender_name, sent_at, delivery_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (business_id, conversation_id, external_message_id) DO UPDATE
         SET message_text=EXCLUDED.message_text,
             sender_name=COALESCE(messages.sender_name, EXCLUDED.sender_name),
             sent_at=EXCLUDED.sent_at,
             delivery_status=CASE WHEN messages.delivery_status IN ('delivered', 'read')
                                  THEN messages.delivery_status ELSE EXCLUDED.delivery_status END`,
        [
          event.business_id,
          conversationId,
          event.provider_message_id,
          direction,
          event.message_text,
          event.is_echo ? 'Facebook Page' : 'Messenger user',
          event.occurred_at,
          event.is_echo ? 'accepted' : 'received',
        ],
      );
    }
    const [messageRows] = await conn.execute(
      `SELECT id FROM messages
        WHERE business_id=? AND conversation_id=? AND external_message_id=?`,
      [event.business_id, conversationId, event.provider_message_id],
    );
    await conn.execute(
      `UPDATE conversations
          SET last_message_at=CASE
                WHEN last_message_at IS NULL OR last_message_at<? THEN ? ELSE last_message_at END,
              status=CASE WHEN ?='inbound' THEN 'open' ELSE status END
        WHERE business_id=? AND id=?`,
      [event.occurred_at, event.occurred_at, direction, event.business_id, conversationId],
    );
    await conn.execute(
      `UPDATE meta_webhook_events
          SET status='processed', lease_expires_at=NULL, last_error_code=NULL,
            processed_at=clock_timestamp(), page_id=NULL, contact_external_id=NULL,
            provider_message_id=NULL, message_text=NULL
        WHERE id=?`,
      [eventId],
    );
    return {
      businessId: String(event.business_id),
      conversationId,
      contactId,
      messageId: String(messageRows[0].id),
      inbound: direction === 'inbound',
      profileDue: direction === 'inbound' && Boolean(contactRows[0].profile_due),
      ignored: false,
    };
  });
}

const RECEIPT_STATUS = { delivery: 'delivered', read: 'read' };
const RECEIPT_FROM = { delivery: ['accepted'], read: ['accepted', 'delivered'] };

/**
 * Moves this customer's Page replies sent at or before Meta's watermark forward to delivered or
 * read, only within the event's own business and channel. A receipt never moves a status back,
 * and never touches pending, failed or unknown replies, which Meta did not confirm.
 */
async function applyReceipt(conn, event) {
  const status = RECEIPT_STATUS[event.kind];
  const from = RECEIPT_FROM[event.kind];
  const [rows] = await conn.execute(
    `SELECT m.id, m.conversation_id
       FROM messages m
       JOIN conversations c ON c.business_id=m.business_id AND c.id=m.conversation_id
       JOIN channel_contacts cc
         ON cc.business_id=c.business_id AND cc.channel_id=c.channel_id AND cc.id=c.contact_id
      WHERE m.business_id=? AND c.channel_id=? AND cc.external_user_id=?
        AND m.direction='outbound' AND m.delivery_status IN (${from.map(() => '?').join(',')})
        AND m.sent_at<=?
      FOR UPDATE`,
    [event.business_id, event.channel_id, event.contact_external_id, ...from, event.occurred_at],
  );
  if (rows.length > 0) {
    await conn.execute(
      `UPDATE messages SET delivery_status=?
        WHERE business_id=? AND id IN (${rows.map(() => '?').join(',')})`,
      [status, event.business_id, ...rows.map((row) => row.id)],
    );
  }
  await conn.execute(
    `UPDATE meta_webhook_events
        SET status='processed', lease_expires_at=NULL, last_error_code=NULL,
          processed_at=clock_timestamp(), page_id=NULL, contact_external_id=NULL,
          provider_message_id=NULL, message_text=NULL
      WHERE id=?`,
    [event.id],
  );
  return {
    receipt: true,
    ignored: false,
    businessId: String(event.business_id),
    conversationIds: [...new Set(rows.map((row) => String(row.conversation_id)))],
  };
}

async function ensureWebhookConversation(conn, businessId, channelId, contactId, occurredAt) {
  const placeholderId = `webhook:${contactId}`;
  const [rows] = await conn.execute(
    `SELECT id, external_conversation_id
       FROM conversations
      WHERE business_id=? AND channel_id=? AND contact_id=?
      ORDER BY CASE WHEN external_conversation_id=? THEN 0 ELSE 1 END, id
      LIMIT 1 FOR UPDATE`,
    [businessId, channelId, contactId, placeholderId],
  );
  if (rows[0]) {
    await conn.execute(
      `UPDATE conversations SET last_message_at=CASE
         WHEN last_message_at IS NULL OR last_message_at<? THEN ? ELSE last_message_at END
        WHERE business_id=? AND id=?`,
      [occurredAt, occurredAt, businessId, rows[0].id],
    );
    return String(rows[0].id);
  }

  const [result] = await conn.execute(
    `INSERT INTO conversations
       (business_id, channel_id, contact_id, external_conversation_id, last_message_at)
     VALUES (?, ?, ?, ?, ?) RETURNING id`,
    [businessId, channelId, contactId, placeholderId, occurredAt],
  );
  return String(result.insertId);
}

export async function releaseWebhookEvent(db, eventId, attemptCount, retryAt, errorCode) {
  const terminal = attemptCount >= 8;
  if (terminal) {
    await db.execute(
      `UPDATE meta_webhook_events
          SET status='failed', available_at=?, lease_expires_at=NULL, last_error_code=?,
              page_id=NULL, contact_external_id=NULL, provider_message_id=NULL, message_text=NULL
        WHERE id=? AND status='processing'`,
      [retryAt, errorCode, eventId],
    );
  } else {
    await db.execute(
      `UPDATE meta_webhook_events
          SET status='pending', available_at=?, lease_expires_at=NULL, last_error_code=?
        WHERE id=? AND status='processing'`,
      [retryAt, errorCode, eventId],
    );
  }
  return terminal;
}

/** Loads the contact's Page-scoped ID and its connected channel's encrypted token, tenant-scoped. */
export async function findProfileTarget(db, businessId, contactId) {
  const [rows] = await db.execute(
    `SELECT cc.external_user_id, ch.status AS channel_status,
            ch.token_ciphertext, ch.token_nonce, ch.token_auth_tag
       FROM channel_contacts cc
       JOIN channels ch ON ch.business_id=cc.business_id AND ch.id=cc.channel_id
      WHERE cc.business_id=? AND cc.id=?`,
    [businessId, contactId],
  );
  return rows[0] ?? null;
}

/** Records a profile check; a null name keeps the current display name. Returns true if renamed. */
export async function saveContactProfile(db, businessId, contactId, name) {
  const [result] = await db.execute(
    `UPDATE channel_contacts
        SET display_name=COALESCE(?, display_name), profile_checked_at=clock_timestamp()
      WHERE business_id=? AND id=?`,
    [name, businessId, contactId],
  );
  return name !== null && result.affectedRows > 0;
}
