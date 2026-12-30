import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E05 gate: one store with two promoting Pages, direct, manual and connected-store
// orders, offers, returns, a refund and an item supplied by the owner's other business. Every
// figure is checked against hand-worked totals and against the Orders list its link opens.
// Synthetic data; no AI provider is configured.

const DAY = { from: '2025-01-02', to: '2025-01-02' };
const api = (businessId, path) => `/api/v1/businesses/${businessId}${path}`;

let pool;
let app;
const staff = {};
const userIds = {};
const biz = {};
const product = {};
const page = {};
const offer = {};
const orderId = {};
let customerId;

function ok(res, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
}
// Postgres has no insertId; RETURNING id makes the adapter surface it.
const insert = async (sql, params) =>
  String(
    (await pool.execute(/RETURNING/i.test(sql) ? sql : `${sql} RETURNING id`, params))[0].insertId,
  );

async function addUser(name) {
  const client = await browser(app);
  const { user } = ok(
    await client.post('/api/v1/auth/register', {
      name,
      email: uniqueEmail(name),
      password: STRONG_PASSWORD,
    }),
    201,
  );
  staff[name] = client;
  userIds[name] = String(user.id);
}
const join = (businessId, name, role) =>
  pool.execute(
    "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, 'active')",
    [businessId, userIds[name], role],
  );

const addProduct = (businessId, name, { category = null, cost, stock, options = null }) =>
  insert(
    `INSERT INTO products (business_id, name, sku, category, price, cost, stock_qty, status, variant_options)
     VALUES (?, ?, ?, ?, 1000, ?, ?, 'active', ?)`,
    [
      businessId,
      name,
      name.toUpperCase(),
      category,
      cost,
      stock,
      options && JSON.stringify(options),
    ],
  );

async function addPage(name, ref, externalId) {
  const channel = await insert(
    `INSERT INTO channels (business_id, platform, external_account_id, display_name,
        token_ciphertext, token_nonce, token_auth_tag)
     VALUES (?, 'facebook_messenger', ?, ?, ?, ?, ?)`,
    [biz.shop, externalId, name, Buffer.from('x'), Buffer.alloc(12), Buffer.alloc(16)],
  );
  return insert(
    `INSERT INTO store_page_links (store_business_id, channel_business_id, channel_id, ref_slug,
        linked_by_user_id, rights_verified_at, rights_expires_at)
     VALUES (?, ?, ?, ?, ?, clock_timestamp(), clock_timestamp() + INTERVAL '30 days')`,
    [biz.shop, biz.shop, channel, ref, userIds.owner],
  );
}

async function addOrder(key, o) {
  const subtotal = o.unit * o.quantity;
  orderId[key] = await insert(
    `INSERT INTO orders (business_id, customer_id, order_number, status, payment_status,
        payment_method, source, subtotal, discount, delivery_fee, total, referral_link_id,
        referral_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      biz.shop,
      customerId,
      `CR-${key}`,
      o.status,
      o.payment,
      o.method ?? 'COD',
      o.source ?? 'storefront',
      subtotal,
      o.discount ?? 0,
      o.delivery ?? 0,
      subtotal - (o.discount ?? 0) + (o.delivery ?? 0),
      o.page ? page[o.page] : null,
      o.page ? `Page ${o.page}` : null,
      `${o.day ?? DAY.from} 08:00:00`,
    ],
  );
  await insert(
    `INSERT INTO order_items (business_id, order_id, product_id, product_name, quantity, unit_price,
        unit_cost, line_total, source_business_id, variant_options, discount)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      biz.shop,
      orderId[key],
      product[o.item],
      o.item,
      o.quantity,
      o.unit,
      o.cost ?? null,
      subtotal,
      o.source_business ?? biz.shop,
      o.options ? JSON.stringify(o.options) : null,
      o.lineDiscount ?? 0,
    ],
  );
}
const redeem = (key, name, kind, amount, released = null) =>
  insert(
    `INSERT INTO promotion_redemptions (business_id, promotion_id, order_id, name, code, kind, amount, released_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [biz.shop, offer[name], orderId[key], name, name.toUpperCase(), kind, amount, released],
  );

const ask = async (who, question, { businessId = biz.shop, ...range } = DAY) =>
  staff[who].post(api(businessId, '/ai/copilot'), { question, ...range });
const answer = async (...args) => ok(await ask(...args));
/** The Orders list a report row links to. */
const listed = async (filter, range = DAY) =>
  ok(
    await staff.owner.get(api(biz.shop, `/orders?${new URLSearchParams({ ...range, ...filter })}`)),
  );

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, { overrides: { AI_PROVIDER: '' } }));
  for (const name of ['owner', 'manager', 'agent', 'outsider']) await addUser(name);
  for (const [key, who] of [
    ['shop', 'owner'],
    ['supplier', 'owner'],
    ['other', 'outsider'],
  ])
    biz[key] = ok(await staff[who].post('/api/v1/businesses', { name: key }), 201).business.id;
  // Neither works for the supplying business.
  await join(biz.shop, 'manager', 'manager');
  await join(biz.shop, 'agent', 'agent');

  product.medium = await addProduct(biz.shop, 'medium', {
    category: 'Apparel',
    cost: 500,
    stock: 6,
    options: { Size: 'M', Color: 'Black' },
  });
  product.large = await addProduct(biz.shop, 'large', {
    category: 'Apparel',
    cost: 500,
    stock: 10,
    options: { Size: 'L', Color: 'Black' },
  });
  product.plain = await addProduct(biz.shop, 'plain', { cost: 100, stock: 9 });
  product.scent = await addProduct(biz.supplier, 'scent', {
    category: 'Fragrance',
    cost: 333,
    stock: 4,
    options: { Size: '50 ml' },
  });
  page.A = await addPage('Page A', 'page-a', '910001');
  page.B = await addPage('Page B', 'page-b', '910002');
  for (const [name, kind] of [
    ['save', 'fixed'],
    ['ship', 'free_delivery'],
  ])
    offer[name] = await insert(
      `INSERT INTO promotions (business_id, name, kind, amount, scope, status) VALUES (?, ?, ?, ?, 'store', 'draft')`,
      [biz.shop, name, kind, kind === 'fixed' ? 200 : null],
    );
  customerId = await insert("INSERT INTO customers (business_id, name) VALUES (?, 'Buyer')", [
    biz.shop,
  ]);

  const medium = { item: 'medium', unit: 1000, cost: 500 };
  const scent = {
    item: 'scent',
    unit: 900,
    cost: 333,
    source_business: biz.supplier,
    options: { Size: '50 ml' },
  };
  const done = { status: 'delivered', payment: 'paid' };
  await addOrder('pageA', {
    ...medium,
    ...done,
    quantity: 2,
    page: 'A',
    discount: 200,
    lineDiscount: 200,
    delivery: 80,
  });
  await redeem('pageA', 'save', 'fixed', 200);
  await addOrder('pageB', {
    ...scent,
    status: 'delivered',
    payment: 'pending',
    quantity: 1,
    page: 'B',
  });
  await redeem('pageB', 'ship', 'free_delivery', 80);
  await addOrder('direct', {
    ...medium,
    status: 'pending',
    payment: 'cod',
    quantity: 1,
    delivery: 80,
  });
  await addOrder('manual', { ...medium, ...done, quantity: 3, source: 'manual', discount: 300 });
  await addOrder('external', {
    item: 'plain',
    unit: 500,
    cost: 100,
    quantity: 1,
    status: 'confirmed',
    payment: 'pending',
    source: 'external',
    method: 'Bank transfer',
  });
  await addOrder('refunded', { ...medium, ...done, quantity: 1, page: 'A' });
  await addOrder('cancelled', {
    ...medium,
    status: 'cancelled',
    payment: 'void',
    quantity: 1,
    page: 'B',
  });
  await redeem('cancelled', 'save', 'fixed', 200, '2025-01-02 09:00:00');
  // Returned before reasons and per-line units were recorded.
  await addOrder('oldReturn', { ...medium, status: 'returned', payment: 'void', quantity: 2 });
  await addOrder('supplied', { ...scent, ...done, quantity: 1, day: '2025-01-03' });
  await addOrder('noCost', { ...medium, ...done, quantity: 1, cost: null, day: '2025-01-04' });

  // Returns go through the real endpoints.
  const { order } = ok(await staff.owner.get(api(biz.shop, `/orders/${orderId.pageA}`)));
  const partial = ok(
    await staff.owner.post(api(biz.shop, `/orders/${orderId.pageA}/returns`), {
      items: [{ itemId: order.items[0].id, returnedQuantity: 1 }],
      returnReason: 'size_or_fit',
      note: 'Private note about the buyer',
    }),
  );
  expect(partial.order.timeline.at(-1)).toMatchObject({
    kind: 'return',
    returnReason: 'size_or_fit',
  });
  ok(
    await staff.owner.patch(api(biz.shop, `/orders/${orderId.refunded}/status`), {
      status: 'returned',
      returnReason: 'damaged',
    }),
  );
  ok(
    await staff.owner.patch(api(biz.shop, `/orders/${orderId.refunded}/payment-status`), {
      paymentStatus: 'refunded',
    }),
  );
}, 90_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('money, once', () => {
  it('counts shop revenue once across Pages, direct, manual and connected orders', async () => {
    const report = await answer('owner', 'Sales by Page');
    expect(report).toMatchObject({
      topic: 'channels',
      metrics: { orders: 5, orderValue: '7060.00', collected: '4580.00' },
    });
    expect(
      Object.fromEntries(report.rows.map((r) => [r.label ?? r.source, [r.orders, r.amount]])),
    ).toEqual({
      'Page A': [1, '1880.00'],
      'Page B': [1, '900.00'],
      storefront: [1, '1080.00'],
      manual: [1, '2700.00'],
      external: [1, '500.00'],
    });
    const total = report.rows.reduce((n, r) => n + Number(r.amount), 0);
    expect(total).toBe(Number(report.metrics.orderValue));
    for (const row of report.rows)
      expect(await listed(row.filter)).toMatchObject({ total: row.orders, orderValue: row.amount });
    // The same sales by item, after line discounts and without delivery.
    expect(report.categories).toEqual([
      { label: 'Apparel', units: 6, amount: '5800.00' },
      { label: 'Fragrance', units: 1, amount: '900.00' },
      { label: null, units: 1, amount: '500.00' },
    ]);
    // The supplying business did not make that sale.
    const supplier = await answer('owner', 'Sales by Page', { businessId: biz.supplier, ...DAY });
    expect(supplier).toMatchObject({ metrics: { orders: 0, orderValue: '0.00' }, rows: [] });
  });

  it('separates paid, cash still to collect, other unpaid and refunded money', async () => {
    const { topic, metrics } = await answer('agent', 'Unpaid COD and refunds');
    expect(topic).toBe('payments');
    expect(metrics).toEqual({
      paidCount: 2,
      collected: '4580.00',
      codCount: 2,
      codReceivable: '1980.00',
      otherCount: 1,
      otherUnpaid: '500.00',
      refundedCount: 1,
      refundedValue: '1000.00',
    });
    for (const [filter, total, orderValue] of [
      [{ scope: 'paid' }, 2, metrics.collected],
      [{ scope: 'cod_due' }, 2, metrics.codReceivable],
      [{ scope: 'unpaid' }, 3, '2480.00'],
      [{ paymentStatus: 'refunded' }, 1, metrics.refundedValue],
    ])
      expect(await listed(filter)).toMatchObject({ total, orderValue });
  });

  it('reports offer use apart from staff discounts and waived delivery', async () => {
    const { metrics, rows } = await answer('agent', 'Which discounts were used?');
    expect(metrics).toEqual({
      discountOrders: 3,
      discountTotal: '500.00',
      staffDiscount: '300.00',
      freeDelivery: '80.00',
    });
    expect(rows.map((r) => [r.label, r.detail, r.uses, r.amount])).toEqual([
      ['save', 'SAVE', 1, '200.00'],
      ['ship', 'SHIP', 1, '80.00'],
    ]);
    for (const row of rows) expect((await listed(row.filter)).total).toBe(row.uses);
    expect((await listed({ scope: 'discounted' })).total).toBe(3);
  });
});

describe('stock and returns', () => {
  it('compares net variant sales with stock, without a supplier’s stock level', async () => {
    const { metrics, rows } = await answer('manager', 'Variant sell-through');
    // 2 − 1 returned + 1 + 3; stock is 6 plus the two units that came back.
    expect(metrics).toEqual({ variantUnits: 5, unsoldVariants: 1 });
    expect(rows.map((r) => [r.label, r.detail, r.sold, r.onHand, r.sellThrough])).toEqual([
      ['medium', 'M / Black', 5, 8, 38],
      ['scent', '50 ml', 1, null, null],
      ['large', 'L / Black', 0, 10, 0],
    ]);
    const supplier = await answer('owner', 'Variant sell-through', {
      businessId: biz.supplier,
      ...DAY,
    });
    expect(supplier.rows).toMatchObject([
      { label: 'scent', sold: 1, elsewhere: 1, sellThrough: 20 },
    ]);
  });

  it('groups returned units by recorded reason and admits what was not recorded', async () => {
    const report = await answer('agent', 'Return reasons');
    expect(report.metrics).toEqual({ returnedUnits: 4, returnOrders: 3 });
    expect(report.rows.map((r) => [r.reason, r.units])).toEqual([
      ['damaged', 1],
      ['size_or_fit', 1],
      [null, 2],
    ]);
    for (const row of report.rows.filter((r) => r.reason))
      expect((await listed(row.filter)).total).toBe(row.orders);
    expect((await listed({ scope: 'returned' })).total).toBe(3);
    expect(JSON.stringify(report)).not.toContain('Private note');
  });
});

describe('who may see what', () => {
  it('refuses profit and stock questions to an agent and everything to an outsider', async () => {
    for (const question of [
      'What is my profit?',
      'Revenue by Page',
      'Variant sell-through',
      'Discounts and expenses',
    ])
      expect((await ask('agent', question)).status).toBe(403);
    expect((await ask('outsider', 'Sales by Page')).status).toBe(404);
    const own = await answer('outsider', 'Sales by Page', { businessId: biz.other, ...DAY });
    expect(own).toMatchObject({ metrics: { orders: 0 }, rows: [], categories: [] });
    expect((await ask('owner', 'Refund order NX-1')).status).toBe(422);
  });

  it('hides a supplier’s costs and marks profit incomplete, also in Analytics', async () => {
    const range = { from: '2025-01-03', to: '2025-01-03' };
    const seen = await answer('owner', 'Profit', range);
    expect(seen).toMatchObject({ costGap: null, metrics: { cogs: '333.00', profit: '567.00' } });
    const hidden = await ask('manager', 'Profit', range);
    expect(ok(hidden)).toMatchObject({
      costGap: 'restricted',
      metrics: { revenue: '900.00', cogs: null, profit: null },
    });
    expect(JSON.stringify(hidden.body)).not.toMatch(/333|567/);
    const analytics = ok(
      await staff.manager.get(api(biz.shop, `/analytics?${new URLSearchParams(range)}`)),
    );
    expect(analytics.finance).toMatchObject({ cogs: null, profit: null, costGap: 'restricted' });

    const missing = { from: '2025-01-04', to: '2025-01-04' };
    expect(await answer('manager', 'Profit', missing)).toMatchObject({
      costGap: 'missing',
      metrics: { cogs: null, profit: null },
    });
    // Paid orders of the main day: 5 units at 500, one of them returned.
    expect(await answer('manager', 'Profit')).toMatchObject({
      costGap: null,
      partlyReturned: 1,
      metrics: { revenue: '4580.00', cogs: '2500.00', profit: '2080.00' },
    });
  });

  it('raises rule-based alerts over all open orders that match their links', async () => {
    const { alerts } = ok(await staff.agent.get(api(biz.shop, '/ai/copilot')));
    expect(alerts.map((a) => [a.key, a.count])).toEqual([
      ['pending', 1],
      ['uncollected', 1],
    ]);
    expect(alerts[1].amount).toBe('900.00');
    for (const alert of alerts) expect((await listed(alert.filter, {})).total).toBe(alert.count);
  });

  it('answers an empty period with zeros, not guesses', async () => {
    const empty = { from: '2020-01-01', to: '2020-01-01' };
    for (const question of ['Discounts', 'Return reasons', 'Sales by Page', 'COD receivable']) {
      const { metrics, rows = [] } = await answer('owner', question, empty);
      expect(Object.values(metrics).every((v) => Number(v) === 0)).toBe(true);
      expect(rows).toEqual([]);
    }
  });
});
