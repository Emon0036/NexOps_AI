import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce E03 gate: guest checkout on a published store through the shared order path.
// Full purchase, dashboard visibility, last-unit race, duplicate submission (sequential and
// concurrent), tampered prices and tenants, cancellation, and tracking privacy. Synthetic data.

let pool;
let app;
const users = {};
const biz = {};
const store = {};
const api = (path) => `/api/v1${path}`;
let keySeq = 0;
const newKey = () => `test-key-${Date.now()}-${(keySeq += 1)}-abcdef`;

async function register(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  users[name] = res.body.user.email;
}

async function signIn(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name],
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}

async function product(owner, businessId, body, { visible = true } = {}) {
  const res = await owner.post(api(`/businesses/${businessId}/products`), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const id = res.body.product.id;
  if (visible) {
    const shown = await owner.patch(api(`/businesses/${businessId}/storefront/products/${id}`), {
      visible: true,
    });
    expect(shown.status, JSON.stringify(shown.body)).toBe(200);
    return { id, slug: shown.body.product.slug };
  }
  return { id, slug: null };
}

async function openStore(owner, businessId, slug, overrides = {}) {
  const saved = await owner.put(api(`/businesses/${businessId}/storefront`), {
    slug,
    accentColor: '#603547',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
    ...overrides,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const published = await owner.patch(api(`/businesses/${businessId}/storefront/status`), {
    status: 'published',
  });
  expect(published.status).toBe(200);
  return published.body.storefront.deliveryOptions[0].id;
}

const stockOf = async (productId) => {
  const [[row]] = await pool.execute('SELECT stock_qty FROM products WHERE id = ?', [productId]);
  return Number(row.stock_qty);
};
const movementsOf = async (productId) => {
  const [rows] = await pool.execute(
    'SELECT delta_qty, actor_user_id FROM inventory_movements WHERE product_id = ? ORDER BY id',
    [productId],
  );
  return rows;
};
const ordersWithKey = async (key) => {
  const [[row]] = await pool.execute('SELECT COUNT(*) n FROM orders WHERE request_key = ?', [key]);
  return Number(row.n);
};

function orderBody(overrides = {}) {
  return {
    requestKey: newKey(),
    items: [{ slug: store.kurti.slug, quantity: 2 }],
    deliveryOptionId: store.eloraOption,
    contact: { name: 'Nusrat Jahan', phone: '01711-000111', email: 'nusrat@example.test' },
    address: { line: 'House 12, Road 5, Dhanmondi', city: 'Dhaka', area: 'Dhanmondi' },
    note: 'Call before delivery',
    expectedTotal: '2580',
    ...overrides,
  };
}

const order = (client, body, slug = 'elora-co') =>
  client.post(api(`/storefronts/${slug}/orders`), body);
const track = (client, token, slug = 'elora-co') =>
  client.post(api(`/storefronts/${slug}/orders/track`), { token });

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, { overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000' } }));
  for (const name of ['eloraOwner', 'nokshaOwner']) await register(name);

  const elora = await signIn('eloraOwner');
  biz.elora = (await elora.post(api('/businesses'), { name: 'Elora Co' })).body.business.id;
  store.kurti = await product(elora, biz.elora, {
    name: 'Cotton Kurti',
    sku: 'ELA-KURTI',
    category: 'Kurti',
    price: '1250',
    cost: '600',
    stockQty: 20,
  });
  store.lastOne = await product(elora, biz.elora, {
    name: 'Last Silk Scarf',
    sku: 'ELA-SCARF',
    price: '900',
    stockQty: 1,
  });
  store.hidden = await product(
    elora,
    biz.elora,
    { name: 'Hidden Sample', sku: 'ELA-HIDDEN', price: '10', stockQty: 5 },
    { visible: false },
  );
  store.eloraOption = await openStore(elora, biz.elora, 'elora-co');

  const noksha = await signIn('nokshaOwner');
  biz.noksha = (await noksha.post(api('/businesses'), { name: 'Noksha' })).body.business.id;
  store.vase = await product(noksha, biz.noksha, {
    name: 'Clay Vase',
    sku: 'NKS-VASE',
    price: '950',
    stockQty: 5,
  });
  store.nokshaOption = await openStore(noksha, biz.noksha, 'noksha-home', {
    freeDeliveryMin: '1900',
  });
}, 60_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Commerce E03 guest checkout', () => {
  it('quotes on the server: 2 × ৳1,250 + ৳80 delivery is ৳2,580, without exposing stock', async () => {
    const guest = await browser(app);
    const res = await guest.post(api('/storefronts/elora-co/checkout/quote'), {
      items: [
        { slug: store.kurti.slug, quantity: 2 },
        { slug: store.lastOne.slug, quantity: 3 },
        { slug: 'no-such-product', quantity: 1 },
      ],
      deliveryOptionId: store.eloraOption,
    });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { quote } = res.body;
    expect(quote.lines[0]).toMatchObject({
      status: 'ok',
      unitPrice: '1250.00',
      lineTotal: '2500.00',
    });
    expect(quote.lines[1]).toMatchObject({ status: 'insufficient', maxQty: 1 });
    expect(quote.lines[2]).toEqual({ slug: 'no-such-product', quantity: 1, status: 'unavailable' });
    expect(quote).toMatchObject({ subtotal: '2500.00', deliveryFee: '80.00', total: '2580.00' });
    expect(quote.ready).toBe(false);
    expect(JSON.stringify(quote)).not.toMatch(/stock|cost|business|"productId"/i);

    const free = await guest.post(api('/storefronts/noksha-home/checkout/quote'), {
      items: [{ slug: store.vase.slug, quantity: 2 }],
      deliveryOptionId: store.nokshaOption,
    });
    expect(free.body.quote).toMatchObject({
      deliveryFee: '0.00',
      total: '1900.00',
      ready: true,
    });
  });

  it('places a COD order atomically and shows it in the dashboard', async () => {
    const guest = await browser(app);
    const before = await stockOf(store.kurti.id);
    const res = await order(guest, orderBody());
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { order: placed, tracking } = res.body;
    expect(placed).toMatchObject({
      status: 'pending',
      paymentMethod: 'COD',
      subtotal: '2500.00',
      deliveryFee: '80.00',
      total: '2580.00',
      currency: 'BDT',
      deliveryLabel: 'Inside Dhaka',
      shipTo: { name: 'Nusrat Jahan', city: 'Dhaka', area: 'Dhanmondi', phone: '••••••••111' },
    });
    expect(placed.orderNumber).toMatch(/^NX-[0-9A-F]{16}$/);
    // The public order carries no internal IDs, email or address line.
    expect(JSON.stringify(placed)).not.toMatch(/nusrat@|House 12|"id"|customerId/);
    expect(tracking.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(await stockOf(store.kurti.id)).toBe(before - 2);
    const moves = await movementsOf(store.kurti.id);
    expect(moves.at(-1)).toMatchObject({ delta_qty: -2, actor_user_id: null });

    const [[row]] = await pool.execute('SELECT * FROM orders WHERE order_number = ?', [
      placed.orderNumber,
    ]);
    expect(row).toMatchObject({
      source: 'storefront',
      payment_status: 'pending',
      payment_method: 'COD',
      shipping_phone: '01711000111',
      shipping_address: 'House 12, Road 5, Dhanmondi',
      customer_note: 'Call before delivery',
    });
    expect(row.request_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tracking_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tracking_token_hash).not.toBe(tracking.token);
    const [[item]] = await pool.execute('SELECT * FROM order_items WHERE order_id = ?', [row.id]);
    expect(item).toMatchObject({
      product_sku: 'ELA-KURTI',
      unit_cost: '600.00',
      unit_price: '1250.00',
    });
    const [[audit]] = await pool.execute(
      "SELECT actor_user_id, safe_metadata FROM audit_logs WHERE action = 'order.created' AND resource_id = ?",
      [String(row.id)],
    );
    expect(audit.actor_user_id).toBeNull();
    expect(JSON.stringify(audit.safe_metadata)).not.toMatch(/Nusrat|0171|Dhanmondi|example\.test/);

    const owner = await signIn('eloraOwner');
    const list = await owner.get(api(`/businesses/${biz.elora}/orders?source=storefront`));
    expect(list.status).toBe(200);
    expect(list.body.items.map((o) => o.orderNumber)).toContain(placed.orderNumber);
    const detail = await owner.get(api(`/businesses/${biz.elora}/orders/${row.id}`));
    expect(detail.body.order).toMatchObject({
      source: 'storefront',
      customerName: 'Nusrat Jahan',
      deliveryLabel: 'Inside Dhaka',
      shipping: { phone: '01711000111', city: 'Dhaka', email: 'nusrat@example.test' },
      items: [{ productSku: 'ELA-KURTI', quantity: 2 }],
    });
    const manual = await owner.get(api(`/businesses/${biz.elora}/orders?source=manual`));
    expect(manual.body.items.map((o) => o.orderNumber)).not.toContain(placed.orderNumber);
  });

  it('replays a retried submission once and rejects a reused key with a changed payload', async () => {
    const guest = await browser(app);
    const body = orderBody();
    const before = await stockOf(store.kurti.id);
    const first = await order(guest, body);
    expect(first.status).toBe(201);
    const retry = await order(guest, body);
    expect(retry.status).toBe(200);
    expect(retry.body.order.orderNumber).toBe(first.body.order.orderNumber);
    // The replay issues a new tracking token; the lost one stops working.
    expect((await track(guest, retry.body.tracking.token)).status).toBe(200);
    expect((await track(guest, first.body.tracking.token)).status).toBe(404);

    const changed = await order(guest, {
      ...body,
      items: [{ slug: store.kurti.slug, quantity: 1 }],
      expectedTotal: '1330',
    });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const renamed = await order(guest, {
      ...body,
      contact: { ...body.contact, name: 'Someone Else' },
    });
    expect(renamed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    expect(await ordersWithKey(body.requestKey)).toBe(1);
    expect(await stockOf(store.kurti.id)).toBe(before - 2);
  });

  it('deduplicates the same submission sent twice at once', async () => {
    const [a, b] = [await browser(app), await browser(app)];
    const body = orderBody({
      items: [{ slug: store.kurti.slug, quantity: 1 }],
      expectedTotal: '1330',
    });
    const before = await stockOf(store.kurti.id);
    const results = await Promise.all([order(a, body), order(b, body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(results[0].body.order.orderNumber).toBe(results[1].body.order.orderNumber);
    expect(await ordersWithKey(body.requestKey)).toBe(1);
    expect(await stockOf(store.kurti.id)).toBe(before - 1);
  });

  it('sells the last unit to exactly one of two racing buyers', async () => {
    const [a, b] = [await browser(app), await browser(app)];
    const scarf = (name, phone) =>
      orderBody({
        items: [{ slug: store.lastOne.slug, quantity: 1 }],
        expectedTotal: '980',
        contact: { name, phone, email: null },
      });
    const results = await Promise.all([
      order(a, scarf('Buyer One', '01811000001')),
      order(b, scarf('Buyer Two', '01811000002')),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    const loser = results.find((r) => r.status === 409);
    expect(loser.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(loser.body.error.details.quote.lines[0]).toMatchObject({ status: 'sold_out' });
    expect(await stockOf(store.lastOne.id)).toBe(0);
    expect((await movementsOf(store.lastOne.id)).filter((m) => m.delta_qty < 0)).toHaveLength(1);
  });

  it('rejects tampered totals, fields, tenants and stale delivery choices', async () => {
    const guest = await browser(app);
    const before = await stockOf(store.kurti.id);

    const cheap = await order(guest, orderBody({ expectedTotal: '10' }));
    expect(cheap.status).toBe(409);
    expect(cheap.body.error.code).toBe('QUOTE_CHANGED');
    expect(cheap.body.error.details.quote.total).toBe('2580.00');

    const priced = await order(
      guest,
      orderBody({ items: [{ slug: store.kurti.slug, quantity: 2, price: '1' }] }),
    );
    expect(priced.status).toBe(400);
    const discounted = await order(guest, { ...orderBody(), discount: '2500' });
    expect(discounted.status).toBe(400);
    const tooMany = await order(
      guest,
      orderBody({ items: [{ slug: store.kurti.slug, quantity: 11 }] }),
    );
    expect(tooMany.status).toBe(400);

    // Another store's product, a hidden product and another store's delivery option.
    const foreign = await order(
      guest,
      orderBody({ items: [{ slug: store.vase.slug, quantity: 1 }], expectedTotal: '1030' }),
    );
    expect(foreign.status).toBe(409);
    expect(foreign.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    const hidden = await order(
      guest,
      orderBody({ items: [{ slug: 'hidden-sample', quantity: 1 }], expectedTotal: '90' }),
    );
    expect(hidden.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    const otherOption = await order(guest, orderBody({ deliveryOptionId: store.nokshaOption }));
    expect(otherOption.status).toBe(409);
    expect(otherOption.body.error.code).toBe('DELIVERY_OPTION_CHANGED');
    expect(otherOption.body.error.details.quote.deliveryOptions).toHaveLength(1);

    // Browser protections apply to guests too.
    const noCsrf = await request(app)
      .post(api('/storefronts/elora-co/orders'))
      .set({ Origin: TEST_ORIGIN })
      .send(orderBody());
    expect(noCsrf.status).toBe(403);
    const crossSite = await guest.agent
      .post(api('/storefronts/elora-co/orders'))
      .set({ Origin: 'https://evil.example', 'X-CSRF-Token': guest.csrf })
      .send(orderBody());
    expect(crossSite.status).toBe(403);

    expect(await stockOf(store.kurti.id)).toBe(before);
  });

  it('refuses orders for draft stores and products unpublished after the quote', async () => {
    const guest = await browser(app);
    const owner = await signIn('eloraOwner');
    await owner.patch(api(`/businesses/${biz.elora}/storefront/products/${store.kurti.id}`), {
      visible: false,
    });
    const gone = await order(guest, orderBody());
    expect(gone.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    expect(gone.body.error.details.quote.lines[0].status).toBe('unavailable');
    await owner.patch(api(`/businesses/${biz.elora}/storefront/products/${store.kurti.id}`), {
      visible: true,
    });

    const noksha = await signIn('nokshaOwner');
    await noksha.patch(api(`/businesses/${biz.noksha}/storefront/status`), { status: 'draft' });
    const draft = await order(
      guest,
      orderBody({
        items: [{ slug: store.vase.slug, quantity: 1 }],
        deliveryOptionId: store.nokshaOption,
        expectedTotal: '1030',
      }),
      'noksha-home',
    );
    expect(draft.status).toBe(404);
    expect(draft.body.error.code).toBe('STORE_NOT_FOUND');
    await noksha.patch(api(`/businesses/${biz.noksha}/storefront/status`), { status: 'published' });
  });

  it('restores stock once when an order is cancelled twice, and a retry does not re-order', async () => {
    const guest = await browser(app);
    const body = orderBody({
      items: [{ slug: store.kurti.slug, quantity: 3 }],
      expectedTotal: '3830',
    });
    const before = await stockOf(store.kurti.id);
    const placed = await order(guest, body);
    expect(placed.status).toBe(201);
    const [[row]] = await pool.execute('SELECT id FROM orders WHERE order_number = ?', [
      placed.body.order.orderNumber,
    ]);

    const owner = await signIn('eloraOwner');
    const path = api(`/businesses/${biz.elora}/orders/${row.id}/status`);
    const [one, two] = await Promise.all([
      owner.patch(path, { status: 'cancelled' }),
      owner.patch(path, { status: 'cancelled' }),
    ]);
    expect([one.status, two.status]).toEqual([200, 200]);
    const again = await owner.patch(path, { status: 'cancelled' });
    expect(again.status).toBe(200);
    expect(await stockOf(store.kurti.id)).toBe(before);
    const restores = (await movementsOf(store.kurti.id)).filter((m) => m.delta_qty === 3);
    expect(restores).toHaveLength(1);

    const retried = await order(guest, body);
    expect(retried.status).toBe(200);
    expect(retried.body.order).toMatchObject({
      orderNumber: placed.body.order.orderNumber,
      status: 'cancelled',
    });
    expect(await stockOf(store.kurti.id)).toBe(before);
  });

  it('shows tracking only to the holder of an unexpired token for that store', async () => {
    const buyer = await browser(app);
    const placed = await order(
      buyer,
      orderBody({ items: [{ slug: store.kurti.slug, quantity: 1 }], expectedTotal: '1330' }),
    );
    const { token } = placed.body.tracking;

    const mine = await track(buyer, token);
    expect(mine.status).toBe(200);
    expect(mine.body.order).toMatchObject({
      orderNumber: placed.body.order.orderNumber,
      status: 'pending',
    });
    expect(JSON.stringify(mine.body)).not.toMatch(/nusrat@|House 12|01711000111/);

    // Another guest guessing, the right token on another store, a malformed token.
    const stranger = await browser(app);
    const guess = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    expect((await track(stranger, guess)).status).toBe(404);
    expect((await track(stranger, token, 'noksha-home')).status).toBe(404);
    expect((await track(stranger, 'short')).status).toBe(400);
    expect(
      (await stranger.get(api(`/storefronts/elora-co/orders/track?token=${token}`))).status,
    ).toBe(404);

    await pool.execute(
      'UPDATE orders SET tracking_expires_at = CURRENT_TIMESTAMP(3) - INTERVAL 1 SECOND WHERE order_number = ?',
      [placed.body.order.orderNumber],
    );
    const expired = await track(buyer, token);
    expect(expired.status).toBe(404);
    expect(expired.body.error.code).toBe('TRACKING_NOT_FOUND');
  });

  it('binds admin request keys to their payload too, including concurrent duplicates', async () => {
    const owner = await signIn('eloraOwner');
    const customer = await owner.post(api(`/businesses/${biz.elora}/customers`), {
      name: 'Walk-in',
    });
    const body = {
      customerId: customer.body.customer.id,
      items: [{ productId: store.kurti.id, quantity: 1 }],
      deliveryFee: '50',
      requestKey: 'admin-order-key-1',
    };
    const path = api(`/businesses/${biz.elora}/orders`);
    const results = await Promise.all([owner.post(path, body), owner.post(path, body)]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.order.id).toBe(results[1].body.order.id);
    expect(results[0].body.order.source).toBe('manual');
    const changed = await owner.post(path, { ...body, deliveryFee: '0' });
    expect(changed.status).toBe(409);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await ordersWithKey('admin-order-key-1')).toBe(1);
  });
});
