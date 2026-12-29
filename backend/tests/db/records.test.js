import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readSheet } from '../fixtures/xlsx.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// The owner's records: registered accounts, cancellations, sold and defective products, and their
// Excel files. A second store with its own shopper is the negative control. Synthetic data only.

const api = (path) => `/api/v1${path}`;
const PASSWORD = 'shopper secret 42';
const today = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 10);

let pool;
let app;
const staff = {};
const ids = {};
const store = {};
const product = {};
let seq = 0;

function ok(res, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
}
const admin = (path, id = store.main.id) => api(`/businesses/${id}${path}`);

async function register(name) {
  const client = await browser(app);
  const { user } = ok(
    await client.post(api('/auth/register'), {
      name,
      email: uniqueEmail(name),
      password: STRONG_PASSWORD,
    }),
    201,
  );
  staff[name] = client;
  ids[name] = user.id;
}
async function openStore(client, name, slug) {
  const id = ok(await client.post(api('/businesses'), { name }), 201).business.id;
  ok(
    await client.put(admin('/storefront', id), {
      slug,
      accentColor: '#b4471f',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
    }),
  );
  const { storefront } = ok(
    await client.patch(admin('/storefront/status', id), { status: 'published' }),
  );
  return { id, slug, option: storefront.deliveryOptions[0].id };
}
async function addProduct(client, businessId, name, sku, price, extra = {}) {
  const { id } = ok(
    await client.post(admin('/products', businessId), { name, sku, price, stockQty: 50, ...extra }),
    201,
  ).product;
  ok(await client.patch(admin(`/storefront/products/${id}`, businessId), { visible: true }));
  return id;
}
async function shopper(name, at = store.main, phone = null) {
  const client = await browser(app);
  const email = uniqueEmail('shopper');
  ok(
    await client.post(api(`/storefronts/${at.slug}/account/register`), {
      name,
      email,
      password: PASSWORD,
    }),
    201,
  );
  if (phone)
    await pool.execute('UPDATE customer_accounts SET phone=? WHERE email=?', [phone, email]);
  return { client, email, name };
}
/** A store order by a signed-in shopper: { id, number }. */
async function buy(who, items, { phone, at = store.main } = {}) {
  const path = (p) => api(`/storefronts/${at.slug}${p}`);
  const { quote } = ok(
    await who.client.post(path('/checkout/quote'), { items, deliveryOptionId: at.option }),
  );
  const { order } = ok(
    await who.client.post(path('/orders'), {
      requestKey: `records-${Date.now()}-${(seq += 1)}-abcdef`,
      items,
      deliveryOptionId: at.option,
      contact: { name: who.name, phone, email: null },
      address: { line: 'House 1', city: 'Dhaka', area: 'Mirpur' },
      note: null,
      expectedTotal: quote.total,
    }),
    201,
  );
  const [[row]] = await pool.execute('SELECT id FROM orders WHERE order_number=?', [
    order.orderNumber,
  ]);
  return { id: String(row.id), number: order.orderNumber };
}
const setStatus = async (order, ...changes) => {
  for (const change of changes)
    ok(
      await staff.owner.patch(
        admin(`/orders/${order.id}/status`),
        typeof change === 'string' ? { status: change } : change,
      ),
    );
};
const DELIVERED = ['confirmed', 'processing', 'shipped', 'delivered'];
const ask = async (who, order, body) =>
  ok(
    await who.client.post(
      api(`/storefronts/${store.main.slug}/account/orders/${order.number}/requests`),
      body,
    ),
    201,
  ).order.requests.at(-1);
const itemsOf = async (order) =>
  ok(await staff.owner.get(admin(`/orders/${order.id}`))).order.items;

const binary = (res, done) => {
  const parts = [];
  res.on('data', (part) => parts.push(part));
  res.on('end', () => done(null, Buffer.concat(parts)));
};
const download = (client, kind, body = {}, id = store.main.id) =>
  client.agent
    .post(admin(`/exports/${kind}`, id))
    .set({ Origin: TEST_ORIGIN, 'X-CSRF-Token': client.csrf })
    .send(body)
    .buffer(true)
    .parse(binary);
async function sheet(kind, body) {
  const res = await download(staff.owner, kind, body);
  expect(res.status, String(res.body)).toBe(200);
  return readSheet(res.body);
}

let nadia;
let karim;

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, {
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', CUSTOMER_REGISTRATIONS_PER_HOUR: '1000' },
  }));
  for (const name of ['owner', 'manager', 'agent', 'viewer', 'outsider']) await register(name);
  store.main = await openStore(staff.owner, 'Records Store', 'records-store');
  store.other = await openStore(staff.outsider, 'Other Store', 'other-store');
  for (const role of ['manager', 'agent', 'viewer'])
    await pool.execute(
      "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, 'active')",
      [store.main.id, ids[role], role],
    );
  const main = [staff.owner, store.main.id];
  product.shirt = await addProduct(...main, 'Linen Shirt', 'R-SHIRT', '1000', {
    category: 'Shirts',
    cost: '400',
  });
  product.cap = await addProduct(...main, 'Cap', 'R-CAP', '300');
  await addProduct(staff.outsider, store.other.id, 'Secret Lamp', 'O-LAMP', '700');

  nadia = await shopper('Nadia Rahman', store.main, '01711000111');
  karim = await shopper('Karim Uddin');
  await shopper('Never Ordered');
  const stranger = await shopper('Stranger', store.other);
  const lamp = [{ slug: 'secret-lamp', quantity: 1 }];
  const foreign = await buy(stranger, lamp, { phone: '01999000000', at: store.other });
  ok(
    await staff.outsider.patch(admin(`/orders/${foreign.id}/status`, store.other.id), {
      status: 'cancelled',
    }),
  );
}, 90_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('cancelled orders', () => {
  it('lists people who cancelled, apart from what the store cancelled itself', async () => {
    const one = [{ slug: 'linen-shirt', quantity: 1 }];
    const phone = '01711000111';
    const asked = await buy(nadia, one, { phone });
    const request = await ask(nadia, asked, {
      kind: 'cancel',
      reason: 'too_slow',
      note: '=1+1 bought elsewhere',
    });
    ok(
      await staff.owner.post(admin(`/orders/${asked.id}/requests/${request.id}/decision`), {
        decision: 'approved',
      }),
    );
    await setStatus(await buy(nadia, one, { phone }), { status: 'cancelled', note: 'No answer' });
    await buy(nadia, one, { phone });
    await setStatus(await buy(karim, one, { phone: '01811000222' }), 'cancelled');
    // A declined request is not a cancellation.
    const kept = await buy(karim, one, { phone: '01811000222' });
    const refused = await ask(karim, kept, { kind: 'cancel', reason: 'other', note: null });
    ok(
      await staff.owner.post(admin(`/orders/${kept.id}/requests/${refused.id}/decision`), {
        decision: 'declined',
      }),
    );

    const all = ok(await staff.manager.get(admin('/cancellations')));
    expect(all).toMatchObject({
      total: 2,
      summary: { orders: 3, askedByCustomer: 1, value: '3240.00', currency: 'BDT' },
    });
    expect(all.items.map((c) => [c.name, c.cancelled, c.askedByCustomer, c.orders])).toEqual([
      ['Nadia Rahman', 2, 1, 3],
      ['Karim Uddin', 1, 0, 2],
    ]);
    expect(all.items[0]).toMatchObject({
      phone: expect.stringContaining('1711000111'),
      lastReason: 'too_slow',
      value: '2160.00',
    });
    expect(all.items[1].lastReason).toBeNull();

    const names = async (query) =>
      ok(await staff.owner.get(admin(`/cancellations?${query}`))).items.map((c) => c.name);
    expect(await names('by=customer')).toEqual(['Nadia Rahman']);
    expect(await names('by=store')).toEqual(['Nadia Rahman', 'Karim Uddin']);
    expect(await names('search=karim')).toEqual(['Karim Uddin']);
    expect(await names('search=%25')).toEqual([]);
    expect(await names('page=2&pageSize=1')).toEqual(['Karim Uddin']);

    const rows = await sheet('cancellations');
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.Order === asked.number)).toMatchObject({
      Customer: 'Nadia Rahman',
      'Asked by': 'Customer',
      Reason: 'Delivery takes too long',
      "Customer's note": '=1+1 bought elsewhere',
      'Order total': '1080.00',
      'Cancelled by this customer': '2',
    });
    expect(rows.find((r) => r['Staff note'] === 'No answer')['Asked by']).toBe('Store');
  });
});

describe('registered accounts', () => {
  it('shows who registered, also without an order, and never a password hash', async () => {
    const res = await staff.manager.get(admin('/customer-accounts'));
    const { items, total } = ok(res);
    expect(total).toBe(3);
    expect(items.map((a) => a.name)).toEqual(['Never Ordered', 'Karim Uddin', 'Nadia Rahman']);
    expect(items[0]).toMatchObject({ orders: 0, emailConfirmed: false, status: 'active' });
    expect(items[2]).toMatchObject({ email: nadia.email, orders: 3, cancelledOrders: 2 });
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash|\$2[aby]\$/i);

    const found = ok(await staff.owner.get(admin(`/customer-accounts?search=${karim.email}`)));
    expect(found.items.map((a) => a.name)).toEqual(['Karim Uddin']);

    const rows = await sheet('accounts');
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      Name: 'Nadia Rahman',
      Email: nadia.email,
      Phone: '01711000111',
      'Email confirmed': 'No',
      Orders: '3',
    });
    expect(JSON.stringify(rows)).not.toMatch(/\$2[aby]\$/);
  });
});

describe('sold and defective products', () => {
  it('counts units that were kept, and finds damage from every place it is recorded', async () => {
    const basket = [
      { slug: 'linen-shirt', quantity: 3 },
      { slug: 'cap', quantity: 2 },
    ];
    const before = ok(await staff.owner.get(admin('/sold-products')));
    const soldBefore = before.items.find((p) => p.productId === product.shirt).units;

    // Part of an order comes back damaged and is not put back on the shelf.
    const partly = await buy(nadia, basket, { phone: '01711000111' });
    await setStatus(partly, ...DELIVERED);
    const lines = await itemsOf(partly);
    const line = (name) => lines.find((l) => l.productName === name).id;
    ok(
      await staff.owner.post(admin(`/orders/${partly.id}/returns`), {
        items: [{ itemId: line('Linen Shirt'), returnedQuantity: 1 }],
        restock: false,
        returnReason: 'damaged',
        note: 'Torn sleeve',
      }),
    );
    ok(
      await staff.owner.post(admin(`/orders/${partly.id}/returns`), {
        items: [{ itemId: line('Cap'), returnedQuantity: 1 }],
        returnReason: 'changed_mind',
      }),
    );
    // A whole order comes back damaged.
    const whole = await buy(karim, [{ slug: 'cap', quantity: 2 }], { phone: '01811000222' });
    await setStatus(whole, ...DELIVERED, {
      status: 'returned',
      restock: true,
      returnReason: 'damaged',
    });
    // The customer reports damage; the item is not back yet.
    const reported = await buy(karim, [{ slug: 'cap', quantity: 1 }], { phone: '01811000222' });
    await setStatus(reported, ...DELIVERED);
    const [cap] = await itemsOf(reported);
    await ask(karim, reported, {
      kind: 'return',
      reason: 'damaged',
      note: 'Broken buckle',
      items: [{ itemId: cap.id, quantity: 1 }],
    });
    // Staff find broken stock on the shelf; other adjustments are not defects.
    for (const [deltaQty, reason] of [
      [-2, 'Damaged or faulty'],
      [-1, 'Counted again'],
      [3, 'Damaged items replaced'],
    ])
      ok(
        await staff.owner.post(admin('/inventory/adjustments'), {
          productId: product.shirt,
          deltaQty,
          reason,
        }),
        201,
      );

    const { items, summary, total } = ok(await staff.manager.get(admin('/defects')));
    expect(summary).toEqual({ units: 6, returned: 3, reported: 1, stock: 2 });
    expect(total).toBe(4);
    const by = (state) => items.filter((d) => d.state === state);
    expect(by('stock')).toMatchObject([{ name: 'Linen Shirt', units: 2, orderId: null }]);
    expect(by('reported')).toMatchObject([
      { name: 'Cap', units: 1, orderNumber: reported.number, note: 'Broken buckle' },
    ]);
    expect(by('returned')).toMatchObject([
      { name: 'Cap', sku: 'R-CAP', units: 2, orderNumber: whole.number, restocked: true },
      {
        name: 'Linen Shirt',
        units: 1,
        note: 'Torn sleeve',
        restocked: false,
        value: '1000.00',
        customerName: 'Nadia Rahman',
      },
    ]);
    expect(new Set(items.map((d) => d.id)).size).toBe(4);

    const sold = ok(await staff.owner.get(admin('/sold-products')));
    const shirt = sold.items.find((p) => p.productId === product.shirt);
    expect(shirt).toMatchObject({ units: soldBefore + 2, returned: 1, category: 'Shirts' });
    // One cap kept from the first order and one from the reported order; the returned order is out.
    expect(sold.items.find((p) => p.productId === product.cap)).toMatchObject({
      units: 2,
      returned: 1,
      value: '600.00',
    });

    const range = { from: today, to: today };
    const defects = await sheet('defects', range);
    expect(defects).toHaveLength(4);
    expect(defects.find((d) => d.Note === 'Torn sleeve')).toMatchObject({
      Product: 'Linen Shirt',
      Units: '1',
      'Back in stock': 'No',
      'Price of these units': '1000.00',
    });
    const products = await sheet('sold-products', range);
    expect(products.find((p) => p.SKU === 'R-CAP')).toMatchObject({
      'Units sold': '2',
      'Sales value': '600.00',
    });
    const sales = await sheet('sales', range);
    const kept = sales.filter((s) => s.Order === partly.number);
    expect(kept.map((s) => [s.Product, s['Ordered units'], s.Returned, s['Sales value']])).toEqual([
      ['Linen Shirt', '3', '1', '2000.00'],
      ['Cap', '2', '1', '300.00'],
    ]);
    expect(sales.some((s) => s.Order === whole.number)).toBe(false);

    const empty = { from: '2020-01-01', to: '2020-01-31' };
    expect(await sheet('sales', empty)).toEqual([]);
    expect(await sheet('defects', empty)).toEqual([]);
  });

  it('downloads every product and customer', async () => {
    expect(await sheet('products')).toMatchObject([
      { Product: 'Cap', SKU: 'R-CAP', Price: '300.00' },
      { Product: 'Linen Shirt', Cost: '400.00', Category: 'Shirts', Status: 'Active' },
    ]);
    const customers = await sheet('customers');
    expect(customers.map((c) => c.Name).sort()).toEqual(['Karim Uddin', 'Nadia Rahman']);
    expect(customers.find((c) => c.Name === 'Nadia Rahman')).toMatchObject({
      Orders: '4',
      Cancelled: '2',
      'Order value': '4760.00',
    });
  });
});

describe('who may see and download records', () => {
  const lists = ['customer-accounts', 'cancellations', 'sold-products', 'defects'];
  const kinds = [
    'accounts',
    'customers',
    'cancellations',
    'products',
    'sold-products',
    'sales',
    'defects',
  ];

  it('refuses agents, viewers and people outside the business', async () => {
    for (const [name, status] of [
      ['agent', 403],
      ['viewer', 403],
      ['outsider', 404],
    ]) {
      for (const path of lists)
        expect((await staff[name].get(admin(`/${path}`))).status, `${name} ${path}`).toBe(status);
      for (const kind of kinds)
        expect((await download(staff[name], kind)).status, `${name} ${kind}`).toBe(status);
    }
    const anonymous = await browser(app);
    expect((await download(anonymous, 'accounts')).status).toBe(401);
  });

  it('never shows another store’s people or products', async () => {
    for (const path of lists) {
      const res = await staff.owner.get(admin(`/${path}`));
      expect(JSON.stringify(ok(res))).not.toMatch(/Stranger|Secret Lamp/);
    }
    for (const kind of kinds)
      expect(JSON.stringify(await sheet(kind))).not.toMatch(/Stranger|Secret Lamp/);
    const other = await download(staff.outsider, 'cancellations', {}, store.other.id);
    expect(readSheet(other.body)).toMatchObject([{ Customer: 'Stranger' }]);
  });

  it('sends a private file, records who took it, and checks the request', async () => {
    const res = await download(staff.manager, 'accounts');
    expect(res.headers['content-type']).toMatch(/spreadsheetml\.sheet/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="accounts.xlsx"');
    expect(res.headers['cache-control']).toBe('no-store');
    const { items } = ok(await staff.owner.get(admin('/audit?resourceType=export')));
    expect(items[0]).toMatchObject({
      action: 'data.exported',
      resourceId: 'accounts',
      actorName: 'manager',
      metadata: { kind: 'accounts', rows: 3 },
    });
    expect(JSON.stringify(items)).not.toContain(nadia.email);

    expect((await download(staff.owner, 'passwords')).status).toBe(400);
    expect((await download(staff.owner, 'sales', { from: today })).status).toBe(400);
    const years = { from: '2020-01-01', to: '2026-01-01' };
    expect((await download(staff.owner, 'sales', years)).status).toBe(400);
  });
});
