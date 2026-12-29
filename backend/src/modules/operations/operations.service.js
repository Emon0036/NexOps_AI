import { AppError } from '../../shared/errors.js';
import { withTransaction } from '../../db/pool.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import * as repo from './operations.repository.js';
import * as report from '../ai/copilot.repository.js';
import { hasCapability } from '../../shared/security/permissions.js';
import * as redemptions from '../promotions/redemptions.repository.js';
import { cents, decimal, hashRequest, mergeItems, placeOrder } from './orderPlacement.js';
import { NOTIFIED_STATUSES } from './notifications.service.js';
import { enqueue } from './notifications.repository.js';
import {
  countActiveRequests,
  findActiveRequest,
  listRequests,
  requestShape,
  settleRequest,
} from './orderRequests.repository.js';
import { lineSource, restoreLine } from './stockLedger.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
function product(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name,
    sku: row.sku,
    category: row.category,
    description: row.description,
    price: row.price,
    cost: row.cost,
    stockQty: Number(row.stock_qty),
    lowStockAt: Number(row.low_stock_at),
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
function customer(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    name: row.name,
    phone: row.phone,
    email: row.email,
    city: row.city,
    area: row.area,
    notes: row.notes,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
function expense(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    amount: row.amount,
    category: row.category,
    expenseDate: row.expense_date.toISOString().slice(0, 10),
    note: row.note,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
function order(row, items = []) {
  if (!row) return null;
  return {
    id: String(row.id),
    orderNumber: row.order_number,
    customerId: String(row.customer_id),
    customerName: row.customer_name ?? null,
    status: row.status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    source: row.source ?? 'manual',
    subtotal: row.subtotal,
    discount: row.discount,
    deliveryFee: row.delivery_fee,
    total: row.total,
    currency: row.currency,
    // What the buyer entered at checkout (storefront orders); null for manual orders.
    shipping: row.shipping_name
      ? {
          name: row.shipping_name,
          phone: row.shipping_phone,
          email: row.shipping_email,
          address: row.shipping_address,
          city: row.shipping_city,
          area: row.shipping_area,
        }
      : null,
    deliveryLabel: row.delivery_label ?? null,
    deliveryKind: row.delivery_kind ?? null,
    // The Page link the shopping session came from: marketing information, not where stock is.
    referral: row.referral_name ?? null,
    signedIn: Boolean(row.customer_account_id),
    customerNote: row.customer_note ?? null,
    courierName: row.courier_name ?? null,
    trackingCode: row.tracking_code ?? null,
    refundedAmount: row.refunded_amount,
    openRequest: row.open_request ?? null,
    paidAt: row.paid_at ? row.paid_at.toISOString() : null,
    refundedAt: row.refunded_at ? row.refunded_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    items: items.map((r) => ({
      id: String(r.id),
      productId: String(r.product_id),
      productName: r.product_name,
      productSku: r.product_sku ?? null,
      quantity: Number(r.quantity),
      unitPrice: r.unit_price,
      lineTotal: r.line_total,
      discount: r.discount,
      options:
        typeof r.variant_options === 'string'
          ? JSON.parse(r.variant_options)
          : (r.variant_options ?? null),
      returnedQuantity: Number(r.returned_quantity),
      packedAt: r.packed_at ? r.packed_at.toISOString() : null,
      // Set when another business of the owner stocks this line.
      stockOwner: lineSource(r) === String(r.business_id) ? null : r.source_name,
    })),
  };
}

export async function listProducts(db, m, query) {
  const r = await repo.listProducts(db, m.businessId, query);
  return { ...r, items: r.items.map(product) };
}
export async function createProduct(db, m, actor, input) {
  const id = await withTransaction(db, async (conn) => {
    try {
      const id = await repo.insertProduct(conn, m.businessId, input);
      await insertAuditLog(conn, {
        action: 'product.created',
        resourceType: 'product',
        resourceId: id,
        businessId: m.businessId,
        actorUserId: actor.userId,
        requestId: actor.requestId,
        metadata: { sku: input.sku },
      });
      return id;
    } catch (e) {
      if (e?.code === 'ER_DUP_ENTRY')
        throw new AppError(409, 'SKU_EXISTS', 'A product with this SKU already exists.');
      throw e;
    }
  });
  return product(await repo.findProduct(db, m.businessId, id));
}
export async function getProduct(db, m, id) {
  const row = await repo.findProduct(db, m.businessId, id);
  if (!row) throw notFound();
  return product(row);
}
export async function updateProduct(db, m, actor, id, input) {
  await withTransaction(db, async (conn) => {
    const row = await repo.findProduct(conn, m.businessId, id);
    if (!row) throw notFound();
    await repo.updateProduct(conn, m.businessId, id, input);
    await insertAuditLog(conn, {
      action: 'product.updated',
      resourceType: 'product',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { fields: Object.keys(input).join(',') },
    });
  });
  return getProduct(db, m, id);
}

export function listMovements(db, m, query) {
  return repo.listMovements(db, m.businessId, query);
}

export async function listInventory(db, m, query) {
  const r = await repo.listInventory(db, m.businessId, query);
  return {
    ...r,
    items: r.items.map((row) => ({
      product: product(row),
      stockQty: Number(row.stock_qty),
      lowStockAt: Number(row.low_stock_at),
    })),
  };
}
/**
 * Exact, rule-based inventory alerts (no AI): an active product is out of stock at 0 and low at
 * or below its own low-stock level.
 */
export async function listInventoryAlerts(db, m) {
  const { rows, outOfStock, lowStock } = await repo.inventoryAlerts(db, m.businessId);
  return {
    alerts: rows.map((row) => ({
      productId: String(row.id),
      name: row.name,
      sku: row.sku,
      stockQty: Number(row.stock_qty),
      lowStockAt: Number(row.low_stock_at),
      level: Number(row.stock_qty) === 0 ? 'out_of_stock' : 'low_stock',
    })),
    counts: { outOfStock, lowStock },
    limit: repo.MAX_INVENTORY_ALERTS,
  };
}

export async function adjustStock(db, m, actor, input) {
  return withTransaction(db, async (conn) => {
    const row = await repo.lockProduct(conn, m.businessId, input.productId);
    if (!row) throw notFound();
    if (Number(row.stock_qty) + input.deltaQty < 0)
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'The adjustment would make stock negative.');
    await repo.adjustProductStock(conn, m.businessId, input.productId, input.deltaQty);
    await repo.insertMovement(conn, {
      businessId: m.businessId,
      productId: input.productId,
      deltaQty: input.deltaQty,
      reason: input.reason,
      actorUserId: actor.userId,
    });
    await insertAuditLog(conn, {
      action: 'inventory.adjusted',
      resourceType: 'product',
      resourceId: input.productId,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { deltaQty: input.deltaQty },
    });
    return { product: product(await repo.findProduct(conn, m.businessId, input.productId)) };
  });
}

export async function listCustomers(db, m, query) {
  const r = await repo.listCustomers(db, m.businessId, query);
  return { ...r, items: r.items.map(customer) };
}
export async function createCustomer(db, m, actor, input) {
  const id = await withTransaction(db, async (conn) => {
    const id = await repo.insertCustomer(conn, m.businessId, input);
    await insertAuditLog(conn, {
      action: 'customer.created',
      resourceType: 'customer',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
    });
    return id;
  });
  return customer(await repo.findCustomer(db, m.businessId, id));
}
export async function getCustomer(db, m, id) {
  const row = await repo.findCustomer(db, m.businessId, id);
  if (!row) throw notFound();
  return customer(row);
}
export async function updateCustomer(db, m, actor, id, input) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.findCustomer(conn, m.businessId, id))) throw notFound();
    await repo.updateCustomer(conn, m.businessId, id, input);
    await insertAuditLog(conn, {
      action: 'customer.updated',
      resourceType: 'customer',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { fields: Object.keys(input).join(',') },
    });
  });
  return getCustomer(db, m, id);
}

export async function listOrders(db, m, query) {
  const r = await repo.listOrders(db, m.businessId, query);
  return { ...r, items: r.items.map((row) => order(row)) };
}
/** Choices for the order list filters, and how many customer requests wait for an answer. */
export async function getOrderFilters(db, m) {
  const [{ pages, categories, stores }, openRequests] = await Promise.all([
    repo.orderFilterValues(db, m.businessId),
    countActiveRequests(db, m.businessId),
  ]);
  return {
    pages: pages.map((p) => ({
      id: String(p.id),
      name: p.name,
      connected: Boolean(Number(p.connected)),
    })),
    categories,
    stores: stores.map((s) => ({ id: String(s.id), name: s.name })),
    openRequests,
  };
}
export async function createOrder(db, m, actor, input) {
  const items = mergeItems(input.items);
  const discount = cents(input.discount ?? '0');
  const deliveryFee = cents(input.deliveryFee ?? '0');
  const paymentMethod = input.paymentMethod ?? 'COD';
  const { orderId } = await placeOrder(db, {
    businessId: m.businessId,
    actor: { userId: actor.userId, requestId: actor.requestId },
    source: 'manual',
    items,
    discount,
    deliveryFee,
    paymentMethod,
    requestKey: input.requestKey,
    requestHash: hashRequest([
      'manual',
      input.customerId,
      items.map((i) => [i.productId, i.quantity]),
      String(discount),
      String(deliveryFee),
      paymentMethod,
    ]),
    async resolveCustomer(conn) {
      if (!(await repo.lockCustomer(conn, m.businessId, input.customerId))) throw notFound();
      return input.customerId;
    },
  });
  return getOrder(db, m, orderId);
}
export async function getOrder(db, m, id) {
  const row = await repo.findOrder(db, m.businessId, id);
  if (!row) throw notFound();
  const [items, events, promotions, requests] = await Promise.all([
    repo.listOrderItems(db, m.businessId, id),
    repo.listOrderEvents(db, m.businessId, id),
    redemptions.listForOrder(db, m.businessId, id),
    listRequests(db, m.businessId, id),
  ]);
  return {
    ...order(row, items),
    promotions,
    // What the customer asked for on the store; asking alone changes nothing on the order.
    requests: requests.map((r) => ({ ...requestShape(r), decidedBy: r.decided_by ?? null })),
    // Orders recorded before E07 show only their placement and current state.
    timeline: [
      {
        id: 'placed',
        kind: 'placed',
        to: row.source ?? 'manual',
        at: row.created_at.toISOString(),
      },
      ...events.map((e) => ({
        id: String(e.id),
        kind: e.kind,
        from: e.from_value,
        to: e.to_value,
        restocked: e.restocked === null ? null : Boolean(e.restocked),
        note: e.note,
        amount: e.amount ?? null,
        returnReason: e.return_reason ?? null,
        actorName: e.actor_name ?? null,
        at: e.created_at.toISOString(),
      })),
    ],
  };
}
const allowed = {
  pending: new Set(['confirmed', 'cancelled']),
  confirmed: new Set(['processing', 'cancelled']),
  processing: new Set(['shipped', 'cancelled']),
  shipped: new Set(['delivered', 'returned']),
  delivered: new Set(['returned']),
  cancelled: new Set(),
  returned: new Set(),
};
/**
 * Payment states record what staff confirmed happened outside NexOps; nothing here moves money.
 * `cod` is a legacy value treated like `pending`. `void` means nothing will be collected and
 * `refunded` means everything received was given back; part of it is recorded by recordRefund.
 */
const PAYMENT_NEXT = {
  pending: new Set(['paid', 'void']),
  cod: new Set(['paid', 'void']),
  paid: new Set(['refunded']),
  void: new Set(),
  refunded: new Set(),
};
const CLOSED = new Set(['cancelled', 'returned']);
const UNPAID = new Set(['pending', 'cod']);

function event(m, actor, id, fields) {
  return { businessId: m.businessId, orderId: id, actorUserId: actor.userId, ...fields };
}

/**
 * Moves an order along its lifecycle. Cancelling always restocks (items never left); a return
 * restocks only when `restock` is true (default, the pre-E07 behaviour). Closing an order that
 * was never paid voids its payment, so no uncollected money stays "awaiting payment".
 */
export async function changeOrderStatus(db, m, actor, id, status, options) {
  await withTransaction(db, (conn) => applyStatus(conn, m, actor, id, status, options));
  return getOrder(db, m, id);
}

/** The same change inside the caller's transaction. */
export async function applyStatus(
  conn,
  m,
  actor,
  id,
  status,
  { restock = true, returnReason, note } = {},
) {
  const row = await repo.lockOrder(conn, m.businessId, id);
  if (!row) throw notFound();
  if (row.status === status) return;
  if (!allowed[row.status]?.has(status))
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot change ${row.status} to ${status}.`,
    );
  // A cancelled order never happened, so its coupon use is given back; a return keeps it.
  if (status === 'cancelled') await redemptions.release(conn, m.businessId, id);
  const restocked = status === 'cancelled' || (status === 'returned' && restock);
  let returnedUnits = 0;
  if (CLOSED.has(status)) {
    for (const item of inStockOrder(await repo.listOrderItems(conn, m.businessId, id))) {
      // Units returned earlier were already dealt with, so only the rest moves now.
      const rest = Number(item.quantity) - Number(item.returned_quantity);
      if (rest === 0) continue;
      if (restocked)
        await restoreLine(conn, item, rest, {
          reason: status === 'cancelled' ? 'Cancelled order' : 'Returned order',
          actorUserId: actor.userId,
        });
      if (status === 'returned') {
        await repo.setReturnedQuantity(conn, m.businessId, item.id, item.quantity);
        returnedUnits += rest;
      }
    }
  }
  await moveStatus(conn, m, actor, row, status, {
    restocked,
    note,
    ...(status === 'returned' ? { returnReason, returnedUnits } : {}),
  });
}

/** Stored lines in the order every path locks SKUs: stock-owning business, then product. */
const inStockOrder = (items) =>
  [...items].sort(
    (a, b) =>
      Number(BigInt(lineSource(a)) - BigInt(lineSource(b))) ||
      Number(BigInt(a.product_id) - BigInt(b.product_id)),
  );

/** Writes a checked status change with its timeline entry, payment consequence and audit entry. */
async function moveStatus(
  conn,
  m,
  actor,
  row,
  status,
  { restocked, note, returnReason, returnedUnits },
) {
  const id = String(row.id);
  await repo.updateOrderStatus(conn, m.businessId, id, status);
  await repo.insertOrderEvent(
    conn,
    event(m, actor, id, {
      kind: 'status',
      from: row.status,
      to: status,
      restocked: CLOSED.has(status) ? restocked : null,
      note,
      returnReason,
      returnedUnits,
    }),
  );
  if (CLOSED.has(status) && UNPAID.has(row.payment_status)) {
    await repo.recordPayment(conn, m.businessId, id, 'void');
    await repo.insertOrderEvent(
      conn,
      event(m, actor, id, {
        kind: 'payment',
        from: row.payment_status,
        to: 'void',
        note: `Nothing to collect: order ${status}.`,
      }),
    );
  }
  const answered = await settleRequest(conn, m.businessId, id, status, actor.userId);
  if (answered) await enqueue(conn, m.businessId, id, `request:${answered}:declined`);
  if (NOTIFIED_STATUSES.has(status)) await enqueue(conn, m.businessId, id, `status:${status}`);
  await insertAuditLog(conn, {
    action: 'order.status_changed',
    resourceType: 'order',
    resourceId: id,
    businessId: m.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata: { from: row.status, to: status, ...(CLOSED.has(status) ? { restocked } : {}) },
  });
}

/**
 * Records that some units came back. Each line states how many of its units are returned IN
 * TOTAL, so sending the same request twice changes nothing the second time. Units go back to the
 * SKU they were taken from. When every unit is back the order becomes 'returned'. The order total
 * stays as sold: money given back is recorded on its own (recordRefund).
 */
export async function returnItems(db, m, actor, id, input) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.lockOrder(conn, m.businessId, id))) throw notFound();
    const request = await findActiveRequest(conn, m.businessId, id);
    // Otherwise the same items could be recorded here and again on the request.
    if (request?.kind === 'return' && request.status === 'approved')
      throw new AppError(
        409,
        'RETURN_REQUEST_APPROVED',
        "Record these items on the customer's return request.",
      );
    await applyReturn(conn, m, actor, id, input);
  });
  return getOrder(db, m, id);
}

/**
 * The same change inside the caller's transaction.
 * @returns {Promise<boolean>} true when this return brought back the last unit of the order.
 */
export async function applyReturn(
  conn,
  m,
  actor,
  id,
  { items, restock = true, returnReason, note },
) {
  const row = await repo.lockOrder(conn, m.businessId, id);
  if (!row) throw notFound();
  const lines = inStockOrder(await repo.listOrderItems(conn, m.businessId, id));
  const wanted = new Map(items.map((i) => [i.itemId, i.returnedQuantity]));
  if ([...wanted.keys()].some((itemId) => !lines.some((l) => String(l.id) === itemId)))
    throw notFound();
  const changes = lines
    .map((line) => ({
      line,
      total: wanted.get(String(line.id)) ?? Number(line.returned_quantity),
    }))
    .map((c) => ({ ...c, units: c.total - Number(c.line.returned_quantity) }))
    .filter((c) => c.units !== 0);
  if (!changes.length) return false;
  if (!['shipped', 'delivered'].includes(row.status))
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Items of a ${row.status} order cannot be returned.`,
    );
  if (changes.some((c) => c.total > Number(c.line.quantity)))
    throw new AppError(409, 'INVALID_RETURN', 'That is more units than were ordered.');
  if (changes.some((c) => c.units < 0))
    throw new AppError(409, 'INVALID_RETURN', 'A recorded return cannot be undone.');
  for (const { line, units, total } of changes) {
    await repo.setReturnedQuantity(conn, m.businessId, line.id, total);
    line.returned_quantity = total;
    if (restock)
      await restoreLine(conn, line, units, {
        reason: 'Returned items',
        actorUserId: actor.userId,
      });
  }
  const summary = changes.map((c) => `${c.units} × ${c.line.product_name}`).join(', ');
  await repo.insertOrderEvent(
    conn,
    event(m, actor, id, {
      kind: 'return',
      restocked: restock,
      returnReason,
      returnedUnits: changes.reduce((n, c) => n + c.units, 0),
      note: [summary, note].filter(Boolean).join('. ').slice(0, 300),
    }),
  );
  await insertAuditLog(conn, {
    action: 'order.items_returned',
    resourceType: 'order',
    resourceId: id,
    businessId: m.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata: { units: changes.reduce((n, c) => n + c.units, 0), restocked: restock },
  });
  const complete = lines.every((l) => Number(l.returned_quantity) === Number(l.quantity));
  if (complete) await moveStatus(conn, m, actor, row, 'returned', { restocked: restock });
  return complete;
}

/**
 * What a business that supplies stock to another store of its owner may see of those orders:
 * what to pack and how it leaves. Never the buyer, prices or the rest of the basket.
 */
export async function listFulfillment(db, m, { state, storeId, page, pageSize }) {
  const { rows, total } = await repo.listSuppliedLines(db, m.businessId, {
    state,
    storeId,
    page,
    pageSize,
  });
  return { items: rows.map(suppliedLine), total, page, pageSize };
}

const suppliedLine = (r) => ({
  id: String(r.id),
  orderNumber: r.order_number,
  store: r.store_name,
  orderStatus: r.status,
  placedAt: r.created_at.toISOString(),
  delivery: r.delivery_kind,
  sku: r.product_sku,
  name: r.product_name,
  options:
    typeof r.variant_options === 'string' ? JSON.parse(r.variant_options) : r.variant_options,
  quantity: Number(r.quantity),
  returnedQuantity: Number(r.returned_quantity),
  packedAt: r.packed_at ? r.packed_at.toISOString() : null,
});

/** The one field a stock-owning business may change on another store's order. */
export async function setLinePacked(db, m, actor, itemId, packed) {
  await withTransaction(db, async (conn) => {
    const line = await repo.findSuppliedLine(conn, m.businessId, itemId);
    if (!line) throw notFound();
    if (Boolean(line.packed_at) === packed) return;
    // Same first lock as every other change to an order.
    const { status } = await repo.lockOrder(conn, line.business_id, line.order_id);
    if (!['pending', 'confirmed', 'processing'].includes(status))
      throw new AppError(409, 'ORDER_CLOSED', `This order is already ${status}.`);
    await repo.setLinePacked(conn, itemId, packed);
    await insertAuditLog(conn, {
      action: 'order.line_packed',
      resourceType: 'order',
      resourceId: String(line.order_id),
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { packed, sku: line.product_sku },
    });
  });
  return { item: suppliedLine(await repo.findSuppliedLine(db, m.businessId, itemId)) };
}

/** Records a payment fact staff confirmed (cash received, nothing to collect, money returned). */
export async function changePaymentStatus(db, m, actor, id, paymentStatus, { note } = {}) {
  await withTransaction(db, async (conn) => {
    const row = await repo.lockOrder(conn, m.businessId, id);
    if (!row) throw notFound();
    if (row.payment_status === paymentStatus) return;
    if (!PAYMENT_NEXT[row.payment_status]?.has(paymentStatus))
      throw new AppError(
        409,
        'INVALID_PAYMENT_TRANSITION',
        `Cannot change payment from ${row.payment_status} to ${paymentStatus}.`,
      );
    if (paymentStatus === 'paid' && CLOSED.has(row.status))
      throw new AppError(
        409,
        'INVALID_PAYMENT_TRANSITION',
        `A ${row.status} order cannot be marked paid.`,
      );
    if ((paymentStatus === 'void' || paymentStatus === 'refunded') && !CLOSED.has(row.status))
      throw new AppError(
        409,
        'INVALID_PAYMENT_TRANSITION',
        'Cancel the order or mark it returned first.',
      );
    await repo.recordPayment(conn, m.businessId, id, paymentStatus);
    const refunded = paymentStatus === 'refunded';
    await repo.insertOrderEvent(
      conn,
      event(m, actor, id, {
        kind: 'payment',
        from: row.payment_status,
        to: paymentStatus,
        // Only what was still held; parts given back earlier have their own entries.
        amount: refunded ? decimal(cents(row.total) - cents(row.refunded_amount)) : null,
        note,
      }),
    );
    if (refunded) await enqueue(conn, m.businessId, id, `refund:${row.total}`);
    await insertAuditLog(conn, {
      action: 'order.payment_status_changed',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { from: row.payment_status, paymentStatus },
    });
  });
  return getOrder(db, m, id);
}

/**
 * Records that part of a payment was given back. `refundedTotal` is everything given back so far,
 * so sending the same request twice records one refund. Nothing here moves money. Giving back the
 * whole amount is the 'refunded' payment state of a cancelled or returned order.
 */
export async function recordRefund(db, m, actor, id, { refundedTotal, note }) {
  await withTransaction(db, async (conn) => {
    const row = await repo.lockOrder(conn, m.businessId, id);
    if (!row) throw notFound();
    const [before, after] = [cents(row.refunded_amount), cents(refundedTotal)];
    if (after === before) return;
    if (row.payment_status !== 'paid' || CLOSED.has(row.status))
      throw new AppError(
        409,
        'INVALID_REFUND',
        'A part refund can be recorded only on a paid order that is not cancelled or returned.',
      );
    if (after < before)
      throw new AppError(409, 'INVALID_REFUND', 'A recorded refund cannot be undone.');
    if (after >= cents(row.total))
      throw new AppError(
        409,
        'INVALID_REFUND',
        'To give back the full amount, cancel or return the order, then record its refund.',
      );
    await repo.setRefundedAmount(conn, m.businessId, id, decimal(after));
    await repo.insertOrderEvent(
      conn,
      event(m, actor, id, {
        kind: 'payment',
        from: 'paid',
        to: 'part_refund',
        amount: decimal(after - before),
        note,
      }),
    );
    await enqueue(conn, m.businessId, id, `refund:${decimal(after)}`);
    await insertAuditLog(conn, {
      action: 'order.refund_recorded',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { amount: decimal(after - before), refundedTotal: decimal(after) },
    });
  });
  return getOrder(db, m, id);
}

/** Manual delivery details (no courier integration). Empty values clear them. */
export async function updateDelivery(db, m, actor, id, input) {
  await withTransaction(db, async (conn) => {
    const row = await repo.lockOrder(conn, m.businessId, id);
    if (!row) throw notFound();
    if (row.status === 'cancelled')
      throw new AppError(409, 'ORDER_CLOSED', 'A cancelled order has no delivery.');
    const next = {
      courierName: input.courierName ?? null,
      trackingCode: input.trackingCode ?? null,
    };
    if (next.courierName === row.courier_name && next.trackingCode === row.tracking_code) return;
    await repo.updateDelivery(conn, m.businessId, id, next);
    await repo.insertOrderEvent(
      conn,
      event(m, actor, id, {
        kind: 'delivery',
        note: [next.courierName, next.trackingCode].filter(Boolean).join(' · ') || 'Cleared',
      }),
    );
    await insertAuditLog(conn, {
      action: 'order.delivery_updated',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { courier: next.courierName, hasTrackingCode: Boolean(next.trackingCode) },
    });
  });
  return getOrder(db, m, id);
}

export async function listExpenses(db, m, query) {
  const r = await repo.listExpenses(db, m.businessId, query);
  return { ...r, items: r.items.map(expense) };
}
export async function createExpense(db, m, actor, input) {
  const id = await withTransaction(db, async (conn) => {
    const id = await repo.insertExpense(conn, m.businessId, input);
    await insertAuditLog(conn, {
      action: 'expense.created',
      resourceType: 'expense',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { category: input.category },
    });
    return id;
  });
  return expense(await repo.findExpense(db, m.businessId, id));
}
export async function updateExpense(db, m, actor, id, input) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.findExpense(conn, m.businessId, id))) throw notFound();
    await repo.updateExpense(conn, m.businessId, id, input);
    await insertAuditLog(conn, {
      action: 'expense.updated',
      resourceType: 'expense',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { fields: Object.keys(input).join(',') },
    });
  });
  return expense(await repo.findExpense(db, m.businessId, id));
}
export async function deleteExpense(db, m, actor, id) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.deleteExpense(conn, m.businessId, id))) throw notFound();
    await insertAuditLog(conn, {
      action: 'expense.deleted',
      resourceType: 'expense',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
    });
  });
}

/** Today's date in the reporting timezone (Asia/Dhaka, UTC+06, see reportRange.js). */
export function reportToday(now = Date.now()) {
  return new Date(now + 6 * 3600000).toISOString().slice(0, 10);
}
export function defaultRange(now = Date.now()) {
  const to = reportToday(now);
  const from = new Date(Date.parse(to) - 29 * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

/**
 * The definitions shown next to every number, so the page never implies more than the data says.
 * Kept in one place so the API, the page and the docs agree.
 */
export const METRIC_DEFINITIONS = Object.freeze({
  placed: 'Every order created in the period, whatever happened to it later.',
  eligible: 'Orders that are not cancelled or returned and whose payment is not void or refunded.',
  orderValue:
    'Stored totals of eligible orders: prices at the time of sale, discount deducted, delivery included.',
  paidRevenue:
    'Eligible orders that staff marked paid, less any part refunds recorded on them. Cash on delivery counts only after it is marked paid.',
  awaitingPayment: 'Eligible orders not yet marked paid, including cash still to be collected.',
  refunded: 'Money staff recorded as given back outside NexOps, in full or in part.',
  cogs: 'Paid units × unit cost saved when the order was placed, including units returned later. Unavailable if any cost is missing or belongs to a supplying business you cannot see costs for.',
  profit: 'Paid revenue − cost of goods − expenses dated in the period. An estimate, not accounts.',
  attribution:
    'Orders count on the day they were placed (Asia/Dhaka), so later payments and returns restate past periods.',
});

export async function getAnalytics(db, m, actor, query = {}) {
  const range = query.from && query.to ? { from: query.from, to: query.to } : defaultRange();
  const currency = await repo.businessCurrency(db, m.businessId);
  const withFinance = hasCapability(m.role, 'finance.read');
  const [outcomes, eligible, finance, sources, buyers, newCustomers, top, [[customerCount]]] =
    await Promise.all([
      repo.orderOutcomes(db, m.businessId, range),
      report.orders(db, m.businessId, range, currency, false),
      report.finance(db, m.businessId, range, currency, actor.userId),
      repo.ordersBySource(db, m.businessId, range),
      report.customers(db, m.businessId, range),
      repo.newCustomers(db, m.businessId, range),
      report.products(db, m.businessId, range),
      db.execute('SELECT COUNT(*) count FROM customers WHERE business_id=?', [m.businessId]),
    ]);
  return {
    range: { ...range, timezone: 'Asia/Dhaka' },
    currency,
    // Legacy fields kept for older clients, now with the paid-only rule.
    revenue: finance.revenue,
    orders: eligible.orders,
    expenses: finance.expenses,
    customers: Number(customerCount.count),
    totals: {
      placed: Number(outcomes.placed),
      eligible: eligible.orders,
      orderValue: eligible.orderValue,
      paidRevenue: finance.revenue,
      paidOrders: finance.paidCount,
      awaitingPayment: { orders: Number(outcomes.awaitingCount), value: outcomes.awaitingValue },
      refunded: { orders: Number(outcomes.refundedCount), value: outcomes.refundedValue },
      cancelled: Number(outcomes.cancelled),
      returned: Number(outcomes.returned),
    },
    finance: withFinance
      ? {
          expenses: finance.expenses,
          cogs: finance.cogs,
          profit: finance.profit,
          costGap: finance.costGap,
        }
      : null,
    bySource: sources.map((r) => ({
      source: r.source,
      placed: Number(r.placed),
      eligible: Number(r.eligible),
      orderValue: r.orderValue,
      paidRevenue: r.paidRevenue,
    })),
    buyers: { ...buyers, newCustomers },
    topProducts: top.map((r) => ({ name: r.name, units: Number(r.units) })),
    definitions: withFinance
      ? METRIC_DEFINITIONS
      : Object.fromEntries(
          Object.entries(METRIC_DEFINITIONS).filter(([k]) => k !== 'cogs' && k !== 'profit'),
        ),
  };
}

/** One customer's order totals; the order list itself comes from GET /orders?customerId=. */
export async function getCustomerHistory(db, m, id) {
  if (!(await repo.findCustomer(db, m.businessId, id))) throw notFound();
  const row = await repo.customerOrderSummary(db, m.businessId, id);
  return {
    summary: {
      orders: Number(row.orders),
      eligibleOrders: Number(row.eligibleOrders),
      eligibleValue: row.eligibleValue,
      paidValue: row.paidValue,
      currency: row.currency,
      firstOrderAt: row.firstOrderAt ? row.firstOrderAt.toISOString() : null,
      lastOrderAt: row.lastOrderAt ? row.lastOrderAt.toISOString() : null,
    },
  };
}

export async function listAudit(db, m, query) {
  const r = await repo.listAuditLogs(db, m.businessId, query);
  return {
    ...r,
    items: r.items.map((row) => ({
      id: String(row.id),
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      metadata: row.safe_metadata ?? null,
      actorName: row.actor_name ?? null,
      at: row.created_at.toISOString(),
    })),
  };
}

/**
 * Erases one customer's personal data (owner only). Refused while an order is still in progress,
 * because the delivery needs the address. Order totals and history stay for the books.
 */
export async function eraseCustomer(db, m, actor, id) {
  const result = await withTransaction(db, async (conn) => {
    // The lock keeps a new order from starting between this check and the erasure.
    if (!(await repo.lockCustomer(conn, m.businessId, id))) throw notFound();
    if ((await repo.countOpenCustomerOrders(conn, m.businessId, id)) > 0)
      throw new AppError(
        409,
        'CUSTOMER_HAS_OPEN_ORDERS',
        'Finish or cancel this customer’s open orders before erasing their details.',
      );
    const counts = await repo.eraseCustomer(conn, m.businessId, id);
    await insertAuditLog(conn, {
      action: 'customer.erased',
      resourceType: 'customer',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: counts,
    });
    return counts;
  });
  return { customer: await getCustomer(db, m, id), erased: result };
}
