import { runAutopilot } from '../ai/ai.autopilot.js';
import * as repo from './messenger.repository.js';
import { syncChannel } from './messenger.service.js';

/** A Page in auto scan mode is checked against Meta at most this often. */
export const AUTO_SCAN_INTERVAL_MS = 60_000;
/** The same while someone has that business's inbox open, so arrivals show up quickly. */
export const WATCHED_SCAN_INTERVAL_MS = 10_000;
const INBOX_ROOM = /^inbox:(\d+)$/;
const CLAIM_LIMIT = 20;

function errorCode(error) {
  return /^[A-Z0-9_]{1,64}$/.test(error?.code ?? '') ? error.code : 'AUTO_SCAN_ERROR';
}

/** Businesses whose inbox is open in at least one signed-in browser (bounded). */
function watchedBusinessIds(io) {
  const ids = [];
  for (const [room, sockets] of io?.sockets?.adapter?.rooms ?? []) {
    const id = INBOX_ROOM.exec(room)?.[1];
    if (id && sockets.size > 0) ids.push(id);
    if (ids.length === 100) break;
  }
  return ids;
}

/**
 * One auto-scan pass: claims due auto-mode Pages (oldest attempt first, bounded batch) and
 * syncs each one, handing genuinely new customer messages to the AI auto-pilot and refreshing
 * open inboxes, exactly like a webhook delivery or a manual Sync. Manual-mode Pages are never
 * touched. A failing Page is logged by code only and retried after the scan interval; it never
 * blocks the other Pages. Webhooks remain the instant path; this is the reliable fallback when
 * they are not subscribed or not delivered. On a sleeping host (Render free plan) scanning
 * pauses with the process and resumes when it wakes.
 */
export async function runAutoScanBatch({
  db,
  config,
  io,
  logger,
  limit = CLAIM_LIMIT,
  now = new Date(),
  syncChannelImpl = syncChannel,
  runAutopilotImpl = runAutopilot,
}) {
  const dueBefore = new Date(now.valueOf() - AUTO_SCAN_INTERVAL_MS);
  const watchedDueBefore = new Date(now.valueOf() - WATCHED_SCAN_INTERVAL_MS);
  const batch = Math.min(Math.max(limit, 1), CLAIM_LIMIT);
  // Open inboxes first. A Page in both lists is claimed once: its second claim affects no rows.
  const watched = await repo.listDueAutoScanChannels(
    db,
    watchedDueBefore,
    batch,
    watchedBusinessIds(io),
  );
  const others = await repo.listDueAutoScanChannels(db, dueBefore, batch);
  const due = [
    ...watched.map((channel) => ({ channel, cutoff: watchedDueBefore })),
    ...others.map((channel) => ({ channel, cutoff: dueBefore })),
  ];
  const result = { claimed: 0, scanned: 0, failed: 0, newMessages: 0, autopilotTriggered: 0 };

  for (const { channel, cutoff } of due) {
    const businessId = String(channel.business_id);
    const channelId = String(channel.id);
    let claimed;
    try {
      claimed = await repo.claimAutoScanChannel(db, businessId, channelId, cutoff);
    } catch (error) {
      result.failed += 1;
      logger?.error({ code: errorCode(error), channelId }, 'Messenger auto-scan claim failed');
      continue;
    }
    if (!claimed) continue; // Another worker or poll claimed it first.
    result.claimed += 1;
    try {
      const synced = await syncChannelImpl(db, config, { businessId }, channelId, {
        onConversationUpdated: ({ conversationId }) => {
          io?.to(`inbox:${businessId}`).emit('inbox:updated', { businessId, conversationId });
        },
        onNewInbound: ({ conversationId, messageId }) => {
          // Fire-and-forget like the webhook worker: slow AI generation must not hold up the
          // scan of the remaining Pages. runAutopilot re-checks every guardrail itself.
          runAutopilotImpl({
            db,
            config,
            io,
            logger,
            businessId,
            conversationId,
            triggerMessageId: messageId,
          }).catch((error) => {
            logger?.error({ code: errorCode(error) }, 'AI auto-pilot run failed');
          });
        },
      });
      result.scanned += 1;
      result.newMessages += synced.newMessages ?? 0;
      result.autopilotTriggered += synced.autopilotTriggered ?? 0;
    } catch (error) {
      result.failed += 1;
      logger?.warn({ code: errorCode(error), channelId }, 'Messenger auto-scan failed');
    }
  }
  return result;
}

/**
 * Polls for due auto-scan Pages without overlapping passes.
 * @returns {{ stop: () => void, drain: () => Promise<object> }}
 */
export function startMessengerAutoScan({ db, io, logger, config, pollIntervalMs = 2_000 }) {
  let active = false;
  let stopped = false;
  let timer;
  const drain = async () => {
    if (active || stopped) {
      return { claimed: 0, scanned: 0, failed: 0, newMessages: 0, autopilotTriggered: 0 };
    }
    active = true;
    try {
      return await runAutoScanBatch({ db, config, io, logger });
    } finally {
      active = false;
    }
  };
  const poll = () => {
    drain().catch((error) => {
      logger?.error({ code: errorCode(error) }, 'Messenger auto-scan poll failed');
    });
  };
  timer = setInterval(poll, pollIntervalMs);
  timer.unref();
  poll();

  return {
    drain,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
