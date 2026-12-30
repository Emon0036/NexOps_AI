/**
 * Operational data retention (Commerce E08), run hourly with the website chat cleanup.
 *
 * - Meta webhook events: the message text is already stored in `messages`, so the queue copy is
 *   cleared one day after the event is handled. Handled rows are deleted after 30 days, well past
 *   Meta's retry window, so their de-duplication keys are no longer needed.
 * - Sessions: rows that expired or were revoked more than 30 days ago are deleted. Refresh tokens
 *   live at most 30 days, so no usable session is touched. Customer store sessions follow the
 *   same rule (they live at most 90 days, and expired or revoked rows are useless).
 * - Customer email links: tokens used or expired more than 7 days ago are deleted.
 * - Contact form messages are deleted after 365 days. Newsletter sign-ups never confirmed are
 *   deleted after 7 days; confirmed and unsubscribed rows stay so the choice is remembered.
 * - Order email records (no address or text) are deleted 90 days after they were finished.
 *
 * Every statement is bounded, so one run never holds long locks; the next run continues.
 */
export const RETENTION = Object.freeze({
  webhookTextDays: 1,
  webhookRowDays: 30,
  sessionDays: 30,
  customerTokenDays: 7,
  contactMessageDays: 365,
  unconfirmedSubscriberDays: 7,
  orderNotificationDays: 90,
  batch: 1000,
});

/** @param {import('./pool.js').PgPool} db @returns {Promise<Record<string, number>>} */
export async function purgeOperationalData(db, policy = RETENTION) {
  // Postgres has no DELETE/UPDATE ... LIMIT, so each bounded batch selects its ids first.
  // Delete first: clearing the text must not count as activity, so updated_at is kept as is
  // (the set_updated_at trigger respects an explicit assignment).
  const [events] = await db.execute(
    `DELETE FROM meta_webhook_events WHERE id IN (
       SELECT id FROM meta_webhook_events
        WHERE status IN ('processed','ignored','failed')
          AND updated_at < clock_timestamp() - make_interval(days => ?::integer)
        ORDER BY id LIMIT ?)`,
    [String(policy.webhookRowDays), String(policy.batch)],
  );
  const [text] = await db.execute(
    `UPDATE meta_webhook_events SET message_text=NULL, updated_at=updated_at
      WHERE id IN (
        SELECT id FROM meta_webhook_events
         WHERE status IN ('processed','ignored','failed') AND message_text IS NOT NULL
           AND updated_at < clock_timestamp() - make_interval(days => ?::integer)
         LIMIT ?)`,
    [String(policy.webhookTextDays), String(policy.batch)],
  );
  const [sessions] = await db.execute(
    `DELETE FROM sessions WHERE id IN (
       SELECT id FROM sessions
        WHERE expires_at < clock_timestamp() - make_interval(days => ?::integer)
           OR revoked_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.sessionDays), String(policy.sessionDays), String(policy.batch)],
  );
  const [customerSessions] = await db.execute(
    `DELETE FROM customer_sessions WHERE id IN (
       SELECT id FROM customer_sessions
        WHERE expires_at < clock_timestamp() - make_interval(days => ?::integer)
           OR revoked_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.sessionDays), String(policy.sessionDays), String(policy.batch)],
  );
  const [customerTokens] = await db.execute(
    `DELETE FROM customer_tokens WHERE id IN (
       SELECT id FROM customer_tokens
        WHERE expires_at < clock_timestamp() - make_interval(days => ?::integer)
           OR used_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.customerTokenDays), String(policy.customerTokenDays), String(policy.batch)],
  );
  const [messages] = await db.execute(
    `DELETE FROM contact_messages WHERE id IN (
       SELECT id FROM contact_messages
        WHERE created_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.contactMessageDays), String(policy.batch)],
  );
  const [subscribers] = await db.execute(
    `DELETE FROM newsletter_subscribers WHERE id IN (
       SELECT id FROM newsletter_subscribers
        WHERE status = 'pending'
          AND updated_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.unconfirmedSubscriberDays), String(policy.batch)],
  );
  const [notices] = await db.execute(
    `DELETE FROM order_notifications WHERE id IN (
       SELECT id FROM order_notifications
        WHERE finished_at < clock_timestamp() - make_interval(days => ?::integer)
        LIMIT ?)`,
    [String(policy.orderNotificationDays), String(policy.batch)],
  );
  return {
    orderNotificationsDeleted: notices.affectedRows,
    contactMessagesDeleted: messages.affectedRows,
    unconfirmedSubscribersDeleted: subscribers.affectedRows,
    customerSessionsDeleted: customerSessions.affectedRows,
    customerTokensDeleted: customerTokens.affectedRows,
    webhookTextCleared: text.affectedRows,
    webhookEventsDeleted: events.affectedRows,
    sessionsDeleted: sessions.affectedRows,
  };
}
