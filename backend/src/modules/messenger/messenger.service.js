import { AppError } from '../../shared/errors.js';
import { withTransaction } from '../../db/pool.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { decryptPageToken } from './messenger.crypto.js';
import { MetaApiError, createMetaClient } from './meta.client.js';
import * as repo from './messenger.repository.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
const WINDOW_MS = 24 * 60 * 60 * 1000;
// Meta stamps messages with its own clock. A customer message that just arrived can carry a time
// slightly ahead of this server's clock; only a time well in the future is treated as invalid.
const CLOCK_SKEW_MS = 5 * 60 * 1000;

function messageShape(row) {
  return {
    id: String(row.id),
    direction: row.direction,
    text: row.message_text,
    senderName: row.sender_name,
    sentBy:
      row.author_kind === 'ai_autopilot' ? 'ai' : row.author_kind === 'person' ? 'person' : null,
    sentAt: new Date(row.sent_at).toISOString(),
    deliveryStatus: row.delivery_status,
  };
}

function pageToken(channel, config) {
  if (!config.messenger.tokenEncryptionKey) {
    throw new AppError(503, 'MESSENGER_NOT_CONFIGURED', 'Messenger encryption is not configured.');
  }
  if ((channel.channel_status ?? channel.status) !== 'connected' || !channel.token_ciphertext) {
    throw new AppError(409, 'CHANNEL_NOT_CONNECTED', 'This Messenger Page is not connected.');
  }
  return decryptPageToken(
    {
      ciphertext: channel.token_ciphertext,
      nonce: channel.token_nonce,
      authTag: channel.token_auth_tag,
    },
    config.messenger.tokenEncryptionKey,
  );
}

function providerError(error) {
  if (!(error instanceof MetaApiError)) throw error;
  if (error.code === '190' || error.code === 'PAGE_TOKEN_MISMATCH') {
    return new AppError(502, 'META_AUTH_FAILED', 'Meta rejected the saved Page connection.');
  }
  return new AppError(
    error.transient ? 503 : 502,
    error.transient ? 'META_UNAVAILABLE' : 'META_REQUEST_FAILED',
    error.transient
      ? 'Meta is temporarily unavailable. Try syncing again.'
      : 'Meta rejected the Messenger request.',
  );
}

async function markInvalidIfTokenRejected(db, businessId, channelId, error) {
  if (error instanceof MetaApiError && (error.code === '190' || error.status === 401)) {
    await db.execute(
      `UPDATE channels SET status='invalid' WHERE business_id=? AND id=? AND status='connected'`,
      [businessId, channelId],
    );
  }
}

export async function listChannels(db, membership, config) {
  return {
    setupAvailable: config.messenger.configured,
    oauthAvailable: config.messenger.oauth.configured,
    channels: (await repo.listChannels(db, membership.businessId)).map((row) => ({
      id: String(row.id),
      platform: row.platform,
      pageId: row.external_account_id,
      pageName: row.display_name,
      status: row.status,
      lastSyncedAt: row.last_synced_at?.toISOString() ?? null,
      webhookSubscribed: Boolean(row.webhook_subscribed_at),
    })),
  };
}

export async function syncChannel(db, config, membership, channelId) {
  const channel = await repo.findChannel(db, membership.businessId, channelId);
  if (!channel || channel.status === 'disconnected') throw notFound();
  const token = pageToken(channel, config);
  const meta = createMetaClient({ version: config.messenger.graphApiVersion });

  let conversations;
  try {
    conversations = await meta.listConversations(channel.external_account_id, token);
  } catch (error) {
    await markInvalidIfTokenRejected(db, membership.businessId, channelId, error);
    throw providerError(error);
  }

  let importedConversations = 0;
  let importedMessages = 0;
  for (const item of conversations) {
    const contact = item.participants.find((p) => p.id !== channel.external_account_id);
    if (!contact) continue;
    const parsedUpdatedAt = item.updatedAt ? new Date(item.updatedAt) : null;
    const updatedAt =
      parsedUpdatedAt && !Number.isNaN(parsedUpdatedAt.valueOf()) ? parsedUpdatedAt : null;
    let remoteMessages;
    try {
      remoteMessages = await meta.listMessages(item.id, token);
    } catch (error) {
      await markInvalidIfTokenRejected(db, membership.businessId, channelId, error);
      throw providerError(error);
    }
    await withTransaction(db, async (conn) => {
      const localContactId = await repo.upsertContact(
        conn,
        membership.businessId,
        channelId,
        contact,
      );
      const conversationId = await repo.upsertConversation(
        conn,
        membership.businessId,
        channelId,
        localContactId,
        { ...item, updatedAt },
      );
      let newest = updatedAt;
      for (const remote of remoteMessages) {
        const date = new Date(remote.sentAt);
        if (Number.isNaN(date.valueOf())) continue;
        const direction = remote.senderId === channel.external_account_id ? 'outbound' : 'inbound';
        await repo.upsertMessage(conn, membership.businessId, conversationId, {
          ...remote,
          sentAt: date,
          direction,
        });
        if (!newest || date > new Date(newest)) newest = date;
        importedMessages += 1;
      }
      if (newest) {
        await conn.execute(
          `UPDATE conversations SET last_message_at=CASE
             WHEN last_message_at IS NULL OR last_message_at<? THEN ? ELSE last_message_at END
            WHERE business_id=? AND id=?`,
          [new Date(newest), new Date(newest), membership.businessId, conversationId],
        );
      }
      importedConversations += 1;
    });
  }
  await withTransaction(db, (conn) =>
    repo.touchChannelSync(conn, membership.businessId, channelId),
  );
  return { conversations: importedConversations, messages: importedMessages };
}

/** The auto-pilot's latest hand-over reason while the customer still waits for a reply. */
function autopilotHandoff(row) {
  if (row.latest_direction !== 'inbound' || typeof row.autopilot_last !== 'string') return null;
  const [outcome, reason] = row.autopilot_last.split(':');
  return outcome === 'handed_over' || outcome === 'failed' ? reason || outcome : null;
}

export async function listConversations(db, membership, query) {
  const status = query.status === 'all' ? undefined : query.status;
  const rows = await repo.listConversations(db, membership.businessId, {
    status,
    search: query.search,
  });
  return {
    conversations: rows.map((row) => ({
      id: String(row.id),
      status: row.status,
      contactName: row.contact_name,
      unreadCount: Number(row.unread_count),
      hasUnknownDelivery: Boolean(row.has_unknown_delivery),
      lastMessageAt: row.last_message_at?.toISOString() ?? null,
      latestText: row.latest_text ?? '',
      latestDirection: row.latest_direction,
      pageName: row.page_name,
      autopilotHandoff: autopilotHandoff(row),
    })),
  };
}

export async function getMessages(db, membership, conversationId) {
  if (!(await repo.findConversation(db, membership.businessId, conversationId))) throw notFound();
  await withTransaction(db, (conn) =>
    repo.markInboundRead(conn, membership.businessId, conversationId),
  );
  return {
    messages: (await repo.listMessages(db, membership.businessId, conversationId)).map(
      messageShape,
    ),
  };
}

export async function sendMessage(db, config, membership, actor, conversationId, input) {
  const pending = await withTransaction(db, async (conn) => {
    const existing = await repo.findOutgoingByRequestId(
      conn,
      membership.businessId,
      conversationId,
      input.clientRequestId,
    );
    if (existing) return { existing };

    const conversation = await repo.findConversation(conn, membership.businessId, conversationId, {
      forUpdate: true,
    });
    if (!conversation) throw notFound();
    const token = pageToken(conversation, config);
    const lastInbound = await repo.latestInboundAt(conn, membership.businessId, conversationId);
    const lastInboundMs = lastInbound ? new Date(lastInbound).valueOf() : 0;
    const inboundAgeMs = Date.now() - lastInboundMs;
    if (!lastInboundMs || inboundAgeMs > WINDOW_MS || inboundAgeMs < -CLOCK_SKEW_MS) {
      throw new AppError(
        409,
        'MESSAGING_WINDOW_CLOSED',
        'You can reply only within 24 hours of the customer’s latest message.',
      );
    }
    const id = await repo.insertPendingMessage(
      conn,
      membership.businessId,
      conversationId,
      input.text,
      actor.name,
      input.clientRequestId,
      actor.authorKind ?? 'person',
    );
    return { id, token, conversation };
  });

  if (pending.existing) return { message: messageShape(pending.existing), duplicateRequest: true };

  const meta = createMetaClient({ version: config.messenger.graphApiVersion });
  let result;
  try {
    result = await meta.sendText(
      pending.conversation.page_id,
      pending.conversation.external_user_id,
      input.text,
      pending.token,
    );
  } catch (error) {
    await markInvalidIfTokenRejected(
      db,
      membership.businessId,
      pending.conversation.channel_id,
      error,
    );
    const status =
      error instanceof MetaApiError && (error.transient || error.status >= 500)
        ? 'unknown'
        : 'failed';
    await repo.finishOutgoingMessage(db, membership.businessId, pending.id, {
      status,
      externalId: null,
    });
    await insertAuditLog(db, {
      action: 'messenger.message_submitted',
      resourceType: 'conversation',
      resourceId: conversationId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { outcome: status },
    });
    if (status === 'unknown') {
      throw new AppError(
        502,
        'MESSAGE_DELIVERY_UNKNOWN',
        'Meta did not confirm the result. Check the conversation before sending again.',
      );
    }
    throw providerError(error);
  }

  const externalId = String(result.message_id ?? '') || null;
  await repo.finishOutgoingMessage(db, membership.businessId, pending.id, {
    status: 'accepted',
    externalId,
  });
  await insertAuditLog(db, {
    action: 'messenger.message_submitted',
    resourceType: 'conversation',
    resourceId: conversationId,
    businessId: membership.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata: { outcome: 'accepted' },
  });
  const rows = await repo.listMessages(db, membership.businessId, conversationId);
  return {
    message: messageShape(rows.find((row) => String(row.id) === pending.id)),
    deliveryNote: 'Meta accepted the API request; delivery to the recipient is not confirmed.',
  };
}

export async function setConversationStatus(db, membership, actor, conversationId, status) {
  await withTransaction(db, async (conn) => {
    const conversation = await repo.findConversation(conn, membership.businessId, conversationId, {
      forUpdate: true,
    });
    if (!conversation) throw notFound();
    if (conversation.status === status) return;
    await repo.updateConversationStatus(conn, membership.businessId, conversationId, status);
    await insertAuditLog(conn, {
      action: 'messenger.conversation_status_changed',
      resourceType: 'conversation',
      resourceId: conversationId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { from: conversation.status, to: status },
    });
  });
  return { conversation: { id: conversationId, status } };
}

/**
 * Removes this app's webhook subscription (only where this app created one) before the
 * credentials are erased. Best effort: Meta being unavailable must not block a disconnect.
 */
async function unsubscribeWebhooks(db, config, membership, channelId) {
  const channel = await repo.findChannel(db, membership.businessId, channelId);
  if (!channel || channel.status === 'disconnected') throw notFound();
  if (!channel.webhook_subscribed_at || channel.status !== 'connected') return 'not_subscribed';
  try {
    const meta = createMetaClient({ version: config.messenger.graphApiVersion });
    const removed = await meta.unsubscribePage(
      channel.external_account_id,
      pageToken(channel, config),
    );
    return removed ? 'removed' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function disconnectChannel(db, config, membership, actor, channelId) {
  const webhooks = await unsubscribeWebhooks(db, config, membership, channelId);
  await withTransaction(db, async (conn) => {
    const channel = await repo.findChannel(conn, membership.businessId, channelId, {
      forUpdate: true,
    });
    if (!channel || channel.status === 'disconnected') throw notFound();
    await repo.disconnectChannel(conn, membership.businessId, channelId);
    await insertAuditLog(conn, {
      action: 'messenger.channel_disconnected',
      resourceType: 'channel',
      resourceId: channelId,
      businessId: membership.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { webhooks },
    });
  });
}
