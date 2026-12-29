import { withTransaction } from '../../db/pool.js';
import * as repo from './notifications.repository.js';

/**
 * Sends queued order emails (Commerce 2.2 E07). Delivery is at least once: a sender that crashes
 * after sending but before recording it sends the same message again, with the same message id, so
 * a mail provider or the local outbox can drop the copy.
 *
 * Emails go only to the confirmed address of the account that placed the order. An address typed
 * at guest checkout is never proven to belong to the buyer, so guests use their tracking link.
 */

const RETRY_SECONDS = [60, 300, 1800, 7200];
const INTERVAL_MS = 5000;
const BATCH = 20;

const STATUS_TEXT = {
  confirmed: ['is confirmed', 'The store confirmed your order and is getting it ready.'],
  shipped: ['is on its way', 'Your order left the store.'],
  delivered: ['was delivered', 'The store marked your order as delivered.'],
  cancelled: ['was cancelled', 'Your order was cancelled.'],
  returned: ['was returned', 'The store received everything you sent back.'],
};
const PICKUP_TEXT = {
  shipped: ['is ready to collect', 'Your order is ready at the store.'],
  delivered: ['was collected', 'The store marked your order as collected.'],
};
/** The statuses worth an email; packing is visible on the order page only. */
export const NOTIFIED_STATUSES = new Set(Object.keys(STATUS_TEXT));

const REQUEST_TEXT = {
  approved: [
    'return request was approved',
    'The store agreed to take the items back. Follow its instructions for sending them. Nothing is refunded until the store records it.',
  ],
  declined: ['request was declined', 'The store could not agree to your request.'],
  received: ['return was received', 'The store received the items you sent back.'],
};

/** Subject and first line for an event key, or null when the key is not one we write. */
function wording(eventKey, order) {
  const [kind, value, outcome] = eventKey.split(':');
  if (kind === 'placed')
    return ['was placed', `We received your order. Total: ${order.total} ${order.currency}.`];
  if (kind === 'status')
    return (order.delivery_kind === 'pickup' && PICKUP_TEXT[value]) || STATUS_TEXT[value] || null;
  if (kind === 'refund')
    return [
      'has a refund recorded',
      `The store recorded that it gave back ${value} ${order.currency}. If you did not receive it, contact the store.`,
    ];
  if (kind === 'request') return REQUEST_TEXT[outcome] ?? null;
  return null;
}

export function composeEmail(eventKey, order, { origin, decisionNote = null }) {
  const text = wording(eventKey, order);
  if (!text) return null;
  const [subject, lead] = text;
  const lines = [lead];
  if (decisionNote) lines.push('', `Message from the store: ${decisionNote}`);
  if (eventKey === 'status:shipped' && (order.courier_name || order.tracking_code))
    lines.push(
      '',
      ...[
        order.courier_name && `Courier: ${order.courier_name}`,
        order.tracking_code && `Tracking code: ${order.tracking_code}`,
      ].filter(Boolean),
    );
  const account = `${origin}/store/${order.slug}/account`;
  return {
    to: order.email,
    subject: `${order.store_name}: order ${order.order_number} ${subject}`.replace(/[\r\n]+/g, ' '),
    text: [
      ...lines,
      '',
      `See your order: ${account}/orders/${order.order_number}`,
      `Choose which emails you get: ${account}/profile`,
    ].join('\n'),
  };
}

function skipReason(row, order, mailer) {
  if (!mailer.enabled) return 'MAIL_OFF';
  if (!order) return 'NO_ACCOUNT';
  if (row.stale) return 'STALE';
  if (order.status !== 'active') return 'ACCOUNT_CLOSED';
  if (!order.email_verified_at) return 'EMAIL_NOT_CONFIRMED';
  const wanted = row.event_key.startsWith('request:')
    ? order.notify_request_updates
    : order.notify_order_updates;
  return wanted ? null : 'TURNED_OFF';
}

/** Sends at most `limit` due emails. Returns how many rows it handled. */
export async function sendDueNotifications({ db, config, mailer, logger, limit = BATCH }) {
  let handled = 0;
  while (handled < limit) {
    const row = await withTransaction(db, (conn) => repo.claimDue(conn));
    if (!row) break;
    handled += 1;
    if (row.attempts > repo.MAX_ATTEMPTS) {
      await repo.finish(db, row.id, 'failed', 'TOO_MANY_ATTEMPTS');
      continue;
    }
    const order = await repo.loadRecipient(db, row);
    const skip = skipReason(row, order, mailer);
    if (skip) {
      await repo.finish(db, row.id, 'skipped', skip);
      continue;
    }
    const [kind, requestId] = row.event_key.split(':');
    const message = composeEmail(row.event_key, order, {
      origin: config.appOrigin,
      decisionNote:
        kind === 'request' ? await repo.findDecisionNote(db, requestId, row.order_id) : null,
    });
    if (!message) {
      await repo.finish(db, row.id, 'skipped', 'UNKNOWN_EVENT');
      continue;
    }
    try {
      await mailer.send({ ...message, id: `order-${row.id}`, date: row.created_at });
    } catch (error) {
      const code = String(error?.code ?? 'MAIL_FAILED').slice(0, 40);
      const delay = RETRY_SECONDS[row.attempts - 1];
      // The address and text stay out of the log.
      logger?.warn({ notificationId: String(row.id), code }, 'order email not sent');
      if (delay) await repo.retryLater(db, row.id, delay, code);
      else await repo.finish(db, row.id, 'failed', code);
      continue;
    }
    await repo.finish(db, row.id, 'sent');
  }
  return handled;
}

export function startOrderNotifications({ db, config, mailer, logger, intervalMs = INTERVAL_MS }) {
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await sendDueNotifications({ db, config, mailer, logger });
    } catch (error) {
      logger.warn({ code: error?.code ?? 'NOTIFICATIONS_FAILED' }, 'order emails deferred');
    } finally {
      busy = false;
    }
  }, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
