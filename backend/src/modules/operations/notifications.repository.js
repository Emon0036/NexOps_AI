/**
 * Queue of order emails (Commerce 2.2 E07). A row is written in the same transaction as the event
 * it reports, and (order_id, event_key) is unique, so repeating an event never queues it twice.
 */

export const MAX_ATTEMPTS = 5;
/** How long a sender may hold a row; after a crash the row becomes due again. */
export const LEASE_SECONDS = 120;
/** News this old is confusing rather than useful, so it is not sent late. */
export const STALE_DAYS = 2;

/** Queues one email about an order. Only orders placed from a customer account get any. */
export async function enqueue(conn, businessId, orderId, eventKey) {
  await conn.execute(
    `INSERT INTO order_notifications (business_id, order_id, event_key)
     SELECT o.business_id, o.id, ? FROM orders o
      WHERE o.business_id = ? AND o.id = ? AND o.customer_account_id IS NOT NULL
     ON DUPLICATE KEY UPDATE order_notifications.id = order_notifications.id`,
    [eventKey, businessId, orderId],
  );
}

/** Takes the next due row for this sender, or null. Parallel senders never get the same row. */
export async function claimDue(conn) {
  const [rows] = await conn.execute(
    `SELECT id, business_id, order_id, event_key, attempts, created_at,
            created_at < CURRENT_TIMESTAMP(3) - INTERVAL ${STALE_DAYS} DAY AS stale
       FROM order_notifications
      WHERE state IN ('queued', 'sending') AND due_at <= CURRENT_TIMESTAMP(3)
      ORDER BY due_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
  );
  const row = rows[0];
  if (!row) return null;
  await conn.execute(
    `UPDATE order_notifications SET state = 'sending', attempts = attempts + 1,
            due_at = CURRENT_TIMESTAMP(3) + INTERVAL ${LEASE_SECONDS} SECOND WHERE id = ?`,
    [row.id],
  );
  return { ...row, attempts: Number(row.attempts) + 1, stale: Boolean(Number(row.stale)) };
}

export async function finish(db, id, state, outcome = null) {
  await db.execute(
    `UPDATE order_notifications SET state = ?, outcome = ?, finished_at = CURRENT_TIMESTAMP(3)
      WHERE id = ? AND state = 'sending'`,
    [state, outcome, id],
  );
}

export async function retryLater(db, id, delaySeconds, outcome) {
  await db.execute(
    `UPDATE order_notifications SET state = 'queued', outcome = ?,
            due_at = CURRENT_TIMESTAMP(3) + INTERVAL ? SECOND
      WHERE id = ? AND state = 'sending'`,
    [outcome, String(delaySeconds), id],
  );
}

/** Everything the email needs, read now, so it reflects current choices and the current address. */
export async function loadRecipient(db, { business_id: businessId, order_id: orderId }) {
  const [rows] = await db.execute(
    `SELECT a.email, a.email_verified_at, a.status, a.notify_order_updates,
            a.notify_request_updates, o.order_number, o.total, o.refunded_amount, o.currency,
            o.payment_status, o.delivery_kind, o.courier_name, o.tracking_code,
            s.slug, COALESCE(s.display_name, b.name) AS store_name
       FROM orders o
       JOIN customer_accounts a ON a.business_id = o.business_id AND a.id = o.customer_account_id
       JOIN storefronts s ON s.business_id = o.business_id
       JOIN businesses b ON b.id = o.business_id
      WHERE o.business_id = ? AND o.id = ?`,
    [businessId, orderId],
  );
  return rows[0] ?? null;
}

export async function findDecisionNote(db, requestId, orderId) {
  const [rows] = await db.execute(
    'SELECT decision_note FROM order_requests WHERE id = ? AND order_id = ?',
    [requestId, orderId],
  );
  return rows[0]?.decision_note ?? null;
}
