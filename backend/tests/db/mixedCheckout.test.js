import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E03 gate: one selling store (Noksha) whose cart mixes its own SKUs with SKUs
// stocked by the owner's other business (Elora). One order, one receipt, one delivery fee; exact
// per-line stock, coupon limits under concurrency, account ownership, private order history,
// Page attribution, partial returns and an unrelated owner as negative control. Synthetic data.

const api = (path) => `/api/v1${path}`;
const shop = (path) => api(`/storefronts/noksha-shop${path}`);
const admin = (businessId, path) => api(`/businesses/${businessId}${path}`);
const SHOPPER_PASSWORD = 'shopper secret 42';

let pool;
let app;
const biz = {};
const staff = {};
const userIds = {};
const sku = {};
const listing = {};
const option = {};
let pageLinkId;
let sequence = 0;
const newKey = () => `mixed-key-${Date.now()}-${(sequence += 1)}-abcdef`;

function ok(res, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
}

async function registerStaff(name) {
  const client = await browser(app);
  const body = ok(
    await client.post(api('/auth/register'), {
      name,
      email: uniqueEmail(name),
      password: STRONG_PASSWORD,
    }),
    201,
  );
  staff[name] = client;
  userIds[name] = String(body.user.id);
}

const product = async (businessId, name, code, price, stockQty, extra = {}) =>
  ok(
    await staff.owner.post(admin(businessId, '/products'), {
      name,
      sku: code,
      price,
      stockQty,
      cost: '100',
      ...extra,
    }),
    201,
  ).product.id;

const settings = (overrides = {}) => ({
  slug: 'noksha-shop',
  accentColor: '#b4471f',
  deliveryOptions: [
    { kind: 'standard', label: 'Standard delivery', fee: '80', eta: '2–4 days' },
    { kind: 'express', label: 'Express delivery', fee: '150', eta: 'Next day' },
    { kind: 'pickup', label: 'Store pickup', fee: '0', eta: 'Ready in 2 hours' },
  ],
  aiChatEnabled: false,
  ...overrides,
});

async function saveSettings(overrides) {
  const { storefront } = ok(
    await staff.owner.put(admin(biz.noksha, '/storefront'), settings(overrides)),
  );
  for (const o of storefront.deliveryOptions) option[o.kind] = o.id;
  return storefront;
}
const publish = async (status) =>
  ok(await staff.owner.patch(admin(biz.noksha, '/storefront/status'), { status }));

const stockOf = async (productId) => {
  const [[row]] = await pool.execute('SELECT stock_qty FROM products WHERE id = ?', [productId]);
  return Number(row.stock_qty);
};
const count = async (sql, params = []) => {
  const [[row]] = await pool.execute(sql, params);
  return Number(row.n);
};
const idOf = async (orderNumber) => {
  const [[row]] = await pool.execute('SELECT id FROM orders WHERE order_number = ?', [orderNumber]);
  return String(row.id);
};

const line = (slug, quantity = 1) => ({ slug, quantity });
/** Quotes first, as the page does, and orders at the quoted total. */
async function body(client, items, overrides = {}) {
  const deliveryOptionId = overrides.deliveryOptionId ?? option.standard;
  const { quote } = ok(
    await client.post(shop('/checkout/quote'), {
      items,
      deliveryOptionId,
      ...(overrides.code ? { code: overrides.code } : {}),
    }),
  );
  return {
    requestKey: newKey(),
    items,
    deliveryOptionId,
    contact: { name: 'Nusrat Jahan', phone: '01711-000111', email: null },
    address: { line: 'House 12, Road 5', city: 'Dhaka', area: 'Dhanmondi' },
    note: null,
    expectedTotal: quote.total,
    ...overrides,
  };
}
const place = (client, payload) => client.post(shop('/orders'), payload);
const order = async (client, items, overrides) =>
  ok(await place(client, await body(client, items, overrides)), 201);

async function shopper(email = uniqueEmail('shopper')) {
  const client = await browser(app);
  ok(
    await client.post(shop('/account/register'), {
      name: 'Shopper',
      email,
      password: SHOPPER_PASSWORD,
    }),
    201,
  );
  return { client, email };
}

async function promotion(overrides) {
  const { promotions } = ok(
    await staff.owner.post(admin(biz.noksha, '/storefront/promotions'), {
      name: `Offer ${(sequence += 1)}`,
      kind: 'percent',
      percent: '10',
      scope: 'store',
      ...overrides,
    }),
    201,
  );
  const mine = promotions.reduce((a, b) => (Number(a.id) > Number(b.id) ? a : b));
  await setPromotion(mine.id, 'active');
  return mine.id;
}
const setPromotion = async (id, status) =>
  ok(await staff.owner.patch(admin(biz.noksha, `/storefront/promotions/${id}/status`), { status }));

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, {
    mailer: createMemoryMailer(),
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', CUSTOMER_REGISTRATIONS_PER_HOUR: '1000' },
  }));
  await registerStaff('owner');
  await registerStaff('outsider');
  await registerStaff('packer');
  for (const [key, name] of [
    ['noksha', 'Noksha'],
    ['elora', 'Elora'],
  ])
    biz[key] = ok(await staff.owner.post(api('/businesses'), { name }), 201).business.id;
  biz.outsider = ok(
    await staff.outsider.post(api('/businesses'), { name: 'Outsider' }),
    201,
  ).business.id;
  // Works for the supplying business only.
  await pool.execute(
    "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, 'manager', 'active')",
    [biz.elora, userIds.packer],
  );

  sku.shirt = await product(biz.noksha, 'Linen Shirt', 'NK-SHIRT', '1250', 40);
  sku.scent = await product(biz.elora, 'Oud Attar', 'EL-OUD', '900', 40, { cost: '333' });
  sku.rare = await product(biz.elora, 'Rare Musk', 'EL-MUSK', '700', 1);
  sku.revoked = await product(biz.elora, 'Rose Mist', 'EL-ROSE', '500', 10);

  await saveSettings();
  ok(
    await staff.owner.patch(admin(biz.noksha, `/storefront/products/${sku.shirt}`), {
      visible: true,
    }),
  );
  ok(
    await staff.owner.post(admin(biz.noksha, '/storefront/listings'), {
      sourceBusinessId: biz.elora,
      productIds: [sku.scent, sku.rare, sku.revoked],
    }),
  );
  const { items } = ok(await staff.owner.get(admin(biz.noksha, '/storefront/listings')));
  for (const item of items) {
    listing[item.sku] = item.id;
    ok(
      await staff.owner.patch(admin(biz.noksha, `/storefront/listings/${item.id}`), {
        published: true,
      }),
    );
  }
  await publish('published');

  // A Page of the other business that promotes this store.
  const [channel] = await pool.execute(
    `INSERT INTO channels (business_id, platform, external_account_id, display_name,
        token_ciphertext, token_nonce, token_auth_tag)
     VALUES (?, 'facebook_messenger', '900001', 'Elora Page', ?, ?, ?) RETURNING id`,
    [biz.elora, Buffer.from('x'), Buffer.alloc(12), Buffer.alloc(16)],
  );
  const [link] = await pool.execute(
    `INSERT INTO store_page_links (store_business_id, channel_business_id, channel_id, ref_slug,
        linked_by_user_id, rights_verified_at, rights_expires_at)
     VALUES (?, ?, ?, 'elora', ?, clock_timestamp(), clock_timestamp() + INTERVAL '30 days') RETURNING id`,
    [biz.noksha, biz.elora, channel.insertId, userIds.owner],
  );
  pageLinkId = String(link.insertId);
}, 90_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('one order for a mixed cart', () => {
  it('debits each source once and records the sale only in the selling store', async () => {
    const guest = await browser(app);
    const before = [await stockOf(sku.shirt), await stockOf(sku.scent)];
    const placed = await order(guest, [line('linen-shirt', 2), line('oud-attar', 1)], {
      ref: 'elora',
    });
    expect(placed.order).toMatchObject({
      subtotal: '3400.00',
      deliveryFee: '80.00',
      total: '3480.00',
    });
    // The shopper sees one store; where stock sits is not their business.
    expect(JSON.stringify(placed)).not.toMatch(/Elora|source|listing|333|"id"/i);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual([
      before[0] - 2,
      before[1] - 1,
    ]);

    const id = await idOf(placed.order.orderNumber);
    const [rows] = await pool.execute(
      `SELECT i.business_id, i.source_business_id, i.listing_id, i.unit_cost, m.business_id AS mb,
              m.delta_qty, m.order_id
         FROM order_items i JOIN inventory_movements m ON m.order_item_id = i.id
        WHERE i.order_id = ? ORDER BY i.id`,
      [id],
    );
    expect(rows.map((r) => [String(r.source_business_id), String(r.mb), r.delta_qty])).toEqual([
      [biz.noksha, biz.noksha, -2],
      [biz.elora, biz.elora, -1],
    ]);
    expect(rows.every((r) => String(r.business_id) === biz.noksha)).toBe(true);
    expect(rows[0].listing_id).toBeNull();
    expect(String(rows[1].listing_id)).toBe(listing['EL-OUD']);
    expect(rows[1].unit_cost).toBe('333.00');

    const { order: detail } = ok(await staff.owner.get(admin(biz.noksha, `/orders/${id}`)));
    expect(detail).toMatchObject({ referral: 'Elora Page', source: 'storefront', signedIn: false });
    expect(detail.items.map((i) => i.stockOwner)).toEqual([null, 'Elora']);
    // Not a sale of the supplying business.
    expect(ok(await staff.owner.get(admin(biz.elora, '/orders'))).items).toEqual([]);
    expect((await staff.owner.get(admin(biz.elora, `/orders/${id}`))).status).toBe(404);
  });

  it('attributes only valid Page referrals and never trusts them for anything else', async () => {
    const guest = await browser(app);
    const referralOf = async (placed) => {
      const [[row]] = await pool.execute(
        'SELECT referral_link_id, referral_name FROM orders WHERE order_number = ?',
        [placed.order.orderNumber],
      );
      return row;
    };
    for (const ref of [undefined, 'unknown-page', "x' OR 1=1", 42]) {
      const placed = await order(guest, [line('oud-attar')], ref === undefined ? {} : { ref });
      expect(await referralOf(placed)).toEqual({ referral_link_id: null, referral_name: null });
    }
    await pool.execute("UPDATE store_page_links SET status = 'revoked' WHERE id = ?", [pageLinkId]);
    const late = await order(guest, [line('oud-attar')], { ref: 'elora' });
    expect((await referralOf(late)).referral_link_id).toBeNull();
    await pool.execute("UPDATE store_page_links SET status = 'active' WHERE id = ?", [pageLinkId]);

    // A retry that lost its referral is still the same order.
    const payload = await body(guest, [line('oud-attar')], { ref: 'elora' });
    const first = ok(await place(guest, payload), 201);
    const { ref: _ref, ...without } = payload;
    const again = ok(await place(guest, without), 200);
    expect(again.order.orderNumber).toBe(first.order.orderNumber);
    expect(String((await referralOf(first)).referral_link_id)).toBe(pageLinkId);
  });

  it('writes nothing when one line is short, or its grant is revoked during checkout', async () => {
    const guest = await browser(app);
    const snapshot = async () => [
      await stockOf(sku.shirt),
      await stockOf(sku.revoked),
      await count('SELECT COUNT(*) AS n FROM orders'),
      await count('SELECT COUNT(*) AS n FROM inventory_movements'),
    ];
    const short = await body(guest, [line('linen-shirt'), line('rare-musk')]);
    const before = await snapshot();
    const refused = await place(guest, {
      ...short,
      items: [line('linen-shirt'), line('rare-musk', 2)],
    });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('INSUFFICIENT_STOCK');

    // The owner's revocation is already running when the order arrives; the order waits for it.
    const payload = await body(guest, [line('linen-shirt'), line('rose-mist')]);
    const conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.execute("UPDATE store_listings SET status = 'revoked' WHERE id = ?", [
      listing['EL-ROSE'],
    ]);
    const pending = place(guest, payload);
    const waiting = await Promise.race([
      pending.then(() => 'answered'),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 400)),
    ]);
    expect(waiting).toBe('waiting');
    await conn.commit();
    conn.release();
    const res = await pending;
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRODUCT_UNAVAILABLE');
    expect(res.body.error.details.quote.lines[1].status).toBe('unavailable');
    expect(await snapshot()).toEqual(before);
  });

  it('sells the last supplied unit once when two channels race for it', async () => {
    const guest = await browser(app);
    const storeOrder = await body(guest, [line('linen-shirt'), line('rare-musk')]);
    const customer = ok(
      await staff.owner.post(admin(biz.elora, '/customers'), { name: 'Walk-in' }),
      201,
    ).customer;
    const shirts = await stockOf(sku.shirt);
    const results = await Promise.all([
      place(guest, storeOrder),
      staff.owner.post(admin(biz.elora, '/orders'), {
        customerId: customer.id,
        items: [{ productId: sku.rare, quantity: 1 }],
      }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(sku.rare)).toBe(0);
    expect(await stockOf(sku.shirt)).toBe(results[0].status === 201 ? shirts - 1 : shirts);
  });

  it('never deadlocks two carts holding the same SKUs in opposite order', async () => {
    const [a, b] = [await browser(app), await browser(app)];
    const before = [await stockOf(sku.shirt), await stockOf(sku.scent)];
    const [one, two] = await Promise.all([
      body(a, [line('linen-shirt'), line('oud-attar')]),
      body(b, [line('oud-attar'), line('linen-shirt')]),
    ]);
    const same = { ...one };
    const results = await Promise.all([place(a, one), place(b, two), place(a, same)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201, 201]);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual([
      before[0] - 2,
      before[1] - 2,
    ]);
  });
});

describe('returns and cancellation', () => {
  it('returns part of an order to the right SKU exactly once, even after the grant is gone', async () => {
    const guest = await browser(app);
    const placed = await order(guest, [line('linen-shirt', 2), line('oud-attar', 3)]);
    const id = await idOf(placed.order.orderNumber);
    const url = admin(biz.noksha, `/orders/${id}`);
    const { order: detail } = ok(await staff.owner.get(url));
    const [shirt, scent] = detail.items;
    const back = (items, extra = {}) => staff.owner.post(`${url}/returns`, { items, ...extra });

    expect((await back([{ itemId: scent.id, returnedQuantity: 1 }])).status).toBe(409);
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered'])
      ok(await staff.owner.patch(`${url}/status`, { status }));

    ok(
      await staff.owner.delete(admin(biz.noksha, `/storefront/listings/${listing['EL-OUD']}`)),
      200,
    );
    const before = [await stockOf(sku.shirt), await stockOf(sku.scent)];
    // The same request twice, at the same time: one return.
    const twice = await Promise.all([
      back([{ itemId: scent.id, returnedQuantity: 1 }], { note: 'Broken cap' }),
      back([{ itemId: scent.id, returnedQuantity: 1 }], { note: 'Broken cap' }),
    ]);
    expect(twice.map((r) => r.status)).toEqual([200, 200]);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual([
      before[0],
      before[1] + 1,
    ]);
    expect(
      await count(
        'SELECT COUNT(*) AS n FROM inventory_movements WHERE order_item_id = ? AND delta_qty > 0 AND business_id = ?',
        [scent.id, biz.elora],
      ),
    ).toBe(1);
    expect((await back([{ itemId: scent.id, returnedQuantity: 4 }])).status).toBe(409);
    expect((await back([{ itemId: scent.id, returnedQuantity: 0 }])).status).toBe(409);
    expect((await back([{ itemId: '999999', returnedQuantity: 1 }])).status).toBe(404);

    // Damaged units are recorded but not put back on sale.
    ok(await back([{ itemId: scent.id, returnedQuantity: 2 }], { restock: false }));
    expect(await stockOf(sku.scent)).toBe(before[1] + 1);

    // Closing the return moves only what is still out.
    const closed = ok(await staff.owner.patch(`${url}/status`, { status: 'returned' })).order;
    expect(closed.items.map((i) => i.returnedQuantity)).toEqual([2, 3]);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual([
      before[0] + 2,
      before[1] + 2,
    ]);
    expect(closed.timeline.filter((e) => e.kind === 'return')).toHaveLength(2);
    expect(shirt.stockOwner).toBeNull();

    // Sell it again for the tests below.
    ok(
      await staff.owner.post(admin(biz.noksha, '/storefront/listings'), {
        sourceBusinessId: biz.elora,
        productIds: [sku.scent],
      }),
    );
    ok(
      await staff.owner.patch(admin(biz.noksha, `/storefront/listings/${listing['EL-OUD']}`), {
        published: true,
      }),
    );
  });

  it('closes the order when the last unit is back, and restores a cancellation once', async () => {
    const guest = await browser(app);
    const before = [await stockOf(sku.shirt), await stockOf(sku.scent)];
    const first = await order(guest, [line('oud-attar')]);
    const url = admin(biz.noksha, `/orders/${await idOf(first.order.orderNumber)}`);
    for (const status of ['confirmed', 'processing', 'shipped'])
      ok(await staff.owner.patch(`${url}/status`, { status }));
    const { items } = ok(await staff.owner.get(url)).order;
    const done = ok(
      await staff.owner.post(`${url}/returns`, {
        items: [{ itemId: items[0].id, returnedQuantity: 1 }],
      }),
    ).order;
    expect(done).toMatchObject({ status: 'returned', paymentStatus: 'void' });

    const second = await order(guest, [line('linen-shirt'), line('oud-attar', 2)]);
    const cancel = admin(biz.noksha, `/orders/${await idOf(second.order.orderNumber)}/status`);
    const both = await Promise.all([
      staff.owner.patch(cancel, { status: 'cancelled' }),
      staff.owner.patch(cancel, { status: 'cancelled' }),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual(before);
  });
});

describe('supplying business', () => {
  it('sees what to pack and nothing about the buyer, and can change only that', async () => {
    const guest = await browser(app);
    const placed = await order(guest, [line('linen-shirt'), line('oud-attar', 2)], {
      note: 'Gate code 4411',
    });
    const id = await idOf(placed.order.orderNumber);
    const list = ok(await staff.packer.get(admin(biz.elora, '/fulfillment')));
    const mine = list.items.find((i) => i.orderNumber === placed.order.orderNumber);
    expect(mine).toMatchObject({ store: 'Noksha', sku: 'EL-OUD', quantity: 2, packedAt: null });
    // An exact list, so a buyer detail or a price cannot be added by accident.
    expect(Object.keys(mine).sort()).toEqual(
      [
        'id',
        'orderNumber',
        'store',
        'orderStatus',
        'placedAt',
        'delivery',
        'sku',
        'name',
        'options',
        'quantity',
        'returnedQuantity',
        'packedAt',
      ].sort(),
    );
    expect(list.items.every((i) => i.sku.startsWith('EL-'))).toBe(true);

    const line2 = admin(biz.elora, `/fulfillment/${mine.id}`);
    expect(ok(await staff.packer.patch(line2, { packed: true })).item.packedAt).toBeTruthy();
    expect((await staff.packer.patch(line2, { packed: true, quantity: 9 })).status).toBe(400);
    const { items } = ok(await staff.owner.get(admin(biz.noksha, `/orders/${id}`))).order;
    expect(items.map((i) => Boolean(i.packedAt))).toEqual([false, true]);

    // No access to the order itself, its other lines, or anyone else's.
    expect((await staff.packer.get(admin(biz.noksha, `/orders/${id}`))).status).toBe(404);
    expect(
      (await staff.packer.patch(admin(biz.elora, `/orders/${id}/status`), { status: 'confirmed' }))
        .status,
    ).toBe(404);
    expect(
      (await staff.packer.patch(admin(biz.elora, `/fulfillment/${items[0].id}`), { packed: true }))
        .status,
    ).toBe(404);
    expect(
      (await staff.outsider.patch(admin(biz.outsider, `/fulfillment/${mine.id}`), { packed: true }))
        .status,
    ).toBe(404);
    expect((await staff.outsider.get(admin(biz.elora, '/fulfillment'))).status).toBe(404);
    expect(ok(await staff.outsider.get(admin(biz.outsider, '/fulfillment'))).items).toEqual([]);

    ok(await staff.owner.patch(admin(biz.noksha, `/orders/${id}/status`), { status: 'cancelled' }));
    expect((await staff.packer.patch(line2, { packed: false })).status).toBe(409);
  });
});

describe('offers', () => {
  it('prices delivery methods and offers on the server and snapshots what was used', async () => {
    const guest = await browser(app);
    await saveSettings({ freeDeliveryMin: '1200' });
    const quote = async (deliveryOptionId) =>
      ok(
        await guest.post(shop('/checkout/quote'), {
          items: [line('linen-shirt')],
          deliveryOptionId,
        }),
      ).quote;
    // The free-delivery threshold is for standard delivery only.
    expect((await quote(option.standard)).deliveryFee).toBe('0.00');
    expect((await quote(option.express)).total).toBe('1400.00');
    expect((await quote(option.pickup)).total).toBe('1250.00');
    expect((await quote(option.express)).deliveryOptions.map((o) => [o.kind, o.fee])).toEqual([
      ['standard', '0.00'],
      ['express', '150.00'],
      ['pickup', '0.00'],
    ]);
    await saveSettings();

    const id = await promotion({
      code: 'attar15',
      percent: '15',
      scope: 'selected',
      targets: [{ type: 'listing', key: listing['EL-OUD'] }],
    });
    const items = [line('linen-shirt'), line('oud-attar')];
    // Lower case, as shoppers type it. 15% of 900 only.
    const payload = await body(guest, items, { code: 'attar15' });
    expect(payload.expectedTotal).toBe('2095.00');
    const full = await place(guest, { ...payload, requestKey: newKey(), expectedTotal: '1795' });
    expect(full.body.error.code).toBe('QUOTE_CHANGED');
    expect(full.body.error.details.quote).toMatchObject({ discount: '135.00', total: '2095.00' });

    const placed = ok(await place(guest, payload), 201);
    expect(placed.order).toMatchObject({
      discount: '135.00',
      total: '2095.00',
      offers: [{ code: 'ATTAR15', amount: '135.00' }],
    });
    const orderId = await idOf(placed.order.orderNumber);
    const [lines] = await pool.execute(
      'SELECT discount FROM order_items WHERE order_id = ? ORDER BY id',
      [orderId],
    );
    expect(lines.map((l) => l.discount)).toEqual(['0.00', '135.00']);
    // Same key, other coupon: a different request.
    const reused = await place(guest, { ...payload, code: null });
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    // Used promotions stay on record.
    const url = admin(biz.noksha, `/storefront/promotions/${id}`);
    expect((await staff.owner.delete(url)).body.error.code).toBe('PROMOTION_USED');
    await setPromotion(id, 'archived');
    expect(
      ok(await guest.post(shop('/checkout/quote'), { items, code: 'ATTAR15' })).quote,
    ).toMatchObject({ discount: '0.00', coupon: { reason: 'unknown_code' } });
  });

  it('gives the last coupon use to one of several racing orders, and back on cancel', async () => {
    const id = await promotion({
      code: 'LASTONE',
      kind: 'fixed',
      percent: null,
      amount: '100',
      usageLimit: 1,
    });
    const guests = await Promise.all([1, 2, 3, 4].map(() => browser(app)));
    const payloads = await Promise.all(
      guests.map((g) => body(g, [line('oud-attar')], { code: 'LASTONE' })),
    );
    expect(payloads.map((p) => p.expectedTotal)).toEqual(Array(4).fill('880.00'));
    const before = await stockOf(sku.scent);
    const results = await Promise.all(guests.map((g, i) => place(g, payloads[i])));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    const lost = results.find((r) => r.status === 409).body.error;
    expect(lost.code).toBe('QUOTE_CHANGED');
    expect(lost.details.quote).toMatchObject({ total: '980.00', coupon: { reason: 'used_up' } });
    expect(await stockOf(sku.scent)).toBe(before - 1);
    const uses = () =>
      count(
        'SELECT COUNT(*) AS n FROM promotion_redemptions WHERE promotion_id = ? AND released_at IS NULL',
        [id],
      );
    expect(await uses()).toBe(1);

    const winner = results.find((r) => r.status === 201).body.order.orderNumber;
    ok(
      await staff.owner.patch(admin(biz.noksha, `/orders/${await idOf(winner)}/status`), {
        status: 'cancelled',
      }),
    );
    expect(await uses()).toBe(0);
    await order(guests[0], [line('oud-attar')], { code: 'LASTONE' });
    expect(await uses()).toBe(1);
    await setPromotion(id, 'archived');
  });

  it('keeps a per-customer limit for signed-in customers only', async () => {
    const id = await promotion({
      code: 'ONCE',
      kind: 'fixed',
      percent: null,
      amount: '50',
      perCustomerLimit: 1,
    });
    const guest = await browser(app);
    const ask = async (client) =>
      ok(await client.post(shop('/checkout/quote'), { items: [line('oud-attar')], code: 'ONCE' }))
        .quote.coupon;
    expect(await ask(guest)).toMatchObject({ applied: false, reason: 'sign_in' });
    const [a, b] = [await shopper(), await shopper()];
    const [one, two] = [
      await body(a.client, [line('oud-attar')], { code: 'ONCE' }),
      await body(a.client, [line('oud-attar')], { code: 'ONCE' }),
    ];
    const results = await Promise.all([place(a.client, one), place(a.client, two)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await ask(a.client)).toMatchObject({ applied: false, reason: 'customer_limit' });
    expect(await ask(b.client)).toMatchObject({ applied: true });
    await setPromotion(id, 'archived');
  });
});

describe('customers and their orders', () => {
  it('shows an order only to the account that placed it, never by matching contact details', async () => {
    const guest = await browser(app);
    const contact = { name: 'Nusrat Jahan', phone: '01711-000111', email: null };
    const guestOrder = await order(guest, [line('oud-attar')], { contact });
    const [a, b] = [await shopper(), await shopper()];
    // Same phone as the guest, even the same customer record for staff: still not their order.
    const mine = await order(a.client, [line('oud-attar')], { contact });
    const listed = ok(await a.client.get(shop('/account/orders')));
    expect(listed.items.map((o) => o.orderNumber)).toEqual([mine.order.orderNumber]);
    expect(ok(await b.client.get(shop('/account/orders'))).items).toEqual([]);

    const detail = ok(await a.client.get(shop(`/account/orders/${mine.order.orderNumber}`)));
    expect(detail.order.shipTo).toMatchObject({
      phone: '01711000111',
      address: 'House 12, Road 5',
      email: a.email,
    });
    expect(detail.order).not.toHaveProperty('id');
    for (const [client, number] of [
      [b.client, mine.order.orderNumber],
      [a.client, guestOrder.order.orderNumber],
    ])
      expect((await client.get(shop(`/account/orders/${number}`))).status).toBe(404);
    expect((await guest.get(shop('/account/orders'))).status).toBe(401);
    // Staff cookies are not a customer session.
    expect((await staff.owner.get(shop('/account/orders'))).status).toBe(401);
    // Nobody can claim an account in the request.
    const forged = await place(guest, {
      ...(await body(guest, [line('oud-attar')])),
      customerAccountId: '1',
    });
    expect(forged.status).toBe(400);
    // Another shopper cannot replay someone's key into their order.
    const payload = await body(a.client, [line('oud-attar')]);
    ok(await place(a.client, payload), 201);
    expect((await place(b.client, payload)).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('keeps the address of an order when the saved address changes later', async () => {
    const { client } = await shopper();
    const saved = ok(
      await client.post(shop('/account/addresses'), {
        recipientName: 'Nusrat Jahan',
        phone: '01711000111',
        line: 'House 12, Road 5',
        city: 'Dhaka',
      }),
      201,
    ).address;
    const placed = await order(client, [line('oud-attar')]);
    ok(await client.patch(shop(`/account/addresses/${saved.id}`), { line: 'New House 99' }));
    const { order: seen } = ok(
      await client.get(shop(`/account/orders/${placed.order.orderNumber}`)),
    );
    expect(seen.shipTo.address).toBe('House 12, Road 5');
  });

  it('requires an account when the owner turns guest checkout off, also mid-checkout', async () => {
    const guest = await browser(app);
    const payload = await body(guest, [line('oud-attar')]);
    const [closed] = await Promise.all([saveSettings({ guestCheckout: false })]);
    expect(closed.guestCheckout).toBe(false);
    expect(ok(await guest.get(shop(''))).store.checkout).toEqual({ guest: false });
    const refused = await place(guest, payload);
    expect(refused.status).toBe(401);
    expect(refused.body.error.code).toBe('SIGN_IN_REQUIRED');
    const quote = ok(
      await guest.post(shop('/checkout/quote'), { items: [line('oud-attar')] }),
    ).quote;
    expect(quote.signInRequired).toBe(true);
    const { client } = await shopper();
    await order(client, [line('oud-attar')]);
    await saveSettings();
  });

  it('does not turn an ended session into a guest order', async () => {
    const { client, email } = await shopper();
    const payload = await body(client, [line('oud-attar')]);
    await pool.execute(
      `DELETE FROM customer_sessions s USING customer_accounts a WHERE a.id = s.account_id AND a.email = ?`,
      [email],
    );
    const res = await place(client, payload);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('CUSTOMER_UNAUTHENTICATED');
    expect(
      await count('SELECT COUNT(*) AS n FROM orders WHERE request_key = ?', [payload.requestKey]),
    ).toBe(0);
  });

  it('keeps order history readable after the store closes, and nothing else', async () => {
    const { client, email } = await shopper();
    const placed = await order(client, [line('oud-attar')]);
    await publish('draft');
    const list = ok(await client.get(shop('/account/orders')));
    expect(list.store).toEqual({ name: 'Noksha', open: false });
    ok(await client.get(shop(`/account/orders/${placed.order.orderNumber}`)));
    const again = await browser(app);
    ok(await again.post(shop('/account/login'), { email, password: SHOPPER_PASSWORD }));
    expect(ok(await again.get(shop('/account/orders'))).items).toHaveLength(1);
    expect((await client.get(shop('/account/addresses'))).status).toBe(404);
    expect((await client.get(shop(''))).status).toBe(404);
    expect(
      (
        await again.post(shop('/account/register'), {
          name: 'Late',
          email: uniqueEmail('late'),
          password: SHOPPER_PASSWORD,
        })
      ).status,
    ).toBe(404);
    // A store that was never open stays unknown.
    ok(
      await staff.outsider.put(admin(biz.outsider, '/storefront'), {
        ...settings(),
        slug: 'never-open',
      }),
    );
    const hidden = await again.get(api('/storefronts/never-open/account/session'));
    expect(hidden.status).toBe(404);
    await publish('published');
  });
});
