import { rolesWith } from '../../shared/security/permissions.js';
import {
  bounds,
  codDueOrder,
  discountedOrder,
  eligibleOrder,
  orderFilter,
  paidOrder,
  receivedAmount,
  refundedOrder,
  returnedUnits,
  unpaidOrder,
} from '../operations/reportRange.js';
import { cents, decimal } from '../operations/orderPlacement.js';

async function one(db, sql, params) {
  const [[row]] = await db.execute(sql, params);
  return row;
}

const FINANCE_ROLES = rolesWith('finance.read');
// Money sums use 0.00, not 0: Postgres would otherwise return '0' instead of '0.00'.
const received = `COALESCE(SUM(CASE WHEN ${paidOrder} THEN ${receivedAmount} ELSE 0.00 END),0.00)`;
const sum = (condition) => `COALESCE(SUM(CASE WHEN ${condition} THEN o.total ELSE 0.00 END),0.00)`;
const JOIN_ITEMS = 'JOIN order_items i ON i.business_id=o.business_id AND i.order_id=o.id';
const SOURCE = 'COALESCE(i.source_business_id,i.business_id)';

// Snapshot costs only. A missing line or a single missing cost invalidates the entire estimate.
// So does a line supplied by another business whose finances this user may not read: showing the
// total would reveal that supplier's cost.
export async function finance(db, id, range, currency, userId) {
  const { where, params } = orderFilter({ ...range, scope: 'paid' }, id);
  const totals = await one(
    db,
    `SELECT COALESCE(SUM(${receivedAmount}),0.00) revenue,
 COUNT(*) AS "paidCount", COUNT(*) FILTER (WHERE o.currency<>?) AS "foreignCount"
 FROM orders o WHERE ${where}`,
    [currency, ...params],
  );
  const cost = await one(
    db,
    `SELECT COALESCE(SUM(i.unit_cost*i.quantity),0.00) cogs,
 COUNT(*) FILTER (WHERE i.unit_cost IS NULL) missing,
 COUNT(*) FILTER (WHERE ${SOURCE}<>o.business_id AND m.user_id IS NULL) restricted,
 COUNT(DISTINCT CASE WHEN i.returned_quantity>0 AND o.refunded_amount=0 THEN o.id END)
   AS "partlyReturned"
 FROM orders o LEFT ${JOIN_ITEMS}
 LEFT JOIN business_members m ON m.business_id=${SOURCE} AND m.user_id=? AND m.status='active'
  AND m.role IN (${FINANCE_ROLES.map(() => '?').join()})
 WHERE ${where}`,
    [userId ?? null, ...FINANCE_ROLES, ...params],
  );
  const { expenses } = await one(
    db,
    'SELECT COALESCE(SUM(amount),0.00) expenses FROM expenses WHERE business_id=? AND expense_date BETWEEN ? AND ?',
    [id, range.from, range.to],
  );
  const mixed = Number(totals.foreignCount) > 0;
  const revenue = mixed ? null : totals.revenue;
  const costGap = mixed
    ? 'currency'
    : Number(cost.restricted)
      ? 'restricted'
      : Number(cost.missing)
        ? 'missing'
        : null;
  const cogs = costGap ? null : cost.cogs;
  const net = cogs === null ? null : cents(revenue) - cents(cogs) - cents(expenses);
  const profit = net === null ? null : net < 0n ? '-' + decimal(-net) : decimal(net);
  return {
    revenue,
    paidCount: Number(totals.paidCount),
    expenses,
    cogs,
    profit,
    costGap,
    partlyReturned: Number(cost.partlyReturned),
  };
}

export async function orders(db, id, range, currency, pending) {
  const { where, params } = orderFilter(
    { ...range, scope: 'eligible', status: pending ? 'pending' : undefined },
    id,
  );
  const row = await one(
    db,
    `SELECT COUNT(*) AS orders, COUNT(*) FILTER (WHERE o.status='pending') pending,
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL
      ELSE COALESCE(SUM(o.total),0.00) END AS "orderValue",
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL
      ELSE ${received} END collected
 FROM orders o WHERE ${where}`,
    [currency, currency, ...params],
  );
  return { ...row, orders: Number(row.orders), pending: Number(row.pending) };
}

/** Money received, money a courier still holds, and money given back: three separate groups. */
export async function payments(db, id, range, currency) {
  const { where, params } = orderFilter(range, id);
  const row = await one(
    db,
    `SELECT COUNT(*) FILTER (WHERE o.currency<>?) AS "foreignCount",
 COUNT(*) FILTER (WHERE ${paidOrder}) AS "paidCount", ${received} collected,
 COUNT(*) FILTER (WHERE ${codDueOrder}) AS "codCount", ${sum(codDueOrder)} AS "codReceivable",
 COUNT(*) FILTER (WHERE ${unpaidOrder} AND o.payment_method<>'COD') AS "otherCount",
 ${sum(unpaidOrder + " AND o.payment_method<>'COD'")} AS "otherUnpaid",
 COUNT(*) FILTER (WHERE ${refundedOrder}) AS "refundedCount",
 COALESCE(SUM(o.refunded_amount),0.00) AS "refundedValue"
 FROM orders o WHERE ${where}`,
    [currency, ...params],
  );
  const amount = (value) => (Number(row.foreignCount) ? null : value);
  return {
    paidCount: Number(row.paidCount),
    collected: amount(row.collected),
    codCount: Number(row.codCount),
    codReceivable: amount(row.codReceivable),
    ...(Number(row.otherCount)
      ? { otherCount: Number(row.otherCount), otherUnpaid: amount(row.otherUnpaid) }
      : {}),
    refundedCount: Number(row.refundedCount),
    refundedValue: amount(row.refundedValue),
  };
}

export async function discounts(db, id, range, currency) {
  const { where, params } = orderFilter({ ...range, scope: 'eligible' }, id);
  const totals = await one(
    db,
    `SELECT COUNT(*) FILTER (WHERE ${discountedOrder}) AS "discountOrders",
 COALESCE(SUM(o.discount),0.00) AS "discountTotal",
 COUNT(*) FILTER (WHERE o.currency<>?) AS "foreignCount"
 FROM orders o WHERE ${where}`,
    [currency, ...params],
  );
  const used = `FROM orders o JOIN promotion_redemptions r ON r.business_id=o.business_id AND r.order_id=o.id
 WHERE ${where}`;
  const offers = await one(
    db,
    `SELECT COALESCE(SUM(CASE WHEN r.kind='free_delivery' THEN 0.00 ELSE r.amount END),0.00)
   AS "fromOffers",
 COALESCE(SUM(CASE WHEN r.kind='free_delivery' THEN r.amount ELSE 0.00 END),0.00)
   AS "freeDelivery" ${used}`,
    params,
  );
  const [rows] = await db.execute(
    `SELECT r.promotion_id id, MAX(r.name) name, MAX(r.code) code, MAX(r.kind) kind,
 COUNT(*) uses, SUM(r.amount) amount ${used}
 GROUP BY r.promotion_id ORDER BY uses DESC, r.promotion_id LIMIT 10`,
    params,
  );
  const mixed = Number(totals.foreignCount) > 0;
  return {
    metrics: {
      discountOrders: Number(totals.discountOrders),
      discountTotal: mixed ? null : totals.discountTotal,
      staffDiscount: mixed ? null : decimal(cents(totals.discountTotal) - cents(offers.fromOffers)),
      freeDelivery: mixed ? null : offers.freeDelivery,
    },
    rows: rows.map((r) => ({
      label: r.name,
      detail: r.code,
      kind: r.kind,
      uses: Number(r.uses),
      amount: mixed ? null : r.amount,
      filter: { scope: 'eligible', promotionId: String(r.id) },
    })),
  };
}

const options = (value) =>
  Object.values((typeof value === 'string' ? JSON.parse(value) : value) ?? {}).join(' / ') || null;

/**
 * Units sold and not returned against units on hand now. A business sees every sale of its own
 * stock, whichever store sold it. For a variant supplied by another business only this store's
 * sales are shown; that supplier's stock level is not this store's to report.
 */
export async function variants(db, id, range) {
  const [start, end] = bounds(range);
  const [own] = await db.execute(
    `SELECT p.id, p.name, p.variant_options, p.stock_qty, COALESCE(s.units,0) sold,
 COALESCE(s.elsewhere,0) elsewhere, SUM(COALESCE(s.units,0)) OVER () AS "totalUnits",
 COUNT(*) FILTER (WHERE COALESCE(s.units,0)=0) OVER () unsold
 FROM products p LEFT JOIN (
  SELECT i.product_id, SUM(i.quantity-i.returned_quantity) units,
   SUM(CASE WHEN i.business_id<>? THEN i.quantity-i.returned_quantity ELSE 0 END) elsewhere
  FROM orders o ${JOIN_ITEMS}
  WHERE (i.source_business_id=? OR (i.source_business_id IS NULL AND i.business_id=?))
   AND o.created_at>=? AND o.created_at<? AND ${eligibleOrder} GROUP BY i.product_id
 ) s ON s.product_id=p.id
 WHERE p.business_id=? AND p.status='active' AND p.variant_options IS NOT NULL
 ORDER BY sold DESC, p.id LIMIT 10`,
    [id, id, id, start, end, id],
  );
  const { where, params } = orderFilter({ ...range, scope: 'eligible' }, id);
  const [supplied] = await db.execute(
    `SELECT i.product_id id, MAX(i.product_name) name, (array_agg(i.variant_options))[1] variant_options,
 SUM(i.quantity-i.returned_quantity) sold FROM orders o ${JOIN_ITEMS}
 WHERE ${where} AND i.source_business_id<>o.business_id AND i.variant_options IS NOT NULL
 GROUP BY i.product_id ORDER BY sold DESC, i.product_id LIMIT 10`,
    params,
  );
  const rows = [
    ...own.map((r) => ({ ...r, onHand: Number(r.stock_qty) })),
    ...supplied.map((r) => ({ ...r, onHand: null, elsewhere: 0 })),
  ].map((r) => {
    const sold = Number(r.sold);
    const base = r.onHand === null ? 0 : sold + r.onHand;
    return {
      label: r.name,
      detail: options(r.variant_options),
      sold,
      elsewhere: Number(r.elsewhere),
      onHand: r.onHand,
      sellThrough: base ? Math.round((sold * 100) / base) : null,
      filter: { scope: 'eligible', productId: String(r.id) },
    };
  });
  return {
    metrics: {
      variantUnits: Number(own[0]?.totalUnits ?? 0),
      unsoldVariants: Number(own[0]?.unsold ?? 0),
    },
    rows: rows.sort((a, b) => b.sold - a.sold).slice(0, 10),
  };
}

/** Units that came back from orders placed in the period, with the reason staff recorded. */
export async function returns(db, id, range) {
  const { where, params } = orderFilter({ ...range, scope: 'returned' }, id);
  const totals = await one(
    db,
    `SELECT COUNT(DISTINCT o.id) AS "returnOrders", COALESCE(SUM(${returnedUnits}),0) units
 FROM orders o ${JOIN_ITEMS} WHERE ${where}`,
    params,
  );
  const [reasons] = await db.execute(
    `SELECT e.return_reason reason, SUM(e.returned_units) units, COUNT(DISTINCT o.id) orders
 FROM orders o JOIN order_events e ON e.business_id=o.business_id AND e.order_id=o.id
 WHERE ${where} AND e.return_reason IS NOT NULL
 GROUP BY e.return_reason ORDER BY units DESC, e.return_reason`,
    params,
  );
  const rows = reasons.map((r) => ({
    reason: r.reason,
    units: Number(r.units),
    orders: Number(r.orders),
    filter: { scope: 'returned', returnReason: r.reason },
  }));
  const units = Number(totals.units);
  const unrecorded = units - rows.reduce((n, r) => n + r.units, 0);
  return {
    metrics: { returnedUnits: units, returnOrders: Number(totals.returnOrders) },
    rows: unrecorded > 0 ? [...rows, { reason: null, units: unrecorded }] : rows,
  };
}

/**
 * Where eligible orders came from. An order has one source and at most one Page, so the rows add
 * up to the order value exactly once. Category lines are a second view of the same sales.
 */
export async function channels(db, id, range, currency) {
  const { where, params } = orderFilter({ ...range, scope: 'eligible' }, id);
  const [rows] = await db.execute(
    `SELECT o.source, o.referral_link_id link, MAX(o.referral_name) name, COUNT(*) orders,
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL ELSE SUM(o.total) END amount,
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL ELSE ${received} END collected
 FROM orders o WHERE ${where} GROUP BY o.source, o.referral_link_id
 ORDER BY orders DESC, o.source, o.referral_link_id`,
    [currency, currency, ...params],
  );
  const [categories] = await db.execute(
    `SELECT p.category label, SUM(i.quantity) units,
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL
      ELSE SUM(i.line_total-i.discount) END amount
 FROM orders o ${JOIN_ITEMS} JOIN products p ON p.business_id=${SOURCE} AND p.id=i.product_id
 WHERE ${where} GROUP BY p.category ORDER BY SUM(i.line_total-i.discount) DESC, p.category LIMIT 10`,
    [currency, ...params],
  );
  return {
    rows: rows.map((r) => ({
      source: r.source,
      label: r.link ? r.name : null,
      page: Boolean(r.link),
      orders: Number(r.orders),
      amount: r.amount,
      collected: r.collected,
      filter: {
        scope: 'eligible',
        source: r.source,
        referral: r.link ? String(r.link) : 'none',
      },
    })),
    categories: categories.map((r) => ({
      label: r.label || null,
      units: Number(r.units),
      amount: r.amount,
    })),
  };
}

/** Exact rule-based alerts over all open orders, whatever their date. */
export async function openOrders(db, id, currency) {
  const pending = { scope: 'eligible', status: 'pending' };
  const uncollected = { scope: 'cod_due', status: 'delivered' };
  const total = async (filter) => {
    const { where, params } = orderFilter(filter, id);
    return one(
      db,
      `SELECT COUNT(*) count,
 CASE WHEN COUNT(*) FILTER (WHERE o.currency<>?) > 0 THEN NULL
      ELSE COALESCE(SUM(o.total),0.00) END amount
 FROM orders o WHERE ${where}`,
      [currency, ...params],
    );
  };
  const [waiting, due] = [await total(pending), await total(uncollected)];
  return [
    { key: 'pending', count: Number(waiting.count), filter: pending },
    { key: 'uncollected', count: Number(due.count), amount: due.amount, filter: uncollected },
  ];
}

export async function customers(db, id, range) {
  const { where, params } = orderFilter({ ...range, scope: 'eligible' }, id);
  const data = await one(
    db,
    `SELECT COUNT(*) buyers, COUNT(*) FILTER (WHERE purchases>1) AS "repeatBuyers"
 FROM (SELECT o.customer_id, COUNT(*) purchases FROM orders o WHERE ${where} GROUP BY o.customer_id) buyers`,
    params,
  );
  return { buyers: Number(data.buyers), repeatBuyers: Number(data.repeatBuyers) };
}

export async function products(db, id, range) {
  const { where, params } = orderFilter({ ...range, scope: 'eligible' }, id);
  const [rows] = await db.execute(
    `SELECT MAX(i.product_name) name, SUM(i.quantity) units
 FROM orders o JOIN order_items i ON i.business_id=o.business_id AND i.order_id=o.id
 WHERE ${where} GROUP BY i.product_id ORDER BY units DESC,i.product_id LIMIT 5`,
    params,
  );
  return rows;
}

export async function movements(db, id, range) {
  return one(
    db,
    `SELECT COALESCE(SUM(GREATEST(delta_qty,0)),0) added,
 COALESCE(SUM(-LEAST(delta_qty,0)),0) removed, COALESCE(SUM(delta_qty),0) AS "netUnits"
 FROM inventory_movements WHERE business_id=? AND created_at>=? AND created_at<?`,
    [id, ...bounds(range)],
  );
}

export async function stock(db, id) {
  const row = await one(
    db,
    `SELECT COUNT(*) FILTER (WHERE stock_qty=0) AS "soldOut",
 COUNT(*) FILTER (WHERE stock_qty BETWEEN 1 AND low_stock_at) low,
 COALESCE(SUM(stock_qty),0) units FROM products WHERE business_id=? AND status='active'`,
    [id],
  );
  return { ...row, soldOut: Number(row.soldOut), low: Number(row.low) };
}

export async function snapshot(db, id) {
  return one(db, 'SELECT currency, clock_timestamp() AS "asOf" FROM businesses WHERE id=?', [id]);
}
