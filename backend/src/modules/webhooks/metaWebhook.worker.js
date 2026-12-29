import * as repo from './metaWebhook.repository.js';
import { decryptPageToken } from '../messenger/messenger.crypto.js';
import { MetaApiError, createMetaClient } from '../messenger/meta.client.js';
import { runAutopilot } from '../ai/ai.autopilot.js';

const CLAIM_LIMIT = 20;
const LEASE_MS = 60_000;
const MAX_RETRY_SECONDS = 30 * 60;

function retryDelaySeconds(attemptCount) {
  return Math.min(30 * 2 ** Math.max(0, attemptCount - 1), MAX_RETRY_SECONDS);
}

function errorCode(error) {
  return /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'PROCESSING_ERROR';
}

function inboxRoom(businessId) {
  return `inbox:${businessId}`;
}

/**
 * Best effort: asks Meta for the contact's name after the message is durably stored. A refusal
 * (no Business Asset User Profile Access, profile unavailable) is recorded so it is not retried
 * for PROFILE_RECHECK_DAYS; a transient failure is left for the contact's next message. It never
 * changes the webhook event's outcome.
 * @returns {Promise<boolean>} true when the stored display name changed
 */
export async function refreshContactProfile({ db, config, metaClient, businessId, contactId }) {
  const key = config?.messenger?.tokenEncryptionKey;
  if (!key) return false;
  const target = await repo.findProfileTarget(db, businessId, contactId);
  if (!target || target.channel_status !== 'connected' || !target.token_ciphertext) return false;
  const token = decryptPageToken(
    {
      ciphertext: target.token_ciphertext,
      nonce: target.token_nonce,
      authTag: target.token_auth_tag,
    },
    key,
  );
  const meta = metaClient ?? createMetaClient({ version: config.messenger.graphApiVersion });
  let name;
  try {
    name = await meta.getUserName(target.external_user_id, token);
  } catch (error) {
    if (!(error instanceof MetaApiError) || error.transient) throw error;
    name = null;
  }
  return repo.saveContactProfile(db, businessId, contactId, name);
}

/**
 * Processes a bounded number of durable webhook events. Queue state and inbox writes commit
 * together, so a process restart cannot acknowledge work that was only held in memory.
 */
export async function processMetaWebhookBatch({
  db,
  io,
  logger,
  config,
  metaClient,
  onInbound,
  limit = CLAIM_LIMIT,
}) {
  const claimed = await repo.claimWebhookEvents(
    db,
    Math.min(Math.max(limit, 1), CLAIM_LIMIT),
    new Date(Date.now() + LEASE_MS),
  );
  const result = { claimed: claimed.length, processed: 0, ignored: 0, retried: 0, failed: 0 };

  for (const event of claimed) {
    try {
      const outcome = await repo.processWebhookEvent(db, event.id);
      if (outcome.ignored) {
        result.ignored += 1;
      } else if (outcome.receipt) {
        result.processed += 1;
        for (const conversationId of outcome.conversationIds) {
          io?.to(inboxRoom(outcome.businessId)).emit('inbox:updated', {
            businessId: outcome.businessId,
            conversationId,
          });
        }
      } else {
        result.processed += 1;
        const update = {
          businessId: outcome.businessId,
          conversationId: outcome.conversationId,
          messageId: outcome.messageId,
        };
        io?.to(inboxRoom(outcome.businessId)).emit('inbox:updated', update);
        if (outcome.inbound) {
          try {
            onInbound?.(update);
          } catch (error) {
            logger?.error({ code: errorCode(error) }, 'Inbound message hook failed');
          }
        }
        if (outcome.profileDue && config) {
          try {
            const renamed = await refreshContactProfile({
              db,
              config,
              metaClient,
              businessId: outcome.businessId,
              contactId: outcome.contactId,
            });
            if (renamed) io?.to(inboxRoom(outcome.businessId)).emit('inbox:updated', update);
          } catch (error) {
            logger?.warn({ code: errorCode(error) }, 'Messenger contact profile lookup failed');
          }
        }
      }
    } catch (error) {
      const code = errorCode(error);
      const terminal = await repo.releaseWebhookEvent(
        db,
        event.id,
        event.attemptCount,
        new Date(Date.now() + retryDelaySeconds(event.attemptCount) * 1000),
        code,
      );
      result[terminal ? 'failed' : 'retried'] += 1;
      logger?.error(
        { webhookEventId: event.id, code, terminal },
        'Meta webhook event processing failed',
      );
    }
  }
  return result;
}

/**
 * Runs a restart-safe, bounded queue worker without overlapping polls.
 * New customer messages are handed to the AI auto-pilot in the background, so a slow AI
 * answer never holds up the queue; the auto-pilot itself checks whether it is turned on.
 * @returns {{ stop: () => void, drain: () => Promise<object>, idle: () => Promise<void> }}
 */
export function startMetaWebhookWorker({ db, io, logger, config, pollIntervalMs = 1000 }) {
  let active = false;
  let stopped = false;
  let timer;
  const autopilotRuns = new Set();
  const onInbound = config?.ai?.configured
    ? ({ businessId, conversationId, messageId }) => {
        const run = runAutopilot({
          db,
          config,
          io,
          logger,
          businessId,
          conversationId,
          triggerMessageId: messageId,
        })
          .catch((error) => {
            logger?.error({ code: errorCode(error) }, 'AI auto-pilot run failed');
          })
          .finally(() => autopilotRuns.delete(run));
        autopilotRuns.add(run);
      }
    : undefined;
  const drain = async () => {
    if (active || stopped) return { claimed: 0, processed: 0, ignored: 0, retried: 0, failed: 0 };
    active = true;
    try {
      return await processMetaWebhookBatch({ db, io, logger, config, onInbound });
    } finally {
      active = false;
    }
  };
  const poll = () => {
    drain().catch((error) => {
      logger?.error({ code: errorCode(error) }, 'Meta webhook queue poll failed');
    });
  };
  timer = setInterval(poll, pollIntervalMs);
  timer.unref();
  poll();

  return {
    drain,
    async idle() {
      await Promise.allSettled([...autopilotRuns]);
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
