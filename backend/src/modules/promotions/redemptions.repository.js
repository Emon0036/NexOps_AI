/**
 * Promotion uses. A row is written in the same transaction as the order it discounts, while that
 * transaction holds the promotion's row lock, so two checkouts can never pass a limit together.
 * Cancelling the order sets released_at, which gives the use back.
 */

/** Active promotions a basket could use: every automatic one, plus the one with this code. */
export async function candidateIds(db, businessId, code) {
  const [rows] = await db.execute(
    `SELECT id FROM promotions
      WHERE business_id = ? AND status = 'active' AND (code IS NULL OR code = ?) ORDER BY id`,
    [businessId, code],
  );
  return rows.map((r) => String(r.id));
}

/**
 * Uses so far per promotion, in total and by one signed-in customer (null for guests, who can
 * never use a promotion with a per-customer limit). With `lock`, counts include everything
 * committed so far instead of the transaction's snapshot.
 */
export async function usage(db, businessId, promotionIds, accountId, { lock = false } = {}) {
  const map = new Map(promotionIds.map((id) => [id, { total: 0, customer: accountId ? 0 : null }]));
  if (!promotionIds.length) return map;
  // Postgres rejects a locking clause with GROUP BY, so the share lock goes on the rows
  // being counted, inside a subquery.
  const [rows] = await db.query(
    `SELECT promotion_id, COUNT(*) AS total,
            SUM((customer_account_id IS NOT DISTINCT FROM ?)::int) AS customer
       FROM (SELECT promotion_id, customer_account_id FROM promotion_redemptions
              WHERE business_id = ? AND promotion_id IN (?) AND released_at IS NULL${
                lock ? ' FOR SHARE' : ''
              }) counted
      GROUP BY promotion_id`,
    [accountId, businessId, promotionIds],
  );
  for (const row of rows)
    map.set(String(row.promotion_id), {
      total: Number(row.total),
      customer: accountId ? Number(row.customer) : null,
    });
  return map;
}

export async function insert(conn, { businessId, orderId, accountId, applied }) {
  for (const use of applied) {
    await conn.execute(
      `INSERT INTO promotion_redemptions
         (business_id, promotion_id, order_id, customer_account_id, name, code, kind, amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [businessId, use.id, orderId, accountId, use.name, use.code, use.kind, use.amount],
    );
  }
}

export async function release(conn, businessId, orderId) {
  await conn.execute(
    `UPDATE promotion_redemptions SET released_at = clock_timestamp()
      WHERE business_id = ? AND order_id = ? AND released_at IS NULL`,
    [businessId, orderId],
  );
}

export async function listForOrder(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT name, code, amount FROM promotion_redemptions
      WHERE business_id = ? AND order_id = ? ORDER BY id`,
    [businessId, orderId],
  );
  return rows;
}
