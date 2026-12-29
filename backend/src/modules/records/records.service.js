import { AppError } from '../../shared/errors.js';
import { createXlsx } from '../../shared/xlsx.js';
import { insertAuditLog } from '../audit/audit.repository.js';
import { cents, decimal } from '../operations/orderPlacement.js';
import { defaultRange } from '../operations/operations.service.js';
import { damagedItems } from './defects.js';
import * as repo from './records.repository.js';

/**
 * The owner's records: who registered, who cancelled, what sold and what came back damaged, on
 * screen and as Excel files. Reading only; the one thing written is the audit entry of a download.
 */

/** Most rows in one file. A larger one is refused, never cut short without saying so. */
export const MAX_EXPORT_ROWS = 50_000;
const LIMIT = MAX_EXPORT_ROWS + 1;

const iso = (date) => date?.toISOString() ?? null;
const rangeOf = ({ from, to }) => (from && to ? { from, to } : defaultRange());
const page = (items, total, query) => ({
  items,
  total: Number(total),
  page: query.page,
  pageSize: query.pageSize,
});

export async function listAccounts(db, m, query) {
  const { rows, total } = await repo.listAccounts(db, m.businessId, query);
  return page(
    rows.map((r) => ({
      id: String(r.id),
      name: r.name,
      email: r.email,
      phone: r.phone,
      status: r.status,
      emailConfirmed: r.email_verified_at !== null,
      registeredAt: iso(r.created_at),
      lastSignInAt: iso(r.last_login_at),
      orders: Number(r.orders),
      cancelledOrders: Number(r.cancelled),
    })),
    total,
    query,
  );
}

export async function listCancellations(db, m, query) {
  const { rows, summary } = await repo.listCancellations(db, m.businessId, query);
  const mixed = Boolean(Number(summary.mixed));
  return {
    summary: {
      orders: Number(summary.orders),
      askedByCustomer: Number(summary.asked),
      value: mixed ? null : String(summary.lost),
      currency: summary.currency,
    },
    ...page(
      rows.map((r) => ({
        customerId: String(r.id),
        name: r.name,
        phone: r.phone,
        email: r.email,
        orders: Number(r.orders),
        cancelled: Number(r.cancelled),
        askedByCustomer: Number(r.asked),
        lastReason: r.reason,
        value: Number(r.currencies) > 1 ? null : r.lost,
        currency: r.currency,
        lastCancelledAt: iso(r.last_cancelled_at),
      })),
      summary.customers,
      query,
    ),
  };
}

export async function listSoldProducts(db, m, query) {
  const range = rangeOf(query);
  const { rows, summary } = await repo.listSoldProducts(db, m.businessId, { ...query, ...range });
  return {
    range,
    summary: {
      units: Number(summary.units),
      value: summary.value,
      currency: summary.currency,
    },
    ...page(
      rows.map((r) => ({
        productId: String(r.product_id),
        name: r.name,
        sku: r.sku,
        category: r.category,
        units: Number(r.units) - Number(r.returned),
        returned: Number(r.returned),
        orders: Number(r.orders),
        value: r.value,
        currency: r.currency,
        lastSoldAt: iso(r.last_sold_at),
      })),
      summary.products,
      query,
    ),
  };
}

const valueOf = (line, units) => decimal(cents(line.unit_price) * BigInt(units));

/** Every defective item of the period, newest first, from all three places it can be recorded. */
async function defects(db, businessId, range) {
  const [orderIds, reported, stock] = await Promise.all([
    repo.damagedReturnOrders(db, businessId, range, LIMIT),
    repo.reportedDamage(db, businessId, range, LIMIT),
    repo.damagedStock(db, businessId, range, LIMIT),
  ]);
  const start = Date.parse(`${range.from}T00:00:00+06:00`);
  const end = Date.parse(`${range.to}T00:00:00+06:00`) + 86_400_000;
  const items = [
    ...reported.map((r) => ({
      id: `reported-${r.id}-${r.product_id}-${r.order_id}`,
      state: 'reported',
      at: r.created_at,
      line: r,
      units: Number(r.quantity),
      note: r.note,
      restocked: null,
    })),
    ...stock.map((r) => ({
      id: `stock-${r.id}`,
      state: 'stock',
      at: r.created_at,
      line: r,
      units: Number(r.quantity),
      note: r.reason,
      restocked: null,
    })),
  ];
  if (orderIds.length > 0) {
    const [events, lines] = await Promise.all([
      repo.returnEvents(db, businessId, orderIds),
      repo.orderLines(db, businessId, orderIds),
    ]);
    const byOrder = (rows) => Map.groupBy(rows, (r) => String(r.order_id));
    const eventsOf = byOrder(events);
    const linesOf = byOrder(lines);
    for (const id of orderIds) {
      const own = linesOf.get(id) ?? [];
      for (const { event, line, units, note } of damagedItems(eventsOf.get(id) ?? [], own)) {
        // An older or newer return on the same order belongs to another period.
        if (event.created_at.getTime() < start || event.created_at.getTime() >= end) continue;
        items.push({
          id: `returned-${event.id}-${line?.id ?? 'other'}`,
          state: 'returned',
          at: event.created_at,
          line: line ?? { ...own[0], product_id: null, product_name: null, product_sku: null },
          units,
          note,
          restocked: Boolean(Number(event.restocked)),
        });
      }
    }
  }
  return items
    .sort((a, b) => b.at - a.at)
    .map(({ line, ...item }) => ({
      ...item,
      productId: line.product_id === null ? null : String(line.product_id),
      name: line.product_name ?? 'Other items on this order',
      sku: line.product_sku,
      orderId: line.order_id ? String(line.order_id) : null,
      orderNumber: line.order_number ?? null,
      customerName: line.customer_name ?? null,
      value: line.order_id && line.product_id ? valueOf(line, item.units) : null,
      currency: line.currency ?? null,
    }));
}

export async function listDefects(db, m, query) {
  const range = rangeOf(query);
  const all = await defects(db, m.businessId, range);
  const start = (query.page - 1) * query.pageSize;
  return {
    range,
    summary: {
      units: all.reduce((n, d) => n + d.units, 0),
      returned: all.filter((d) => d.state === 'returned').reduce((n, d) => n + d.units, 0),
      reported: all.filter((d) => d.state === 'reported').reduce((n, d) => n + d.units, 0),
      stock: all.filter((d) => d.state === 'stock').reduce((n, d) => n + d.units, 0),
    },
    ...page(
      all.slice(start, start + query.pageSize).map((d) => ({ ...d, at: iso(d.at) })),
      all.length,
      query,
    ),
  };
}

// ---- Downloads ---------------------------------------------------------------------------------

const REASONS = {
  changed_mind: 'Changed their mind',
  ordered_by_mistake: 'Ordered by mistake',
  too_slow: 'Delivery takes too long',
  found_elsewhere: 'Found it elsewhere',
  other: 'Something else',
};
const SOURCES = {
  manual: 'Added by staff',
  storefront: 'Online store',
  external: 'Connected store',
};
const DEFECT_STATES = {
  returned: 'Came back',
  reported: 'Reported by customer, not back yet',
  stock: 'Removed from stock',
};
const words = (value) =>
  value && value.charAt(0).toUpperCase() + value.slice(1).replace(/[-_]/g, ' ');
const options = (value) => {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  return parsed && Object.values(parsed).join(' / ');
};
const text = (header, width, value) => ({ header, width, value });
const date = (header, value) => ({ header, width: 18, type: 'date', value });
const number = (header, value) => ({ header, width: 12, type: 'number', value });
const money = (header, value) => ({ header, width: 14, type: 'money', value });

/**
 * One entry for each file. `dated` files cover a period; the others hold everything.
 * @type {Record<string, { sheet: string, dated?: boolean, load: Function, columns: object[] }>}
 */
const EXPORTS = {
  accounts: {
    sheet: 'Registered accounts',
    load: (db, id) => repo.accountRows(db, id, LIMIT),
    columns: [
      text('Name', 26, (r) => r.name),
      text('Email', 32, (r) => r.email),
      text('Phone', 18, (r) => r.phone),
      date('Registered', (r) => r.created_at),
      text('Email confirmed', 16, (r) => (r.email_verified_at ? 'Yes' : 'No')),
      date('Last sign-in', (r) => r.last_login_at),
      number('Orders', (r) => r.orders),
      number('Cancelled', (r) => r.cancelled),
      text('Account', 12, (r) => words(r.status)),
    ],
  },
  customers: {
    sheet: 'Customers',
    load: (db, id) => repo.customerRows(db, id, LIMIT),
    columns: [
      text('Name', 26, (r) => r.name),
      text('Phone', 18, (r) => r.phone),
      text('Email', 32, (r) => r.email),
      text('City', 16, (r) => r.city),
      text('Area', 18, (r) => r.area),
      text('Segment', 12, (r) => words(r.status)),
      number('Orders', (r) => r.orders),
      number('Cancelled', (r) => r.cancelled),
      money('Order value', (r) => r.value),
      date('Last order', (r) => r.last_order_at),
      date('Added', (r) => r.created_at),
      text('Notes', 40, (r) => r.notes),
    ],
  },
  cancellations: {
    sheet: 'Cancelled orders',
    load: (db, id) => repo.cancelledOrderRows(db, id, LIMIT),
    columns: [
      date('Cancelled', (r) => r.cancelled_at),
      text('Order', 20, (r) => r.order_number),
      text('Customer', 26, (r) => r.name),
      text('Phone', 18, (r) => r.phone),
      text('Email', 32, (r) => r.email),
      text('City', 16, (r) => r.city),
      text('Area', 18, (r) => r.area),
      text('Asked by', 14, (r) => (Number(r.asked) ? 'Customer' : 'Store')),
      text('Reason', 24, (r) => REASONS[r.reason] ?? r.reason),
      text("Customer's note", 36, (r) => r.customer_note),
      text('Staff note', 36, (r) => r.staff_note),
      money('Order total', (r) => r.total),
      text('Currency', 10, (r) => r.currency),
      text('Placed through', 16, (r) => SOURCES[r.source] ?? r.source),
      date('Placed', (r) => r.created_at),
      number('Cancelled by this customer', (r) => r.customer_cancelled),
    ],
  },
  products: {
    sheet: 'Products',
    load: (db, id) => repo.productRows(db, id, LIMIT),
    columns: [
      text('Product', 34, (r) => r.name),
      text('SKU', 18, (r) => r.sku),
      text('Category', 18, (r) => r.category),
      money('Price', (r) => r.price),
      money('Cost', (r) => r.cost),
      number('In stock', (r) => r.stock_qty),
      number('Low stock at', (r) => r.low_stock_at),
      text('Status', 12, (r) => words(r.status)),
      date('Added', (r) => r.created_at),
      date('Last changed', (r) => r.updated_at),
      text('Description', 50, (r) => r.description),
    ],
  },
  'sold-products': {
    sheet: 'Sold products',
    dated: true,
    load: (db, id, range) => repo.soldProductRows(db, id, range, LIMIT),
    columns: [
      text('Product', 34, (r) => r.name),
      text('SKU', 18, (r) => r.sku),
      text('Category', 18, (r) => r.category),
      number('Units sold', (r) => Number(r.units) - Number(r.returned)),
      number('Returned', (r) => r.returned),
      number('Orders', (r) => r.orders),
      money('Sales value', (r) => r.value),
      text('Currency', 10, (r) => r.currency),
      date('Last sold', (r) => r.last_sold_at),
    ],
  },
  sales: {
    sheet: 'Every sale',
    dated: true,
    load: (db, id, range) => repo.saleRows(db, id, range, LIMIT),
    columns: [
      date('Ordered', (r) => r.created_at),
      text('Order', 20, (r) => r.order_number),
      text('Customer', 26, (r) => r.customer_name),
      text('Product', 34, (r) => r.product_name),
      text('Options', 18, (r) => options(r.variant_options)),
      text('SKU', 18, (r) => r.product_sku),
      text('Category', 18, (r) => r.category),
      number('Ordered units', (r) => r.quantity),
      number('Returned', (r) => r.returned_quantity),
      money('Unit price', (r) => r.unit_price),
      money('Discount', (r) => r.discount),
      money('Sales value', (r) => r.value),
      text('Currency', 10, (r) => r.currency),
      text('Order status', 14, (r) => words(r.status)),
      text('Payment', 14, (r) => (r.payment_status === 'cod' ? 'COD' : words(r.payment_status))),
      text('Placed through', 16, (r) => SOURCES[r.source] ?? r.source),
    ],
  },
  defects: {
    sheet: 'Defective products',
    dated: true,
    load: (db, id, range) => defects(db, id, range),
    columns: [
      date('Date', (r) => r.at),
      text('Product', 34, (r) => r.name),
      text('SKU', 18, (r) => r.sku),
      number('Units', (r) => r.units),
      text('Recorded as', 32, (r) => DEFECT_STATES[r.state]),
      text('Back in stock', 14, (r) => (r.restocked === null ? null : r.restocked ? 'Yes' : 'No')),
      text('Order', 20, (r) => r.orderNumber),
      text('Customer', 26, (r) => r.customerName),
      money('Price of these units', (r) => r.value),
      text('Currency', 10, (r) => r.currency),
      text('Note', 44, (r) => r.note),
    ],
  },
};
export const EXPORT_KINDS = Object.keys(EXPORTS);

/** Builds one file and records who took it. The audit entry holds counts, never the rows. */
export async function exportFile(db, m, actor, kind, query) {
  const { sheet, columns, dated, load } = EXPORTS[kind];
  const range = dated ? rangeOf(query) : {};
  const rows = await load(db, m.businessId, range);
  if (rows.length > MAX_EXPORT_ROWS)
    throw new AppError(
      409,
      'EXPORT_TOO_LARGE',
      dated
        ? 'This period has too many rows for one file. Choose a shorter period.'
        : 'There are too many rows for one file.',
    );
  const file = await createXlsx({
    sheet,
    columns,
    rows: rows.map((row) => columns.map((c) => c.value(row))),
  });
  await insertAuditLog(db, {
    action: 'data.exported',
    resourceType: 'export',
    resourceId: kind,
    businessId: m.businessId,
    actorUserId: actor.userId,
    requestId: actor.requestId,
    metadata: { kind, rows: rows.length, ...range },
  });
  return file;
}
