import { closeAccount } from '../storeAccounts/accounts.repository.js';
import { containsPattern } from '../../shared/sql.js';
import {
  bounds,
  eligibleOrder,
  orderFilter,
  paidOrder,
  receivedAmount,
  refundedOrder,
} from './reportRange.js';
/** Parameterized tenant repository for Phase 05. */

export async function findProduct(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM products WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function insertProduct(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO products
    (business_id,name,sku,category,description,price,cost,stock_qty,low_stock_at,status)
    VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [
      businessId,
      input.name,
      input.sku,
      input.category ?? null,
      input.description ?? null,
      input.price,
      input.cost ?? null,
      input.stockQty ?? 0,
      input.lowStockAt ?? 5,
      input.status ?? 'active',
    ],
  );
  return String(r.insertId);
}
export async function updateProduct(db, businessId, id, input) {
  const map = {
    name: 'name',
    sku: 'sku',
    category: 'category',
    description: 'description',
    price: 'price',
    cost: 'cost',
    stockQty: 'stock_qty',
    lowStockAt: 'low_stock_at',
    status: 'status',
  };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE products SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function listProducts(db, businessId, { search, status, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (status && ['active', 'draft', 'archived'].includes(status)) {
    clauses.push('status=?');
    params.push(status);
  }
  if (search) {
    clauses.push('(name ILIKE ? OR sku ILIKE ? OR category ILIKE ?)');
    params.push(containsPattern(search), containsPattern(search), containsPattern(search));
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM products WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM products WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function findCustomer(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM customers WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function insertCustomer(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO customers
    (business_id,name,phone,email,city,area,notes,status) VALUES (?,?,?,?,?,?,?,?) RETURNING id`,
    [
      businessId,
      input.name,
      input.phone ?? null,
      input.email ?? null,
      input.city ?? null,
      input.area ?? null,
      input.notes ?? null,
      input.status ?? 'new',
    ],
  );
  return String(r.insertId);
}
export async function updateCustomer(db, businessId, id, input) {
  const map = {
    name: 'name',
    phone: 'phone',
    email: 'email',
    city: 'city',
    area: 'area',
    notes: 'notes',
    status: 'status',
  };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE customers SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function listCustomers(db, businessId, { search, status, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (status) {
    clauses.push('status=?');
    params.push(status);
  }
  if (search) {
    clauses.push(
      '(name ILIKE ? OR phone ILIKE ? OR email ILIKE ? OR city ILIKE ? OR area ILIKE ?)',
    );
    params.push(...Array(5).fill(containsPattern(search)));
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM customers WHERE ${where}`, params);
  const [rows] = await db.execute(
    `SELECT * FROM customers WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function lockCustomer(conn, businessId, id) {
  const [rows] = await conn.execute(
    'SELECT id FROM customers WHERE business_id=? AND id=? FOR UPDATE',
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function lockProduct(conn, businessId, id) {
  const [rows] = await conn.execute(
    "SELECT * FROM products WHERE business_id=? AND id=? AND status<> 'archived' FOR UPDATE",
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function adjustProductStock(conn, businessId, id, qty) {
  await conn.execute('UPDATE products SET stock_qty=stock_qty+? WHERE business_id=? AND id=?', [
    qty,
    businessId,
    id,
  ]);
}
export async function insertMovement(
  conn,
  { businessId, productId, deltaQty, reason, actorUserId, orderId = null, orderItemId = null },
) {
  await conn.execute(
    `INSERT INTO inventory_movements
 (business_id,product_id,delta_qty,reason,actor_user_id,order_id,order_item_id)
 VALUES (?,?,?,?,?,?,?)`,
    [businessId, productId, deltaQty, reason, actorUserId, orderId, orderItemId],
  );
}
export async function listInventory(db, businessId, { status, search, page = 1, pageSize = 100 }) {
  const clauses = ['business_id=?', "status<> 'archived'"];
  const params = [businessId];
  if (status === 'alerts') clauses.push("status='active' AND stock_qty<=low_stock_at");
  if (search) {
    clauses.push('(name ILIKE ? OR sku ILIKE ?)');
    params.push(containsPattern(search), containsPattern(search));
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(`SELECT COUNT(*) count FROM products WHERE ${where}`, params);

  const [rows] = await db.execute(
    `SELECT * FROM products WHERE ${where} ORDER BY stock_qty ASC,name ASC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

export async function findOrderByRequest(conn, businessId, requestKey) {
  if (!requestKey) return null;
  const [rows] = await conn.execute(
    'SELECT * FROM orders WHERE business_id=? AND lower(request_key)=lower(?)',
    [businessId, requestKey],
  );
  return rows[0] ?? null;
}
export async function insertOrder(
  conn,
  {
    businessId,
    customerId,
    orderNumber,
    status = 'pending',
    paymentStatus = 'pending',
    paymentMethod = 'COD',
    source = 'manual',
    subtotal,
    discount,
    deliveryFee,
    total,
    currency,
    requestKey = null,
    requestHash = null,
    shipping = {},
    deliveryLabel = null,
    customerNote = null,
    trackingTokenHash = null,
    trackingExpiresAt = null,
    customerAccountId = null,
    referral = null,
    deliveryKind = null,
  },
) {
  const [r] = await conn.execute(
    `INSERT INTO orders
   (business_id,customer_id,order_number,status,payment_status,payment_method,source,subtotal,discount,
    delivery_fee,total,currency,request_key,request_hash,shipping_name,shipping_phone,shipping_email,
    shipping_address,shipping_city,shipping_area,delivery_label,customer_note,tracking_token_hash,
    tracking_expires_at,customer_account_id,referral_link_id,referral_name,delivery_kind)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [
      businessId,
      customerId,
      orderNumber,
      status,
      paymentStatus,
      paymentMethod,
      source,
      subtotal,
      discount,
      deliveryFee,
      total,
      currency,
      requestKey,
      requestHash,
      shipping.name ?? null,
      shipping.phone ?? null,
      shipping.email ?? null,
      shipping.address ?? null,
      shipping.city ?? null,
      shipping.area ?? null,
      deliveryLabel,
      customerNote,
      trackingTokenHash,
      trackingExpiresAt,
      customerAccountId,
      referral?.linkId ?? null,
      referral?.name ?? null,
      deliveryKind,
    ],
  );
  return String(r.insertId);
}
export async function insertOrderItem(
  conn,
  {
    businessId,
    orderId,
    productId,
    productName,
    productSku = null,
    quantity,
    unitPrice,
    unitCost = null,
    lineTotal,
    sourceBusinessId = businessId,
    listingId = null,
    variantOptions = null,
    discount = '0.00',
  },
) {
  const [r] = await conn.execute(
    `INSERT INTO order_items
 (business_id,order_id,product_id,product_name,product_sku,quantity,unit_price,unit_cost,line_total,
  source_business_id,listing_id,variant_options,discount)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [
      businessId,
      orderId,
      productId,
      productName,
      productSku,
      quantity,
      unitPrice,
      unitCost,
      lineTotal,
      sourceBusinessId,
      listingId,
      variantOptions === null ? null : JSON.stringify(variantOptions),
      discount,
    ],
  );
  return String(r.insertId);
}
export async function businessCurrency(conn, businessId) {
  const [rows] = await conn.execute('SELECT currency FROM businesses WHERE id=?', [businessId]);
  return rows[0]?.currency ?? 'BDT';
}
/** Replaces an order's guest tracking token (stored as a SHA-256 hex hash only). */
export async function replaceTracking(db, businessId, orderId, { hash, expiresAt }) {
  await db.execute(
    'UPDATE orders SET tracking_token_hash=?, tracking_expires_at=? WHERE business_id=? AND id=?',
    [hash, expiresAt, businessId, orderId],
  );
}
export async function findOrder(db, businessId, id) {
  const [rows] = await db.execute(
    `SELECT o.*, c.name AS customer_name FROM orders o
       JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
      WHERE o.business_id=? AND o.id=?`,
    [businessId, id],
  );
  return rows[0] ?? null;
}
/** Locks one of a signed-in customer's own orders, by its number. */
export async function lockAccountOrder(db, businessId, accountId, orderNumber) {
  const [rows] = await db.execute(
    'SELECT * FROM orders WHERE business_id=? AND customer_account_id=? AND lower(order_number)=lower(?) FOR UPDATE',
    [businessId, accountId, orderNumber],
  );
  return rows[0] ?? null;
}
/** Values that can narrow this store's order list, including Pages that are no longer linked. */
export async function orderFilterValues(db, businessId) {
  const [pages] = await db.execute(
    `SELECT k.id, c.display_name AS name, k.status='active' AND c.status='connected' AS connected
       FROM store_page_links k
       JOIN channels c ON c.business_id=k.channel_business_id AND c.id=k.channel_id
      WHERE k.store_business_id=? ORDER BY c.display_name, k.id LIMIT 100`,
    [businessId],
  );
  const [categories] = await db.execute(
    `SELECT DISTINCT p.category FROM order_items i
       JOIN products p ON p.business_id=COALESCE(i.source_business_id,i.business_id) AND p.id=i.product_id
      WHERE i.business_id=? AND p.category IS NOT NULL ORDER BY p.category LIMIT 100`,
    [businessId],
  );
  const [stores] = await db.execute(
    `SELECT DISTINCT b.id, b.name FROM order_items i JOIN businesses b ON b.id=i.business_id
      WHERE i.source_business_id=? AND i.business_id<>i.source_business_id ORDER BY b.name LIMIT 50`,
    [businessId],
  );
  return { pages, categories: categories.map((r) => r.category), stores };
}
export async function lockOrder(conn, businessId, id) {
  const [rows] = await conn.execute(
    'SELECT * FROM orders WHERE business_id=? AND id=? FOR UPDATE',
    [businessId, id],
  );
  return rows[0] ?? null;
}
export async function listOrderItems(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT i.*, b.name AS source_name FROM order_items i
       JOIN businesses b ON b.id=COALESCE(i.source_business_id,i.business_id)
      WHERE i.business_id=? AND i.order_id=? ORDER BY i.id`,
    [businessId, orderId],
  );
  return rows;
}
export async function listOrders(db, businessId, query) {
  const { page = 1, pageSize = 20 } = query;
  const { where, params } = orderFilter(query, businessId);
  const [[count]] = await db.execute(
    // The customer join is needed only when the search matches customer names (E08 measurement).
    `SELECT COUNT(*) count, CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.total),0.00) END AS "orderValue",MIN(o.currency) AS currency FROM orders o${query.search ? ' JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id' : ''} WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT o.*,c.name AS customer_name,
      (SELECT r.kind FROM order_requests r WHERE r.active_order_id=o.id) AS open_request
     FROM orders o JOIN customers c ON c.business_id=o.business_id AND c.id=o.customer_id
    WHERE ${where} ORDER BY o.created_at DESC,o.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return {
    items: rows,
    total: Number(count.count),
    page,
    pageSize,
    orderValue: count.orderValue,
    currency: count.currency,
  };
}
/** Records units of one line as returned. The caller holds the order lock. */
export async function setReturnedQuantity(conn, businessId, itemId, quantity) {
  await conn.execute('UPDATE order_items SET returned_quantity=? WHERE business_id=? AND id=?', [
    quantity,
    businessId,
    itemId,
  ]);
}
export async function updateOrderStatus(conn, businessId, id, status) {
  await conn.execute('UPDATE orders SET status=? WHERE business_id=? AND id=?', [
    status,
    businessId,
    id,
  ]);
}
export async function updatePaymentStatus(conn, businessId, id, status) {
  await conn.execute('UPDATE orders SET payment_status=? WHERE business_id=? AND id=?', [
    status,
    businessId,
    id,
  ]);
}

export async function insertExpense(db, businessId, input) {
  const [r] = await db.execute(
    `INSERT INTO expenses
 (business_id,amount,category,expense_date,note) VALUES (?,?,?,?,?) RETURNING id`,
    [businessId, input.amount, input.category, input.expenseDate, input.note ?? null],
  );
  return String(r.insertId);
}
export async function findExpense(db, businessId, id) {
  const [rows] = await db.execute('SELECT * FROM expenses WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return rows[0] ?? null;
}
export async function updateExpense(db, businessId, id, input) {
  const map = { amount: 'amount', category: 'category', expenseDate: 'expense_date', note: 'note' };
  const fields = Object.keys(input).filter((k) => Object.hasOwn(map, k));
  if (!fields.length) return;
  await db.execute(
    `UPDATE expenses SET ${fields.map((k) => `${map[k]}=?`).join(',')} WHERE business_id=? AND id=?`,
    [...fields.map((k) => input[k]), businessId, id],
  );
}
export async function deleteExpense(db, businessId, id) {
  const [r] = await db.execute('DELETE FROM expenses WHERE business_id=? AND id=?', [
    businessId,
    id,
  ]);
  return r.affectedRows > 0;
}
export async function listExpenses(db, businessId, { from, to, search, page = 1, pageSize = 20 }) {
  const clauses = ['business_id=?'];
  const params = [businessId];
  if (from && to) {
    clauses.push('expense_date BETWEEN ? AND ?');
    params.push(from, to);
  }
  if (search) {
    clauses.push('(category ILIKE ? OR note ILIKE ?)');
    params.push(containsPattern(search), containsPattern(search));
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) count,COALESCE(SUM(amount),0.00) AS "expenseTotal" FROM expenses WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT * FROM expenses WHERE ${where} ORDER BY expense_date DESC,id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return {
    items: rows,
    total: Number(count.count),
    page,
    pageSize,
    expenseTotal: count.expenseTotal,
  };
}

export const MAX_INVENTORY_ALERTS = 100;

/** Active products at or below their own low-stock level; out of stock first. */
export async function inventoryAlerts(db, businessId) {
  const [rows] = await db.execute(
    `SELECT id, name, sku, stock_qty, low_stock_at FROM products
      WHERE business_id=? AND status='active' AND stock_qty<=low_stock_at
      ORDER BY stock_qty ASC, name ASC, id ASC LIMIT ?`,
    [businessId, String(MAX_INVENTORY_ALERTS)],
  );
  const [[counts]] = await db.execute(
    `SELECT COALESCE(SUM((stock_qty=0)::int),0) AS out_of_stock,
            COALESCE(SUM((stock_qty>0 AND stock_qty<=low_stock_at)::int),0) AS low_stock
       FROM products WHERE business_id=? AND status='active'`,
    [businessId],
  );
  return { rows, outOfStock: Number(counts.out_of_stock), lowStock: Number(counts.low_stock) };
}

export async function listMovements(db, id, { from, to, page = 1, pageSize = 20 }) {
  const params = [id, ...bounds({ from, to })];
  const where = 'm.business_id=? AND m.created_at>=? AND m.created_at<?';
  const [[count]] = await db.execute(
    'SELECT COUNT(*) n FROM inventory_movements m WHERE ' + where,
    params,
  );
  const [items] = await db.execute(
    `SELECT p.name,p.sku,m.delta_qty AS delta,m.created_at AS "createdAt",m.id
 FROM inventory_movements m JOIN products p ON p.id=m.product_id AND p.business_id=m.business_id WHERE ${where}
 ORDER BY m.created_at DESC,m.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items, total: Number(count.n), page, pageSize };
}

// ---- Commerce E07: order timeline, payment and delivery records, customer history, audit ----

export async function insertOrderEvent(conn, event) {
  await conn.execute(
    `INSERT INTO order_events
 (business_id,order_id,kind,from_value,to_value,restocked,note,actor_user_id,return_reason,returned_units,amount)
 VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      event.businessId,
      event.orderId,
      event.kind,
      event.from ?? null,
      event.to ?? null,
      event.restocked ?? null,
      event.note ?? null,
      event.actorUserId ?? null,
      event.returnReason ?? null,
      event.returnedUnits ?? null,
      event.amount ?? null,
    ],
  );
}
/** Staff timeline: includes the acting team member's name. */
export async function listOrderEvents(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT e.id,e.kind,e.from_value,e.to_value,e.restocked,e.note,e.amount,e.return_reason,e.created_at,u.name AS actor_name
 FROM order_events e LEFT JOIN users u ON u.id=e.actor_user_id
 WHERE e.business_id=? AND e.order_id=? ORDER BY e.id`,
    [businessId, orderId],
  );
  return rows;
}
/** Guest timeline: order status changes only, no notes or staff identity. */
export async function listPublicOrderEvents(db, businessId, orderId) {
  const [rows] = await db.execute(
    `SELECT to_value,created_at FROM order_events
 WHERE business_id=? AND order_id=? AND kind='status' ORDER BY id`,
    [businessId, orderId],
  );
  return rows;
}
export async function recordPayment(conn, businessId, id, status) {
  await conn.execute(
    `UPDATE orders SET payment_status=?,
 paid_at=CASE WHEN ?='paid' THEN clock_timestamp() ELSE paid_at END,
 refunded_at=CASE WHEN ?='refunded' THEN clock_timestamp() ELSE refunded_at END,
 refunded_amount=CASE WHEN ?='refunded' THEN total ELSE refunded_amount END
 WHERE business_id=? AND id=?`,
    [status, status, status, status, businessId, id],
  );
}
/** Everything given back so far on an order that stays paid. */
export async function setRefundedAmount(conn, businessId, id, amount) {
  await conn.execute(
    'UPDATE orders SET refunded_amount=?,refunded_at=clock_timestamp() WHERE business_id=? AND id=?',
    [amount, businessId, id],
  );
}
export async function updateDelivery(conn, businessId, id, { courierName, trackingCode }) {
  await conn.execute(
    'UPDATE orders SET courier_name=?,tracking_code=? WHERE business_id=? AND id=?',
    [courierName, trackingCode, businessId, id],
  );
}

/** Totals for one customer's orders. Eligible/paid follow the shared report rules. */
export async function customerOrderSummary(db, businessId, customerId) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) orders,
 COUNT(*) FILTER (WHERE ${eligibleOrder}) "eligibleOrders",
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.total) FILTER (WHERE ${eligibleOrder}),0.00) END "eligibleValue",
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(${receivedAmount}) FILTER (WHERE ${paidOrder}),0.00) END "paidValue",
 MIN(o.currency) currency, MIN(o.created_at) "firstOrderAt", MAX(o.created_at) "lastOrderAt"
 FROM orders o WHERE o.business_id=? AND o.customer_id=?`,
    [businessId, customerId],
  );
  return row;
}

/** Period counts that the eligible/paid reports leave out. */
export async function orderOutcomes(db, businessId, range) {
  const { where, params } = orderFilter(range, businessId);
  const [[row]] = await db.execute(
    `SELECT COUNT(*) placed,
 COUNT(*) FILTER (WHERE o.status='cancelled') cancelled,
 COUNT(*) FILTER (WHERE o.status='returned') returned,
 COUNT(*) FILTER (WHERE ${eligibleOrder} AND o.payment_status IN ('pending','cod')) "awaitingCount",
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.total) FILTER (WHERE ${eligibleOrder} AND o.payment_status IN ('pending','cod')),0.00) END "awaitingValue",
 COUNT(*) FILTER (WHERE ${refundedOrder}) "refundedCount",
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.refunded_amount),0.00) END "refundedValue"
 FROM orders o WHERE ${where}`,
    params,
  );
  return row;
}
export async function ordersBySource(db, businessId, range) {
  const { where, params } = orderFilter(range, businessId);
  const [rows] = await db.execute(
    `SELECT o.source, COUNT(*) placed, COUNT(*) FILTER (WHERE ${eligibleOrder}) eligible,
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(o.total) FILTER (WHERE ${eligibleOrder}),0.00) END "orderValue",
 CASE WHEN COUNT(DISTINCT o.currency)<=1 THEN COALESCE(SUM(${receivedAmount}) FILTER (WHERE ${paidOrder}),0.00) END "paidRevenue"
 FROM orders o WHERE ${where} GROUP BY o.source ORDER BY o.source`,
    params,
  );
  return rows;
}
export async function expenseTotal(db, businessId, { from, to }) {
  const [[row]] = await db.execute(
    'SELECT COALESCE(SUM(amount),0.00) total FROM expenses WHERE business_id=? AND expense_date BETWEEN ? AND ?',
    [businessId, from, to],
  );
  return row.total;
}
export async function newCustomers(db, businessId, range) {
  const [start, end] = bounds(range);
  const [[row]] = await db.execute(
    'SELECT COUNT(*) count FROM customers WHERE business_id=? AND created_at>=? AND created_at<?',
    [businessId, start, end],
  );
  return Number(row.count);
}

export async function listAuditLogs(db, businessId, { resourceType, page = 1, pageSize = 50 }) {
  const clauses = ['a.business_id=?'];
  const params = [businessId];
  if (resourceType) {
    clauses.push('a.resource_type=?');
    params.push(resourceType);
  }
  const where = clauses.join(' AND ');
  const [[count]] = await db.execute(
    `SELECT COUNT(*) count FROM audit_logs a WHERE ${where}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT a.id,a.action,a.resource_type,a.resource_id,a.safe_metadata,a.created_at,u.name AS actor_name
 FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id
 WHERE ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { items: rows, total: Number(count.count), page, pageSize };
}

/**
 * Personal-data erasure for one customer (Commerce E08). Keeps the order rows, items, totals and
 * timeline that the business needs for its books; removes what identifies the buyer. Guest
 * tracking links stop working, stored-but-unprocessed external store payloads are dropped, and the
 * buyer's store account, contact messages and newsletter entry are deleted.
 */
export async function countOpenCustomerOrders(db, businessId, customerId) {
  const [[row]] = await db.execute(
    `SELECT COUNT(*) AS n FROM orders WHERE business_id=? AND customer_id=?
       AND status IN ('pending','confirmed','processing','shipped')`,
    [businessId, customerId],
  );
  return Number(row.n);
}
export async function eraseCustomer(db, businessId, customerId) {
  // Store accounts that ordered only as this customer are the same person's, so they go too.
  const [accounts] = await db.execute(
    `SELECT DISTINCT o.customer_account_id AS id FROM orders o
      WHERE o.business_id=? AND o.customer_id=? AND o.customer_account_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.business_id=o.business_id
          AND x.customer_account_id=o.customer_account_id AND x.customer_id<>o.customer_id)
      ORDER BY id`,
    [businessId, customerId],
  );
  const [addresses] = await db.execute(
    `SELECT email FROM customers WHERE business_id=? AND id=? AND email IS NOT NULL
      UNION SELECT shipping_email FROM orders
             WHERE business_id=? AND customer_id=? AND shipping_email IS NOT NULL`,
    [businessId, customerId, businessId, customerId],
  );
  for (const { id } of accounts) await closeAccount(db, businessId, String(id));
  for (const { email } of addresses)
    for (const table of ['contact_messages', 'newsletter_subscribers'])
      await db.execute(`DELETE FROM ${table} WHERE business_id=? AND lower(email)=lower(?)`, [
        businessId,
        email,
      ]);
  await db.execute(
    `UPDATE customers SET name=?, phone=NULL, email=NULL, city=NULL, area=NULL, notes=NULL
      WHERE business_id=? AND id=?`,
    [`Erased customer #${customerId}`, businessId, customerId],
  );
  // Reviews carry a name and free text written by the buyer.
  await db.execute(
    `DELETE FROM product_reviews r USING orders o
      WHERE o.business_id=r.business_id AND o.id=r.order_id
        AND o.business_id=? AND o.customer_id=?`,
    [businessId, customerId],
  );
  // What the buyer wrote when asking to cancel or return; the decision itself stays.
  await db.execute(
    `UPDATE order_requests r SET note=NULL, decision_note=NULL, customer_account_id=NULL
       FROM orders o
      WHERE o.business_id=r.business_id AND o.id=r.order_id
        AND o.business_id=? AND o.customer_id=?`,
    [businessId, customerId],
  );
  const [orders] = await db.execute(
    `UPDATE orders SET shipping_name=NULL, shipping_phone=NULL, shipping_email=NULL,
        shipping_address=NULL, shipping_city=NULL, shipping_area=NULL, customer_note=NULL,
        tracking_token_hash=NULL, tracking_expires_at=NULL, customer_account_id=NULL
      WHERE business_id=? AND customer_id=?`,
    [businessId, customerId],
  );
  await db.execute(
    `UPDATE promotion_redemptions r SET customer_account_id=NULL FROM orders o
      WHERE o.business_id=r.business_id AND o.id=r.order_id
        AND o.business_id=? AND o.customer_id=?`,
    [businessId, customerId],
  );
  const [events] = await db.execute(
    `UPDATE external_events e
        SET payload=NULL,
            state=CASE WHEN e.state IN ('queued','failed','review') THEN 'ignored' ELSE e.state END
       FROM external_orders x JOIN orders o ON o.id=x.order_id
      WHERE x.connection_id=e.connection_id AND x.remote_id=e.remote_id
        AND o.business_id=? AND o.customer_id=? AND e.business_id=?`,
    [businessId, customerId, businessId],
  );
  return {
    orders: orders.affectedRows,
    externalEvents: events.affectedRows,
    accounts: accounts.length,
  };
}

// ---- Commerce 2.2 E03: lines this business stocks for another store of its owner ----

const SUPPLIED = `SELECT i.id, i.order_id, i.business_id, i.product_sku, i.product_name, i.variant_options, i.quantity,
    i.returned_quantity, i.packed_at, o.order_number, o.status, o.created_at, o.delivery_kind,
    b.name AS store_name
  FROM order_items i
  JOIN orders o ON o.business_id=i.business_id AND o.id=i.order_id
  JOIN businesses b ON b.id=i.business_id
 WHERE i.source_business_id=? AND i.business_id<>i.source_business_id`;

export async function listSuppliedLines(db, businessId, { state, storeId, page, pageSize }) {
  const open =
    (state === 'open' ? " AND o.status IN ('pending','confirmed','processing')" : '') +
    (storeId ? ' AND i.business_id=?' : '');
  const params = storeId ? [businessId, storeId] : [businessId];
  const [[count]] = await db.execute(
    `SELECT COUNT(*) AS n FROM order_items i JOIN orders o ON o.business_id=i.business_id AND o.id=i.order_id
      WHERE i.source_business_id=? AND i.business_id<>i.source_business_id${open}`,
    params,
  );
  const [rows] = await db.execute(
    `${SUPPLIED}${open} ORDER BY o.created_at DESC, i.id DESC LIMIT ? OFFSET ?`,
    [...params, String(pageSize), String((page - 1) * pageSize)],
  );
  return { rows, total: Number(count.n) };
}
export async function findSuppliedLine(db, businessId, itemId) {
  const [rows] = await db.execute(`${SUPPLIED} AND i.id=?`, [businessId, itemId]);
  return rows[0] ?? null;
}

export async function setLinePacked(conn, itemId, packed) {
  await conn.execute(
    'UPDATE order_items SET packed_at=CASE WHEN ? THEN clock_timestamp() END WHERE id=?',
    [Boolean(packed), itemId],
  );
}
