import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildContext } from '../../src/modules/ai/ai.context.js';
import { attachProductLinks } from '../../src/modules/ai/ai.prompt.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce E07 gate: order lifecycle, recorded payment states (no money movement), manual
// delivery, timelines, customer history, paid-only analytics, audit access, COD settings and
// Messenger product links. Synthetic data only.

let pool;
let app;
const users = {};
const biz = {};
const ids = {};
const api = (path) => `/api/v1${path}`;
let seq = 0;
const key = () => `e07-${Date.now()}-${(seq += 1)}-abcdef`;

async function register(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  users[name] = { email: res.body.user.email, id: res.body.user.id };
}
async function as(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}
const stockOf = async (id) => {
  const [[row]] = await pool.execute('SELECT stock_qty FROM products WHERE id=?', [id]);
  return Number(row.stock_qty);
};
async function manualOrder(owner, quantity = 1, extra = {}) {
  const res = await owner.post(api(`/businesses/${biz.a}/orders`), {
    customerId: ids.customer,
    items: [{ productId: ids.mist, quantity }],
    deliveryFee: '60',
    requestKey: key(),
    ...extra,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.order;
}
const status = (client, id, body) =>
  client.patch(api(`/businesses/${biz.a}/orders/${id}/status`), body);
const payment = (client, id, body) =>
  client.patch(api(`/businesses/${biz.a}/orders/${id}/payment-status`), body);

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, { overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000' } }));
  for (const name of ['e07Owner', 'e07Manager', 'e07Agent', 'e07Viewer', 'e07Other']) {
    await register(name);
  }
  const owner = await as('e07Owner');
  biz.a = (await owner.post(api('/businesses'), { name: 'Elora Demo' })).body.business.id;
  const other = await as('e07Other');
  biz.b = (await other.post(api('/businesses'), { name: 'Noksha Demo' })).body.business.id;
  await pool.execute(
    `INSERT INTO business_members (business_id,user_id,role,status)
     VALUES (?,?,'manager','active'), (?,?,'agent','active'), (?,?,'viewer','active')`,
    [biz.a, users.e07Manager.id, biz.a, users.e07Agent.id, biz.a, users.e07Viewer.id],
  );

  const mist = await owner.post(api(`/businesses/${biz.a}/products`), {
    name: 'Rose Mist',
    sku: 'ELR-MIST',
    category: 'Fragrance',
    price: '1500',
    cost: '600',
    stockQty: 20,
  });
  ids.mist = mist.body.product.id;
  const shown = await owner.patch(api(`/businesses/${biz.a}/storefront/products/${ids.mist}`), {
    visible: true,
  });
  ids.mistSlug = shown.body.product.slug;
  const oud = await owner.post(api(`/businesses/${biz.a}/products`), {
    name: 'Oud Night',
    sku: 'ELR-OUD',
    price: '2400',
    stockQty: 0,
  });
  ids.oud = oud.body.product.id;
  await owner.patch(api(`/businesses/${biz.a}/storefront/products/${ids.oud}`), { visible: true });
  ids.hidden = (
    await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Rose Sample',
      sku: 'ELR-SAMPLE',
      price: '10',
      stockQty: 9,
    })
  ).body.product.id;

  ids.customer = (
    await owner.post(api(`/businesses/${biz.a}/customers`), { name: 'Demo Buyer A' })
  ).body.customer.id;
  ids.otherCustomer = (
    await owner.post(api(`/businesses/${biz.a}/customers`), { name: 'Demo Buyer B' })
  ).body.customer.id;
}, 60_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Commerce E07 order operations', () => {
  it('records payment facts with transition rules and timestamps', async () => {
    const owner = await as('e07Owner');
    const order = await manualOrder(owner);
    expect(order.paymentStatus).toBe('pending');

    // Nothing to void or refund while the order is active.
    for (const target of ['void', 'refunded']) {
      const res = await payment(owner, order.id, { paymentStatus: target });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_PAYMENT_TRANSITION');
    }
    const paid = await payment(owner, order.id, {
      paymentStatus: 'paid',
      note: 'Cash received by rider',
    });
    expect(paid.status).toBe(200);
    expect(paid.body.order.paymentStatus).toBe('paid');
    expect(paid.body.order.paidAt).toEqual(expect.any(String));
    // Repeating is a no-op; going back is refused.
    expect((await payment(owner, order.id, { paymentStatus: 'paid' })).status).toBe(200);
    expect((await payment(owner, order.id, { paymentStatus: 'pending' })).status).toBe(409);

    // Refund only after the order is closed, and it is a record, not a money movement.
    expect((await payment(owner, order.id, { paymentStatus: 'refunded' })).status).toBe(409);
    expect((await status(owner, order.id, { status: 'cancelled' })).status).toBe(200);
    const refunded = await payment(owner, order.id, {
      paymentStatus: 'refunded',
      note: 'Returned in cash',
    });
    expect(refunded.status).toBe(200);
    expect(refunded.body.order).toMatchObject({ paymentStatus: 'refunded' });
    expect(refunded.body.order.refundedAt).toEqual(expect.any(String));
    expect((await payment(owner, order.id, { paymentStatus: 'paid' })).status).toBe(409);

    const timeline = refunded.body.order.timeline;
    expect(timeline.map((e) => [e.kind, e.to])).toEqual([
      ['placed', 'manual'],
      ['payment', 'paid'],
      ['status', 'cancelled'],
      ['payment', 'refunded'],
    ]);
    expect(timeline[1]).toMatchObject({ note: 'Cash received by rider', actorName: 'e07Owner' });
    // A paid order keeps its payment when cancelled; staff must record the refund themselves.
    expect(timeline[2]).toMatchObject({ from: 'pending', restocked: true });

    const [audit] = await pool.execute(
      "SELECT safe_metadata FROM audit_logs WHERE resource_type='order' AND resource_id=? AND action='order.payment_status_changed' ORDER BY id",
      [order.id],
    );
    expect(audit.map((r) => r.safe_metadata)).toEqual([
      { from: 'pending', paymentStatus: 'paid' },
      { from: 'paid', paymentStatus: 'refunded' },
    ]);
    // Notes stay in the order timeline, never in the audit log.
    expect(JSON.stringify(audit)).not.toMatch(/Cash received/);
  });

  it('voids unpaid orders on cancellation and lets a return skip restocking', async () => {
    const owner = await as('e07Owner');
    const before = await stockOf(ids.mist);
    const unpaid = await manualOrder(owner, 2);
    const cancelled = await status(owner, unpaid.id, { status: 'cancelled', note: 'Buyer asked' });
    expect(cancelled.body.order).toMatchObject({ status: 'cancelled', paymentStatus: 'void' });
    expect(await stockOf(ids.mist)).toBe(before);
    expect(cancelled.body.order.timeline.at(-1)).toMatchObject({
      kind: 'payment',
      from: 'pending',
      to: 'void',
    });

    const damaged = await manualOrder(owner, 3);
    for (const next of ['confirmed', 'processing', 'shipped', 'delivered']) {
      expect((await status(owner, damaged.id, { status: next })).status).toBe(200);
    }
    const returned = await status(owner, damaged.id, {
      status: 'returned',
      restock: false,
      note: 'Bottle broken in transit',
    });
    expect(returned.status).toBe(200);
    expect(returned.body.order.paymentStatus).toBe('void');
    expect(await stockOf(ids.mist)).toBe(before - 3);
    const event = returned.body.order.timeline.find((e) => e.to === 'returned');
    expect(event).toMatchObject({ restocked: false, note: 'Bottle broken in transit' });

    // Default return keeps the pre-E07 behaviour: items go back into stock once.
    const resold = await manualOrder(owner, 1);
    for (const next of ['confirmed', 'processing', 'shipped', 'returned']) {
      await status(owner, resold.id, { status: next });
    }
    await status(owner, resold.id, { status: 'returned' });
    expect(await stockOf(ids.mist)).toBe(before - 3);
  });

  it('keeps manual delivery details on the order, the timeline and the guest tracking page', async () => {
    const owner = await as('e07Owner');
    const saved = await owner.put(api(`/businesses/${biz.a}/storefront`), {
      slug: 'elora-e07',
      accentColor: '#603547',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.storefront).toMatchObject({ codEnabled: true, codNote: null });
    await owner.patch(api(`/businesses/${biz.a}/storefront/status`), { status: 'published' });
    ids.option = saved.body.storefront.deliveryOptions[0].id;

    const guest = await browser(app);
    const placed = await guest.post(api('/storefronts/elora-e07/orders'), {
      requestKey: key(),
      items: [{ slug: ids.mistSlug, quantity: 1 }],
      deliveryOptionId: ids.option,
      contact: { name: 'Demo Shopper', phone: '01700-000000', email: null },
      address: { line: 'Demo Road 1', city: 'Dhaka', area: 'Demo Area' },
      note: null,
      expectedTotal: '1580',
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const orderId = (await owner.get(api(`/businesses/${biz.a}/orders?source=storefront`))).body
      .items[0].id;

    const manager = await as('e07Manager');
    await status(manager, orderId, { status: 'confirmed' });
    const delivery = await manager.patch(api(`/businesses/${biz.a}/orders/${orderId}/delivery`), {
      courierName: 'Own rider',
      trackingCode: 'ELR-0001',
    });
    expect(delivery.status).toBe(200);
    expect(delivery.body.order).toMatchObject({
      courierName: 'Own rider',
      trackingCode: 'ELR-0001',
    });
    expect(delivery.body.order.timeline.at(-1)).toMatchObject({
      kind: 'delivery',
      note: 'Own rider · ELR-0001',
      actorName: 'e07Manager',
    });
    const agent = await as('e07Agent');
    expect(
      (
        await agent.patch(api(`/businesses/${biz.a}/orders/${orderId}/delivery`), {
          courierName: 'x',
          trackingCode: null,
        })
      ).status,
    ).toBe(403);

    const tracked = await guest.post(api('/storefronts/elora-e07/orders/track'), {
      token: placed.body.tracking.token,
    });
    expect(tracked.status).toBe(200);
    expect(tracked.body.order).toMatchObject({
      status: 'confirmed',
      paymentStatus: 'pending',
      delivery: { courier: 'Own rider', trackingCode: 'ELR-0001' },
    });
    expect(tracked.body.order.timeline).toEqual([{ status: 'confirmed', at: expect.any(String) }]);
    expect(JSON.stringify(tracked.body)).not.toMatch(/e07Manager|actor|note/i);
  });

  it('stops storefront checkout when cash on delivery is turned off', async () => {
    const owner = await as('e07Owner');
    const off = await owner.put(api(`/businesses/${biz.a}/storefront`), {
      slug: 'elora-e07',
      accentColor: '#603547',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
      codEnabled: false,
      codNote: 'Back next week',
    });
    expect(off.status).toBe(200);
    const guest = await browser(app);
    const store = await guest.get(api('/storefronts/elora-e07'));
    expect(store.body.store.payment).toEqual({
      cod: { enabled: false, note: 'Back next week' },
      online: { enabled: false },
    });
    const option = off.body.storefront.deliveryOptions[0].id;
    const res = await guest.post(api('/storefronts/elora-e07/orders'), {
      requestKey: key(),
      items: [{ slug: ids.mistSlug, quantity: 1 }],
      deliveryOptionId: option,
      contact: { name: 'Demo Shopper', phone: '01700-000000', email: null },
      address: { line: 'Demo Road 1', city: 'Dhaka', area: 'Demo Area' },
      note: null,
      expectedTotal: '1580',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_UNAVAILABLE');
    const [[audit]] = await pool.execute(
      "SELECT safe_metadata FROM audit_logs WHERE business_id=? AND action='storefront.updated' ORDER BY id DESC LIMIT 1",
      [biz.a],
    );
    expect(audit.safe_metadata).toMatchObject({ codEnabled: false });
    await owner.put(api(`/businesses/${biz.a}/storefront`), {
      slug: 'elora-e07',
      accentColor: '#603547',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
    });
  });

  it('gives authorized staff a customer’s order history', async () => {
    const owner = await as('e07Owner');
    const order = await manualOrder(owner, 1, { customerId: ids.otherCustomer });
    await payment(owner, order.id, { paymentStatus: 'paid' });
    await manualOrder(owner, 1, { customerId: ids.otherCustomer });

    const agent = await as('e07Agent');
    const summary = await agent.get(
      api(`/businesses/${biz.a}/customers/${ids.otherCustomer}/orders-summary`),
    );
    expect(summary.status).toBe(200);
    expect(summary.body.summary).toMatchObject({
      orders: 2,
      eligibleOrders: 2,
      eligibleValue: '3120.00',
      paidValue: '1560.00',
      currency: 'BDT',
    });
    const list = await agent.get(
      api(`/businesses/${biz.a}/orders?customerId=${ids.otherCustomer}`),
    );
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.every((o) => o.customerId === ids.otherCustomer)).toBe(true);

    const viewer = await as('e07Viewer');
    expect(
      (await viewer.get(api(`/businesses/${biz.a}/customers/${ids.otherCustomer}/orders-summary`)))
        .status,
    ).toBe(403);
    const other = await as('e07Other');
    expect(
      (await other.get(api(`/businesses/${biz.b}/customers/${ids.otherCustomer}/orders-summary`)))
        .status,
    ).toBe(404);
  });

  it('reports paid revenue only, explains every number and hides costs from viewers', async () => {
    const owner = await as('e07Owner');
    await owner.post(api(`/businesses/${biz.a}/expenses`), {
      amount: '200',
      category: 'Packaging',
      expenseDate: new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10),
    });
    const res = await owner.get(api(`/businesses/${biz.a}/analytics`));
    expect(res.status).toBe(200);
    const { totals, bySource, finance, definitions, range } = res.body;
    expect(range.timezone).toBe('Asia/Dhaka');
    // Orders so far: refunded (1), cancelled+void (1), returned+void (2), store COD (1, unpaid),
    // other customer paid (1) + unpaid (1).
    expect(totals).toMatchObject({
      placed: 7,
      eligible: 3,
      cancelled: 2,
      returned: 2,
      paidRevenue: '1560.00',
      paidOrders: 1,
      awaitingPayment: { orders: 2, value: '3140.00' },
      refunded: { orders: 1, value: '1560.00' },
    });
    expect(res.body.revenue).toBe('1560.00');
    expect(bySource).toEqual([
      expect.objectContaining({ source: 'manual', placed: 6, eligible: 2, paidRevenue: '1560.00' }),
      expect.objectContaining({
        source: 'storefront',
        placed: 1,
        eligible: 1,
        paidRevenue: '0.00',
      }),
    ]);
    // 1560 paid − 600 historical unit cost − 200 expenses.
    expect(finance).toEqual({
      expenses: '200.00',
      cogs: '600.00',
      profit: '760.00',
      costGap: null,
    });
    expect(definitions.paidRevenue).toMatch(/Cash on delivery counts only after it is marked paid/);

    const viewer = await as('e07Viewer');
    const limited = await viewer.get(api(`/businesses/${biz.a}/analytics`));
    expect(limited.status).toBe(200);
    expect(limited.body.finance).toBeNull();
    expect(JSON.stringify(limited.body)).not.toMatch(/cogs|profit/);

    const wide = await owner.get(
      api(`/businesses/${biz.a}/analytics?from=2025-01-01&to=2026-12-31`),
    );
    expect(wide.status).toBe(400);
  });

  it('shows the audit history to owners only', async () => {
    const owner = await as('e07Owner');
    const res = await owner.get(api(`/businesses/${biz.a}/audit?resourceType=order`));
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(5);
    expect(res.body.items[0]).toEqual({
      id: expect.any(String),
      action: expect.stringMatching(/^order\./),
      resourceType: 'order',
      resourceId: expect.any(String),
      metadata: expect.anything(),
      actorName: expect.any(String),
      at: expect.any(String),
    });
    const manager = await as('e07Manager');
    expect((await manager.get(api(`/businesses/${biz.a}/audit`))).status).toBe(403);
    const other = await as('e07Other');
    const theirs = await other.get(api(`/businesses/${biz.b}/audit`));
    expect(theirs.body.items.every((i) => !/order/.test(i.resourceType))).toBe(true);
  });
});

describe('Commerce E07 Messenger product links', () => {
  it('links only published, visible, in-stock products of a live store', async () => {
    const built = await buildContext(pool, biz.a, { testMessage: 'rose mist oud sample price?' });
    const byName = Object.fromEntries(built.context.products.map((p) => [p.name, p]));
    expect(byName['Rose Mist'].hasStoreLink).toBe(true);
    expect(byName['Oud Night'].hasStoreLink).toBeUndefined(); // out of stock
    expect(byName['Rose Sample'].hasStoreLink).toBeUndefined(); // not on the store
    expect([...built.links.keys()]).toEqual([`product:${ids.mist}`]);

    const result = attachProductLinks(
      {
        reply: 'Rose Mist is available. Order here: http://phish.example/x',
        needsHuman: false,
        reason: '',
        sources: [],
        linkRefs: [`product:${ids.mist}`, `product:${ids.oud}`, `product:${ids.hidden}`],
      },
      built.links,
      { origin: 'http://localhost:5173' },
    );
    expect(result.reply).toBe(
      `Rose Mist is available. Order here:\n\nRose Mist: http://localhost:5173/store/elora-e07/products/${ids.mistSlug}`,
    );

    // Unpublishing the store removes every link.
    const owner = await as('e07Owner');
    await owner.patch(api(`/businesses/${biz.a}/storefront/status`), { status: 'draft' });
    const draft = await buildContext(pool, biz.a, { testMessage: 'rose mist' });
    expect(draft.links.size).toBe(0);
    expect(JSON.stringify(draft.context)).not.toMatch(/hasStoreLink|\/store\//);

    // Another tenant never sees these products or links.
    const other = await buildContext(pool, biz.b, { testMessage: 'rose mist' });
    expect(other.context.products).toEqual([]);
    expect(other.links.size).toBe(0);
  });
});
