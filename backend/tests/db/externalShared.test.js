import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processBatch } from '../../src/modules/external/external.worker.js';
import * as woo from '../../src/modules/external/woo.js';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E06 gate: external variants, items whose stock belongs to the owner's other
// business, conflict reasons, missed-order checks, and the promise that an external order opens
// nothing to a store account and touches nothing in the shop editor. WooCommerce is a stubbed
// fetch; no provider is contacted. Synthetic data.

const ORIGIN = 'https://shop.example.org';
const CREDENTIALS = {
  provider: 'woo',
  action: 'connect',
  origin: ORIGIN,
  key: 'ck_' + 'a'.repeat(40),
  secret: 'cs_' + 'b'.repeat(40),
};
const PHONE = '01711-000222';
const api = (path) => `/api/v1${path}`;
const at = (businessId, path) => api(`/businesses/${businessId}${path}`);

let db;
let config;
let app;
let owner;
let shop;
let supplier;
let hook;
let custom;
const sku = {};
const remote = {};

function ok(res, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
}
const stores = (body) => owner.post(at(shop, '/external-stores'), body);
const connection = async (provider) =>
  ok(await owner.get(at(shop, '/external-stores'))).connections.find(
    (c) => c.provider === provider,
  );
const event = async (provider, remoteId) =>
  (await connection(provider)).events.find((e) => e.remoteId === remoteId);
const batch = () => processBatch(db, config);
const stockOf = async (id) =>
  Number((await db.execute('SELECT stock_qty n FROM products WHERE id=?', [id]))[0][0].n);
const orderCount = async () =>
  Number((await db.execute("SELECT COUNT(*) n FROM orders WHERE source='external'"))[0][0].n);

async function addProduct(businessId, name, code, stockQty) {
  const { product } = ok(
    await owner.post(at(businessId, '/products'), {
      name,
      sku: code,
      price: '900',
      cost: '400',
      stockQty,
    }),
    201,
  );
  return product.id;
}

const wooOrder = (id, lines, extra = {}) => {
  const total = lines.reduce((n, l) => n + Number(l.total), 0);
  return {
    id,
    date_modified_gmt: '2025-02-01T10:00:00',
    currency: 'BDT',
    status: 'processing',
    total: total.toFixed(2),
    discount_total: '0.00',
    shipping_total: '0.00',
    total_tax: '0.00',
    fee_lines: [],
    line_items: lines,
    shipping: {
      first_name: 'Rina',
      last_name: 'Akter',
      address_1: 'House 1',
      address_2: '',
      city: 'Dhaka',
      phone: PHONE,
    },
    billing: { email: 'rina@example.test', phone: PHONE },
    ...extra,
  };
};
const line = (product_id, variation_id, code, quantity, unit) => ({
  product_id,
  variation_id,
  sku: code,
  quantity,
  subtotal: (unit * quantity).toFixed(2),
  total: (unit * quantity).toFixed(2),
});
function sendWoo(data) {
  const body = JSON.stringify(data);
  return request(app)
    .post(api('/webhooks/woocommerce?connection=' + hook.publicId))
    .type('json')
    .set('X-WC-Webhook-Signature', createHmac('sha256', hook.issued).update(body).digest('base64'))
    .send(body);
}
function sendCustom(data) {
  const body = JSON.stringify(data);
  const ts = String(Math.floor(Date.now() / 1000));
  return request(app)
    .post(api('/external/orders?connection=' + custom.publicId))
    .type('json')
    .set({
      Authorization: 'Bearer ' + custom.issued,
      'X-NexOps-Timestamp': ts,
      'X-NexOps-Signature': createHmac('sha256', custom.issued)
        .update(ts + '.' + body)
        .digest('hex'),
    })
    .send(body);
}
const share = async () =>
  ok(
    await owner.post(at(shop, '/storefront/listings'), {
      sourceBusinessId: supplier,
      productIds: [sku.scent, sku.twin],
    }),
  );
const listingId = async (productId) =>
  String(
    (await db.execute('SELECT id FROM store_listings WHERE product_id=?', [productId]))[0][0].id,
  );
const preview = async (extra = {}) =>
  ok(await stores({ provider: 'woo', action: 'preview', page: 1, ...extra })).products;
const confirm = (p) =>
  stores({
    provider: 'woo',
    action: 'map',
    id: p.id,
    ...(p.variantId ? { variantId: p.variantId } : {}),
    preview: p.preview,
    mode: p.decision,
  });

beforeAll(async () => {
  db = createTestPool();
  await freshMigratedDatabase(db);
  ({ app, config } = buildDbApp(db, {
    mailer: createMemoryMailer(),
    overrides: {
      COMMERCE_ENCRYPTION_KEY: Buffer.alloc(32, 6).toString('base64'),
      WOO_ALLOWED_ORIGINS: ORIGIN,
      CUSTOMER_REGISTRATIONS_PER_HOUR: '1000',
    },
  }));
  owner = await browser(app);
  ok(
    await owner.post(api('/auth/register'), {
      name: 'Owner',
      email: uniqueEmail('e06'),
      password: STRONG_PASSWORD,
    }),
    201,
  );
  shop = ok(await owner.post(api('/businesses'), { name: 'Noksha' }), 201).business.id;
  supplier = ok(await owner.post(api('/businesses'), { name: 'Elora' }), 201).business.id;
  sku.medium = await addProduct(shop, 'Panjabi M', 'PANJ-M', 10);
  sku.large = await addProduct(shop, 'Panjabi L', 'PANJ-L', 10);
  sku.ownTwin = await addProduct(shop, 'Own twin', 'TWIN', 10);
  sku.scent = await addProduct(supplier, 'Oud Attar', 'OUD', 10);
  sku.twin = await addProduct(supplier, 'Shared twin', 'TWIN', 10);
  sku.secret = await addProduct(supplier, 'Not shared', 'PRIVATE', 10);
  await share();

  remote.products = [
    { id: 50, name: 'Panjabi', type: 'variable', sku: '', price: '900' },
    { id: 60, name: 'Oud Attar 50 ml', type: 'simple', sku: 'OUD', price: '950' },
    { id: 61, name: 'Twin', type: 'simple', sku: 'TWIN', price: '100' },
    { id: 62, name: 'Case', type: 'simple', sku: 'panj-m', price: '100' },
    { id: 63, name: 'Unshared', type: 'simple', sku: 'PRIVATE', price: '100' },
    { id: 64, name: 'Bundle', type: 'grouped', sku: 'B', price: '100' },
  ];
  remote.variations = [
    { id: 51, sku: 'PANJ-M', price: '900', attributes: [{ name: 'Size', option: 'M' }] },
    { id: 52, sku: 'PANJ-L', price: '900', attributes: [{ name: 'Size', option: 'L' }] },
    { id: 53, sku: 'PANJ-XL', price: '950', attributes: [{ name: 'Size', option: 'XL' }] },
  ];
  remote.orders = [];
  vi.spyOn(woo, 'testShop').mockResolvedValue();
  vi.spyOn(woo, 'wooGet').mockImplementation(async (_config, _auth, path) => {
    const [, variation] = /^products\/50\/variations\/(\d+)$/.exec(path) ?? [];
    if (variation) return remote.variations.find((v) => v.id === Number(variation));
    if (path.startsWith('products/50/variations?')) return remote.variations;
    if (path.startsWith('products?')) return remote.products;
    if (path.startsWith('orders?')) return remote.orders;
    const [, id] = /^products\/(\d+)/.exec(path) ?? [];
    return remote.products.find((p) => p.id === Number(id));
  });
  hook = ok(await stores(CREDENTIALS));
  custom = ok(await stores({ provider: 'custom', action: 'connect' }));
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  await resetTestDatabase(db);
  await db.end();
});

describe('mapping', () => {
  it('explains every product: variants, shared stock, conflicts and what is not shared', async () => {
    const list = await preview();
    expect(list.map((p) => [p.name, p.decision, p.reason])).toEqual([
      ['Panjabi', 'variants', undefined],
      ['Oud Attar 50 ml', 'map', undefined],
      ['Twin', 'conflict', 'ambiguous'],
      ['Case', 'conflict', 'sku_case'],
      // Another business's SKU that was never shared looks like any unknown product.
      ['Unshared', 'import', undefined],
      [undefined, 'unsupported', undefined],
    ]);
    expect(list[1]).toMatchObject({ local: 'Oud Attar', localSource: 'Elora' });
    expect(list[4]).not.toHaveProperty('local');
    ok(await confirm(list[1]));
    const again = (await preview())[1];
    expect(again).toMatchObject({ decision: 'conflict', reason: 'mapped' });
    const refused = await confirm({ ...list[1] });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('MAPPING_CONFLICT');
  });

  it('gives each external variant its own local SKU', async () => {
    const [medium, large, extra] = await preview({ productId: '50' });
    expect([medium, large, extra].map((v) => [v.variantId, v.name, v.decision])).toEqual([
      ['51', 'Panjabi - M', 'map'],
      ['52', 'Panjabi - L', 'map'],
      ['53', 'Panjabi - XL', 'import'],
    ]);
    ok(await confirm(medium));
    ok(await confirm(large));
    ok(await confirm(extra));
    // Two remote items can never share one SKU.
    const taken = await stores({
      provider: 'custom',
      action: 'map',
      id: 'P',
      variantId: 'M',
      sku: 'PANJ-M',
    });
    ok(taken);
    const second = await stores({
      provider: 'custom',
      action: 'map',
      id: 'P',
      variantId: 'L',
      sku: 'PANJ-M',
    });
    expect(second.body.error).toMatchObject({ code: 'MAPPING_CONFLICT' });
    expect(second.body.error.message).toMatch(/already uses this SKU/);
    const unknown = await stores({ provider: 'custom', action: 'map', id: 'Q', sku: 'PRIVATE' });
    expect(unknown.body.error.message).toMatch(/No item in your store/);
  });

  it('keeps an imported product out of the store and its editor until it is published', async () => {
    const [[draft]] = await db.execute(
      "SELECT status,stock_qty,storefront_visible FROM products WHERE business_id=? AND sku='PANJ-XL'",
      [shop],
    );
    expect(draft).toMatchObject({ status: 'draft', stock_qty: 0 });
    expect(Number(draft.storefront_visible)).toBe(0);
    const mappings = (await connection('woo')).mappings;
    expect(mappings.map((m) => [m.remoteId, m.variantId, m.sourceName, m.problem])).toEqual([
      ['50', '51', null, null],
      ['50', '52', null, null],
      ['50', '53', null, 'not_active'],
      ['60', null, 'Elora', null],
    ]);
  });
});

describe('orders', () => {
  it('takes one external order’s stock from the right SKUs once, whichever way it arrives', async () => {
    const before = [await stockOf(sku.medium), await stockOf(sku.large), await stockOf(sku.scent)];
    const data = wooOrder(900, [
      line(50, 51, 'PANJ-M', 2, 900),
      line(50, 52, 'PANJ-L', 1, 900),
      line(60, 0, 'OUD', 3, 950),
    ]);
    expect(ok(await sendWoo(data), 202)).toEqual({ duplicate: false });
    expect(ok(await sendWoo(data), 202)).toEqual({ duplicate: true });
    await Promise.all([batch(), batch()]);
    // The same order seen by the missed-order check, then an older delivery.
    remote.orders = [data];
    expect(ok(await stores({ provider: 'woo', action: 'sweep', page: 1 }))).toMatchObject({
      received: 0,
      duplicates: 1,
    });
    ok(
      await sendWoo({ ...data, status: 'pending', date_modified_gmt: '2025-01-31T10:00:00' }),
      202,
    );
    await batch();

    expect(await event('woo', '900')).toMatchObject({
      state: 'ignored',
      failure: 'OLDER_VERSION',
      remoteStatus: 'processing',
    });
    expect(await orderCount()).toBe(1);
    expect([await stockOf(sku.medium), await stockOf(sku.large), await stockOf(sku.scent)]).toEqual(
      [before[0] - 2, before[1] - 1, before[2] - 3],
    );
    const [lines] = await db.execute(
      `SELECT i.product_id,i.source_business_id,i.listing_id,i.unit_price,m.business_id mb,m.delta_qty
         FROM orders o JOIN order_items i ON i.order_id=o.id JOIN inventory_movements m ON m.order_item_id=i.id
        WHERE o.source='external' AND i.product_id=?`,
      [sku.scent],
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ unit_price: '950.00', delta_qty: -3 });
    expect(String(lines[0].source_business_id)).toBe(supplier);
    expect(String(lines[0].mb)).toBe(supplier);
    expect(String(lines[0].listing_id)).toBe(await listingId(sku.scent));
  });

  it('never sells a variant through its parent’s mapping', async () => {
    ok(await stores({ provider: 'custom', action: 'map', id: 'S', sku: 'PANJ-L' }));
    const data = {
      id: 'C-1',
      updatedAt: '2025-02-01T00:00:00Z',
      status: 'pending',
      currency: 'BDT',
      total: '100',
      deliveryFee: '0',
      discount: '0',
      items: [{ id: 'S', variantId: 'L', sku: 'PANJ-L', quantity: 1, unitPrice: '100' }],
    };
    ok(await sendCustom(data), 202);
    await batch();
    expect(await event('custom', 'C-1')).toMatchObject({
      state: 'failed',
      failure: 'MAPPING_REQUIRED',
    });
  });

  it('stops selling a shared item when its grant ends and recovers by replay, once', async () => {
    const before = await stockOf(sku.scent);
    ok(await owner.delete(at(shop, `/storefront/listings/${await listingId(sku.scent)}`)));
    ok(await sendWoo(wooOrder(901, [line(60, 0, 'OUD', 1, 950)])), 202);
    await batch();
    const failed = await event('woo', '901');
    expect(failed).toMatchObject({ state: 'failed', failure: 'GRANT_ENDED' });
    expect((await connection('woo')).counts).toMatchObject({ failed: 1 });
    expect((await connection('woo')).mappings.at(-1)).toMatchObject({ problem: 'grant_ended' });
    expect(await stockOf(sku.scent)).toBe(before);

    await share();
    ok(await stores({ provider: 'woo', action: 'replay', eventId: failed.id }));
    await Promise.all([batch(), batch()]);
    expect(await event('woo', '901')).toMatchObject({ state: 'done' });
    expect(await stockOf(sku.scent)).toBe(before - 1);
    expect((await stores({ provider: 'woo', action: 'replay', eventId: failed.id })).status).toBe(
      409,
    );
  });

  it('finds orders whose webhook never arrived and notes unsupported ones once', async () => {
    remote.orders = [
      wooOrder(902, [line(50, 51, 'PANJ-M', 1, 900)]),
      wooOrder(903, [line(50, 51, 'PANJ-M', 1, 900)], { total_tax: '15.00' }),
    ];
    const sweep = async () => ok(await stores({ provider: 'woo', action: 'sweep', page: 1 }));
    expect(await sweep()).toEqual({ received: 1, duplicates: 0, rejected: 1, more: false });
    expect(await sweep()).toEqual({ received: 0, duplicates: 1, rejected: 1, more: false });
    await batch();
    expect(await event('woo', '902')).toMatchObject({ state: 'done' });
    const notes = (await connection('woo')).events.filter((e) => e.remoteId === '903');
    expect(notes).toMatchObject([{ state: 'review', failure: 'INVALID_SNAPSHOT' }]);
  });
});

describe('what an external order never does', () => {
  it('opens no order to a store account with the same contact details, and stores no email', async () => {
    ok(
      await owner.put(at(shop, '/storefront'), {
        slug: 'noksha-e06',
        accentColor: '#b4471f',
        deliveryOptions: [{ kind: 'standard', label: 'Standard', fee: '80', eta: '2 days' }],
        aiChatEnabled: false,
      }),
    );
    ok(await owner.patch(at(shop, `/storefront/products/${sku.medium}`), { visible: true }));
    ok(await owner.patch(at(shop, '/storefront/status'), { status: 'published' }));
    const store = (path) => api('/storefronts/noksha-e06' + path);
    const shopper = await browser(app);
    ok(
      await shopper.post(store('/account/register'), {
        name: 'Rina Akter',
        email: 'rina@example.test',
        password: 'shopper secret 42',
      }),
      201,
    );
    expect(ok(await shopper.get(store('/account/orders'))).items).toEqual([]);
    const [rows] = await db.execute(
      `SELECT o.customer_account_id,o.shipping_email,o.referral_link_id,c.email
         FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.source='external'`,
    );
    expect(rows.length).toBe(3);
    for (const row of rows) expect(Object.values(row).every((value) => value === null)).toBe(true);
    const [[stored]] = await db.execute(
      "SELECT COUNT(*) n FROM audit_logs WHERE CAST(safe_metadata AS CHAR) LIKE '%rina@%'",
    );
    expect(Number(stored.n)).toBe(0);
  });

  it('is not triggered by an order placed in the store', async () => {
    const [[before]] = await db.execute('SELECT COUNT(*) n FROM external_events');
    const store = (path) => api('/storefronts/noksha-e06' + path);
    const guest = await browser(app);
    const [product] = ok(await guest.get(store('/products'))).items;
    const items = [{ slug: product.slug, quantity: 1 }];
    const { quote } = ok(await guest.post(store('/checkout/quote'), { items }));
    const deliveryOptionId = quote.deliveryOptions[0].id;
    ok(
      await guest.post(store('/orders'), {
        requestKey: 'e06-referral-order-0001',
        items,
        deliveryOptionId,
        contact: { name: 'Guest', phone: '01711-000333', email: null },
        address: { line: 'House 2', city: 'Dhaka', area: null },
        note: null,
        ref: 'some-page',
        expectedTotal: '980.00',
      }),
      201,
    );
    await batch();
    const [[after]] = await db.execute('SELECT COUNT(*) n FROM external_events');
    expect(after.n).toBe(before.n);
    expect(await orderCount()).toBe(3);
  });
});

describe('the last units, wanted by the store and the website at once', () => {
  it('sells them to one buyer only, with one stock movement', async () => {
    const listing = await listingId(sku.scent);
    ok(await owner.patch(at(shop, `/storefront/listings/${listing}`), { published: true }));
    const store = (path) => api('/storefronts/noksha-e06' + path);
    const guest = await browser(app);
    const item = ok(await guest.get(store('/products'))).items.find((p) => p.name === 'Oud Attar');
    const items = [{ slug: item.slug, quantity: 2 }];
    const moves = async () =>
      (
        await db.execute(
          'SELECT business_id, delta_qty FROM inventory_movements WHERE product_id=? ORDER BY id',
          [sku.scent],
        )
      )[0];

    for (const round of [1, 2, 3, 4]) {
      await db.execute('UPDATE products SET stock_qty=2 WHERE id=?', [sku.scent]);
      const before = (await moves()).length;
      const { quote } = ok(await guest.post(store('/checkout/quote'), { items }));
      const remoteId = String(950 + round);
      ok(await sendWoo(wooOrder(Number(remoteId), [line(60, 0, 'OUD', 2, 950)])), 202);

      const [placed] = await Promise.all([
        guest.post(store('/orders'), {
          requestKey: `e08-last-units-000${round}`,
          items,
          deliveryOptionId: quote.deliveryOptions[0].id,
          contact: { name: 'Guest', phone: '01711-000444', email: null },
          address: { line: 'House 3', city: 'Dhaka', area: null },
          note: null,
          expectedTotal: quote.total,
        }),
        batch(),
      ]);

      const { state } = await event('woo', remoteId);
      expect([placed.status === 201, state === 'done'].filter(Boolean)).toHaveLength(1);
      if (placed.status !== 201) expect(placed.status).toBe(409);
      expect(await stockOf(sku.scent)).toBe(0);
      const added = (await moves()).slice(before);
      expect(added).toHaveLength(1);
      expect(added[0].delta_qty).toBe(-2);
      expect(String(added[0].business_id)).toBe(supplier);
      // A queued website order must not take the units of a later round.
      if (state !== 'done')
        await db.execute("UPDATE external_events SET state='ignored' WHERE remote_id=?", [
          remoteId,
        ]);
    }
  });
});
