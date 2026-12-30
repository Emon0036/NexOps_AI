/**
 * Customer cancellation and return requests (Commerce 2.2 E07). Every statement is scoped by the
 * selling store's business id. Callers that change a request take the order's row lock first, as
 * their first statement; that lock is what makes the plain reads here current, and it avoids gap
 * locks between customers asking about neighbouring orders.
 */

const COLUMNS = `r.id, r.order_id, r.kind, r.status, r.reason, r.note, r.decision_note, r.decided_at,
  r.created_at`;
/** A request nobody has finished yet; the same rule as order_requests.active_order_id. */
const ACTIVE = 'r.active_order_id IS NOT NULL';

export async function insertRequest(conn, { businessId, orderId, accountId, kind, reason, note }) {
  const [result] = await conn.execute(
    `INSERT INTO order_requests (business_id, order_id, customer_account_id, kind, reason, note)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    [businessId, orderId, accountId, kind, reason, note ?? null],
  );
  return String(result.insertId);
}

export async function insertRequestItems(conn, requestId, items) {
  for (const { itemId, quantity } of items)
    await conn.execute(
      'INSERT INTO order_request_items (request_id, order_item_id, quantity) VALUES (?, ?, ?)',
      [requestId, itemId, quantity],
    );
}

export async function listRequests(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT ${COLUMNS}, u.name AS decided_by FROM order_requests r
       LEFT JOIN users u ON u.id = r.decided_by_user_id
      WHERE r.business_id = ? AND r.order_id = ? ORDER BY r.id`,
    [businessId, orderId],
  );
  if (!rows.length) return [];
  const [items] = await db.query(
    `SELECT ri.request_id, ri.order_item_id, ri.quantity, i.product_name
       FROM order_request_items ri JOIN order_items i ON i.id = ri.order_item_id
      WHERE ri.request_id IN (?) ORDER BY ri.order_item_id`,
    [rows.map((r) => r.id)],
  );
  return rows.map((row) => ({
    ...row,
    items: items.filter((i) => String(i.request_id) === String(row.id)),
  }));
}

export const requestShape = (row) => ({
  id: String(row.id),
  kind: row.kind,
  status: row.status,
  reason: row.reason,
  note: row.note,
  decisionNote: row.decision_note,
  createdAt: row.created_at.toISOString(),
  decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
  items: row.items.map((i) => ({
    itemId: String(i.order_item_id),
    name: i.product_name,
    quantity: Number(i.quantity),
  })),
});

export async function findRequest(conn, businessId, orderId, requestId) {
  const [rows] = await conn.execute(
    `SELECT ${COLUMNS} FROM order_requests r
      WHERE r.business_id = ? AND r.order_id = ? AND r.id = ?`,
    [businessId, orderId, requestId],
  );
  return rows[0] ?? null;
}

export async function findActiveRequest(conn, businessId, orderId) {
  const [rows] = await conn.execute(
    `SELECT ${COLUMNS} FROM order_requests r
      WHERE r.business_id = ? AND r.order_id = ? AND ${ACTIVE}`,
    [businessId, orderId],
  );
  return rows[0] ?? null;
}

export async function listRequestItems(conn, requestId) {
  const [rows] = await conn.execute(
    'SELECT order_item_id, quantity FROM order_request_items WHERE request_id = ?',
    [requestId],
  );
  return rows.map((r) => ({ itemId: String(r.order_item_id), quantity: Number(r.quantity) }));
}

/** `decision` is left out when the customer withdraws or the parcel arrives. */
export async function setRequestStatus(conn, requestId, status, decision = null) {
  await conn.execute(
    decision
      ? `UPDATE order_requests SET status = ?, decided_by_user_id = ?, decision_note = ?,
           decided_at = clock_timestamp() WHERE id = ?`
      : 'UPDATE order_requests SET status = ? WHERE id = ?',
    decision
      ? [status, decision.userId ?? null, decision.note ?? null, requestId]
      : [status, requestId],
  );
}

/**
 * Finishes an open request that a status change just answered: a cancelled order grants a
 * cancellation, a returned one completes a return, and an order on its way can no longer be
 * cancelled. @returns the id of a request this declined, or null.
 */
export async function settleRequest(conn, businessId, orderId, status, userId) {
  if (!['cancelled', 'returned', 'shipped'].includes(status)) return null;
  const request = await findActiveRequest(conn, businessId, orderId);
  if (!request) return null;
  const { id, kind } = request;
  if (kind === 'return') {
    if (status === 'returned') await setRequestStatus(conn, id, 'received');
    return null;
  }
  const declined = status !== 'cancelled';
  await setRequestStatus(conn, id, declined ? 'declined' : 'approved', {
    userId,
    note: declined ? 'Your order had already left the store.' : null,
  });
  return declined ? String(id) : null;
}

export async function countRequests(conn, businessId, orderId) {
  const [[row]] = await conn.execute(
    'SELECT COUNT(*) AS n FROM order_requests WHERE business_id = ? AND order_id = ?',
    [businessId, orderId],
  );
  return Number(row.n);
}

export async function countActiveRequests(db, businessId) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) AS n FROM order_requests r WHERE r.business_id = ? AND ${ACTIVE}`,
    [businessId],
  );
  return Number(row.n);
}

/** When the order was delivered, from its own timeline; null when that was never recorded. */
export async function deliveredAt(db, businessId, orderId) {
  const [[row]] = await db.execute(
    `SELECT MAX(created_at) AS at FROM order_events
      WHERE business_id = ? AND order_id = ? AND kind = 'status' AND to_value = 'delivered'`,
    [businessId, orderId],
  );
  return row.at ?? null;
}

export async function returnWindowDays(db, businessId) {
  const [rows] = await db.execute(
    'SELECT return_window_days AS days FROM storefronts WHERE business_id = ?',
    [businessId],
  );
  return Number(rows[0]?.days ?? 0);
}
