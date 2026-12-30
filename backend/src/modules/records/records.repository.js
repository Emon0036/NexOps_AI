import { containsPattern } from '../../shared/sql.js';
import { bounds, eligibleOrder, orderFilter } from '../operations/reportRange.js';

/**
 * Read-only lists for the owner's records: registered accounts, cancelled orders, sold and
 * defective products, and the rows behind each download. Every statement is scoped by business id.
 * A `limit` in the download queries is one more than the most rows a file may hold, so the caller
 * can tell "exactly full" from "too many".
 */

const paging = ({ page, pageSize }) => [String(pageSize), String((page - 1) * pageSize)];

// ---- Registered accounts -----------------------------------------------------------------------

// Named columns only: this table also holds the password hash.
const ACCOUNT = `a.id, a.name, a.email, a.phone, a.status, a.email_verified_at, a.last_login_at,
  a.created_at, COUNT(o.id) AS orders, COUNT(*) FILTER (WHERE o.status='cancelled') AS cancelled
  FROM customer_accounts a
  LEFT JOIN orders o ON o.business_id=a.business_id AND o.customer_account_id=a.id`;

function accountFilter(businessId, search) {
  if (!search) return { where: 'a.business_id=?', params: [businessId] };
  return {
    where: 'a.business_id=? AND (a.name ILIKE ? OR a.email ILIKE ? OR a.phone ILIKE ?)',
    params: [businessId, ...Array(3).fill(containsPattern(search))],
  };
}

export async function listAccounts(db, businessId, { search, ...query }) {
  const { where, params } = accountFilter(businessId, search);
  const [[count]] = await db.execute(
    `SELECT COUNT(*) AS n FROM customer_accounts a WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT ${ACCOUNT} WHERE ${where} GROUP BY a.id ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    [...params, ...paging(query)],
  );
  return { rows, total: Number(count.n) };
}

export async function accountRows(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT ${ACCOUNT} WHERE a.business_id=? GROUP BY a.id ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}

// ---- Cancelled orders --------------------------------------------------------------------------

/**
 * Cancelled orders with when and why. `asked` is 1 when the customer asked for it from their
 * account and the store agreed; any other cancellation was recorded by the store or its connected
 * shop. An order has at most one approved cancellation, so the join adds no rows.
 */
const CANCELLED = `SELECT o.id, o.order_number, o.customer_id, o.total, o.currency, o.source,
    o.created_at, CASE WHEN r.id IS NOT NULL THEN 1 ELSE 0 END AS asked, r.reason, r.note AS customer_note,
    COALESCE((SELECT MAX(e.created_at) FROM order_events e
               WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.kind='status'
                 AND e.to_value='cancelled'), o.updated_at) AS cancelled_at
  FROM orders o
  LEFT JOIN order_requests r ON r.business_id=o.business_id AND r.order_id=o.id
    AND r.kind='cancel' AND r.status='approved'
 WHERE o.business_id=? AND o.status='cancelled'`;

const CANCELLED_BY = { customer: 'x.asked>0', store: 'x.asked<x.cancelled' };
export const CANCELLED_BY_FILTERS = Object.keys(CANCELLED_BY);

/** One row for each customer with a cancelled order; those who cancel most come first. */
export async function listCancellations(db, businessId, { by, search, ...query }) {
  const clauses = ['c.business_id=?'];
  const params = [businessId, businessId];
  if (by) clauses.push(CANCELLED_BY[by]);
  if (search) {
    clauses.push('(c.name ILIKE ? OR c.phone ILIKE ? OR c.email ILIKE ?)');
    params.push(...Array(3).fill(containsPattern(search)));
  }
  const from = `FROM (
      SELECT k.customer_id, COUNT(*) AS cancelled, SUM(k.asked) AS asked, SUM(k.total) AS lost,
             COUNT(DISTINCT k.currency) AS currencies, MIN(k.currency) AS currency,
             MAX(k.cancelled_at) AS last_cancelled_at
        FROM (${CANCELLED}) k GROUP BY k.customer_id) x
    JOIN customers c ON c.id=x.customer_id
   WHERE ${clauses.join(' AND ')}`;
  const [[summary]] = await db.execute(
    `SELECT COUNT(*) AS customers, COALESCE(SUM(x.cancelled),0) AS orders,
            COALESCE(SUM(x.asked),0) AS asked, COALESCE(SUM(x.lost),0.00) AS lost,
            MAX(x.currencies)>1 OR COUNT(DISTINCT x.currency)>1 AS mixed, MIN(x.currency) AS currency
       ${from}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT c.id, c.name, c.phone, c.email, x.*,
            (SELECT COUNT(*) FROM orders o WHERE o.business_id=c.business_id AND o.customer_id=c.id) AS orders,
            (SELECT r.reason FROM order_requests r
               JOIN orders o ON o.business_id=r.business_id AND o.id=r.order_id
              WHERE r.business_id=c.business_id AND o.customer_id=c.id AND o.status='cancelled'
                AND r.kind='cancel' AND r.status='approved' ORDER BY r.id DESC LIMIT 1) AS reason
       ${from} ORDER BY x.cancelled DESC, x.last_cancelled_at DESC, c.id DESC LIMIT ? OFFSET ?`,
    [...params, ...paging(query)],
  );
  return { rows, summary };
}

/** One row for each cancelled order, with the note staff left when they cancelled it. */
export async function cancelledOrderRows(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT k.*, c.name, c.phone, c.email, c.city, c.area,
            (SELECT e.note FROM order_events e
              WHERE e.business_id=? AND e.order_id=k.id AND e.kind='status'
                AND e.to_value='cancelled' ORDER BY e.id DESC LIMIT 1) AS staff_note,
            COUNT(*) OVER (PARTITION BY k.customer_id) AS customer_cancelled
       FROM (${CANCELLED}) k JOIN customers c ON c.business_id=? AND c.id=k.customer_id
      ORDER BY k.cancelled_at DESC, k.id DESC LIMIT ?`,
    [businessId, businessId, businessId, String(limit)],
  );
  return rows;
}

// ---- Sold products -----------------------------------------------------------------------------

const KEPT = '(i.quantity-i.returned_quantity)';
/** What the units that were kept sold for: the line after its share of the discount. */
const KEPT_VALUE = `ROUND((i.line_total-i.discount)*${KEPT}/i.quantity,2)`;
const SOLD = `FROM orders o
  JOIN order_items i ON i.business_id=o.business_id AND i.order_id=o.id
  LEFT JOIN products p ON p.business_id=COALESCE(i.source_business_id,i.business_id) AND p.id=i.product_id`;

/** Same order rule as Analytics: cancelled, returned, void and refunded orders are left out. */
const soldFilter = (businessId, { from, to }) =>
  orderFilter({ from, to, scope: 'eligible' }, businessId);

const SOLD_PRODUCT = `i.product_id, MAX(COALESCE(p.name,i.product_name)) AS name,
  MAX(COALESCE(p.sku,i.product_sku)) AS sku, MAX(p.category) AS category,
  SUM(i.quantity) AS units, SUM(i.returned_quantity) AS returned, COUNT(DISTINCT o.id) AS orders,
  CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN SUM(${KEPT_VALUE}) END AS value, MIN(o.currency) AS currency,
  MAX(o.created_at) AS last_sold_at`;

export async function listSoldProducts(db, businessId, query) {
  const { where, params } = soldFilter(businessId, query);
  const [[summary]] = await db.execute(
    `SELECT COUNT(DISTINCT i.product_id) AS products, COALESCE(SUM(${KEPT}),0) AS units,
            CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(${KEPT_VALUE}),0.00) END AS value,
            MIN(o.currency) AS currency ${SOLD} WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT ${SOLD_PRODUCT} ${SOLD} WHERE ${where} GROUP BY i.product_id
      ORDER BY SUM(${KEPT}) DESC, i.product_id LIMIT ? OFFSET ?`,
    [...params, ...paging(query)],
  );
  return { rows, summary };
}

export async function soldProductRows(db, businessId, range, limit) {
  const { where, params } = soldFilter(businessId, range);
  const [rows] = await db.execute(
    `SELECT ${SOLD_PRODUCT} ${SOLD} WHERE ${where} GROUP BY i.product_id
      ORDER BY SUM(${KEPT}) DESC, i.product_id LIMIT ?`,
    [...params, String(limit)],
  );
  return rows;
}

/** One row for each product line of each counted order. */
export async function saleRows(db, businessId, range, limit) {
  const { where, params } = soldFilter(businessId, range);
  const [rows] = await db.execute(
    `SELECT o.order_number, o.created_at, o.status, o.payment_status, o.source, o.currency,
            c.name AS customer_name, i.product_name, i.product_sku, i.variant_options, p.category,
            i.quantity, i.returned_quantity, i.unit_price, i.discount, ${KEPT_VALUE} AS value
       ${SOLD} JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
      WHERE ${where} ORDER BY o.created_at DESC, o.id DESC, i.id LIMIT ?`,
    [...params, String(limit)],
  );
  return rows;
}

// ---- Defective products ------------------------------------------------------------------------

/** Orders with items that came back as damaged or faulty in the period. */
export async function damagedReturnOrders(db, businessId, range, limit) {
  const [rows] = await db.execute(
    `SELECT DISTINCT e.order_id AS id FROM order_events e
      WHERE e.business_id=? AND e.return_reason='damaged' AND e.created_at>=? AND e.created_at<?
      ORDER BY id DESC LIMIT ?`,
    [businessId, ...bounds(range), String(limit)],
  );
  return rows.map((r) => String(r.id));
}
/** Every return on these orders, oldest first: a later one depends on what came back before it. */
export async function returnEvents(db, businessId, orderIds) {
  const [rows] = await db.query(
    `SELECT id, order_id, kind, note, restocked, return_reason, returned_units, created_at
       FROM order_events
      WHERE business_id=? AND order_id IN (?) AND (kind='return' OR (kind='status' AND to_value='returned'))
      ORDER BY order_id, id`,
    [businessId, orderIds],
  );
  return rows;
}
export async function orderLines(db, businessId, orderIds) {
  const [rows] = await db.query(
    `SELECT i.id, i.order_id, i.product_id, i.product_name, i.product_sku, i.quantity, i.unit_price,
            o.order_number, o.currency, c.name AS customer_name
       FROM order_items i
       JOIN orders o ON o.business_id=i.business_id AND o.id=i.order_id
       JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
      WHERE i.business_id=? AND i.order_id IN (?) ORDER BY i.order_id, i.id`,
    [businessId, orderIds],
  );
  return rows;
}
/** Items a customer reported as damaged that have not come back yet. */
export async function reportedDamage(db, businessId, range, limit) {
  const [rows] = await db.execute(
    `SELECT r.id, r.created_at, r.note, ri.quantity, i.order_id, i.product_id, i.product_name,
            i.product_sku, i.unit_price, o.order_number, o.currency, c.name AS customer_name
       FROM order_requests r
       JOIN order_request_items ri ON ri.request_id=r.id
       JOIN order_items i ON i.business_id=r.business_id AND i.id=ri.order_item_id
       JOIN orders o ON o.business_id=r.business_id AND o.id=r.order_id
       JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
      WHERE r.business_id=? AND r.kind='return' AND r.reason='damaged'
        AND r.status IN ('open','approved') AND r.created_at>=? AND r.created_at<?
      ORDER BY r.id DESC, i.id LIMIT ?`,
    [businessId, ...bounds(range), String(limit)],
  );
  return rows;
}
/** Units staff took out of stock by hand with a reason that says they were damaged. */
export async function damagedStock(db, businessId, range, limit) {
  const [rows] = await db.execute(
    `SELECT m.id, m.created_at, -m.delta_qty AS quantity, m.reason, m.product_id,
            p.name AS product_name, p.sku AS product_sku
       FROM inventory_movements m JOIN products p ON p.business_id=m.business_id AND p.id=m.product_id
      WHERE m.business_id=? AND m.order_id IS NULL AND m.delta_qty<0
        AND m.created_at>=? AND m.created_at<?
        AND (m.reason ILIKE '%damage%' OR m.reason ILIKE '%defect%' OR m.reason ILIKE '%faulty%'
             OR m.reason ILIKE '%broken%')
      ORDER BY m.id DESC LIMIT ?`,
    [businessId, ...bounds(range), String(limit)],
  );
  return rows;
}

// ---- Customers and products --------------------------------------------------------------------

export async function customerRows(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT c.name, c.phone, c.email, c.city, c.area, c.status, c.notes, c.created_at,
            COUNT(o.id) AS orders, COUNT(*) FILTER (WHERE o.status='cancelled') AS cancelled,
            CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.total) FILTER (WHERE ${eligibleOrder}),0.00) END AS value,
            MAX(o.created_at) AS last_order_at
       FROM customers c LEFT JOIN orders o ON o.business_id=c.business_id AND o.customer_id=c.id
      WHERE c.business_id=? GROUP BY c.id ORDER BY c.created_at DESC, c.id DESC LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}
export async function productRows(db, businessId, limit) {
  const [rows] = await db.execute(
    `SELECT name, sku, category, description, price, cost, stock_qty, low_stock_at, status,
            created_at, updated_at
       FROM products WHERE business_id=? ORDER BY name, id LIMIT ?`,
    [businessId, String(limit)],
  );
  return rows;
}
