import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import { withTransaction } from '../../db/pool.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import * as repo from './operations.repository.js';

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
function cents(value = '0') {
  const [whole = '0', fraction = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2));
}
function decimal(value) {
  const n = BigInt(value);
  return `${n / 100n}.${String(n % 100n).padStart(2, '0')}`;
}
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
    expenseDate: String(row.expense_date).slice(0, 10),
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
    subtotal: row.subtotal,
    discount: row.discount,
    deliveryFee: row.delivery_fee,
    total: row.total,
    currency: row.currency,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    items: items.map((r) => ({
      id: String(r.id),
      productId: String(r.product_id),
      productName: r.product_name,
      quantity: Number(r.quantity),
      unitPrice: r.unit_price,
      lineTotal: r.line_total,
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
export async function createOrder(db, m, actor, input) {
  return withTransaction(db, async (conn) => {
    if (!(await repo.lockCustomer(conn, m.businessId, input.customerId))) throw notFound();
    if (input.requestKey) {
      const existing = await repo.findOrderByRequest(conn, m.businessId, input.requestKey);
      if (existing) {
        const items = await repo.listOrderItems(conn, m.businessId, String(existing.id));
        return order(existing, items);
      }
    }
    const quantities = new Map();
    for (const item of input.items)
      quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
    const lines = [];
    let subtotal = 0n;
    for (const productId of [...quantities.keys()].sort((a, b) =>
      BigInt(a) < BigInt(b) ? -1 : 1,
    )) {
      const row = await repo.lockProduct(conn, m.businessId, productId);
      if (!row) throw notFound();
      const quantity = quantities.get(productId);
      const stock = Number(row.stock_qty);
      if (quantity > stock)
        throw new AppError(409, 'INSUFFICIENT_STOCK', `Not enough stock for ${row.name}.`);
      const unit = cents(row.price);
      const line = unit * BigInt(quantity);
      subtotal += line;
      lines.push({
        productId,
        productName: row.name,
        quantity,
        unitPrice: decimal(unit),
        lineTotal: decimal(line),
        stock: stock - quantity,
      });
    }
    const discount = cents(input.discount ?? '0'),
      delivery = cents(input.deliveryFee ?? '0'),
      total = subtotal - discount + delivery;
    if (total < 0n)
      throw new AppError(400, 'INVALID_TOTAL', 'Discount cannot exceed the order subtotal.');
    const orderNumber = `NX-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
    const id = await repo.insertOrder(conn, {
      businessId: m.businessId,
      customerId: input.customerId,
      orderNumber,
      subtotal: decimal(subtotal),
      discount: decimal(discount),
      deliveryFee: decimal(delivery),
      total: decimal(total),
      paymentMethod: input.paymentMethod ?? 'COD',
      requestKey: input.requestKey,
    });
    for (const line of lines) {
      await repo.insertOrderItem(conn, {
        businessId: m.businessId,
        orderId: id,
        productId: line.productId,
        productName: line.productName,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
      });
      await repo.adjustProductStock(conn, m.businessId, line.productId, -line.quantity);
      await repo.insertMovement(conn, {
        businessId: m.businessId,
        productId: line.productId,
        deltaQty: -line.quantity,
        reason: `Order ${orderNumber}`,
        actorUserId: actor.userId,
        orderId: id,
      });
    }
    await insertAuditLog(conn, {
      action: 'order.created',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { orderNumber, total: decimal(total) },
    });
    const row = await repo.findOrder(conn, m.businessId, id);
    const items = await repo.listOrderItems(conn, m.businessId, id);
    return order(row, items);
  });
}
export async function getOrder(db, m, id) {
  const row = await repo.findOrder(db, m.businessId, id);
  if (!row) throw notFound();
  return order(row, await repo.listOrderItems(db, m.businessId, id));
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
export async function changeOrderStatus(db, m, actor, id, status) {
  await withTransaction(db, async (conn) => {
    const row = await repo.lockOrder(conn, m.businessId, id);
    if (!row) throw notFound();
    if (row.status === status) return;
    if (!allowed[row.status]?.has(status))
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot change ${row.status} to ${status}.`,
      );
    await repo.updateOrderStatus(conn, m.businessId, id, status);
    if (status === 'cancelled' || status === 'returned') {
      const items = await repo.listOrderItems(conn, m.businessId, id);
      for (const item of items) {
        await repo.adjustProductStock(
          conn,
          m.businessId,
          String(item.product_id),
          Number(item.quantity),
        );
        await repo.insertMovement(conn, {
          businessId: m.businessId,
          productId: String(item.product_id),
          deltaQty: Number(item.quantity),
          reason: status === 'cancelled' ? 'Cancelled order' : 'Returned order',
          actorUserId: actor.userId,
          orderId: id,
        });
      }
    }
    await insertAuditLog(conn, {
      action: 'order.status_changed',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { from: row.status, to: status },
    });
  });
  return getOrder(db, m, id);
}
export async function changePaymentStatus(db, m, actor, id, paymentStatus) {
  await withTransaction(db, async (conn) => {
    if (!(await repo.lockOrder(conn, m.businessId, id))) throw notFound();
    await repo.updatePaymentStatus(conn, m.businessId, id, paymentStatus);
    await insertAuditLog(conn, {
      action: 'order.payment_status_changed',
      resourceType: 'order',
      resourceId: id,
      businessId: m.businessId,
      actorUserId: actor.userId,
      requestId: actor.requestId,
      metadata: { paymentStatus },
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

export async function getAnalytics(db, m) {
  const [paid] = await db.execute(
    `SELECT COALESCE(SUM(total),0) revenue,COUNT(*) orders FROM orders
 WHERE business_id=? AND status NOT IN ('cancelled','returned') AND payment_status IN ('paid','cod')`,
    [m.businessId],
  );
  const [expenseRows] = await db.execute(
    `SELECT COALESCE(SUM(amount),0) total FROM expenses WHERE business_id=?`,
    [m.businessId],
  );
  const [products] = await db.execute(
    `SELECT p.id,p.name,p.stock_qty,COALESCE(SUM(oi.quantity),0) sold FROM products p
 LEFT JOIN order_items oi ON oi.business_id=p.business_id AND oi.product_id=p.id
 WHERE p.business_id=? GROUP BY p.id,p.name,p.stock_qty ORDER BY sold DESC LIMIT 5`,
    [m.businessId],
  );
  const [customers] = await db.execute('SELECT COUNT(*) count FROM customers WHERE business_id=?', [
    m.businessId,
  ]);
  return {
    revenue: paid[0].revenue,
    orders: Number(paid[0].orders),
    expenses: expenseRows[0].total,
    customers: Number(customers[0].count),
    topProducts: products.map((r) => ({
      id: String(r.id),
      name: r.name,
      stockQty: Number(r.stock_qty),
      sold: Number(r.sold),
    })),
  };
}
