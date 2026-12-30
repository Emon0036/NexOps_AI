import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildContext } from '../../src/modules/ai/ai.context.js';
import { sendDueNotifications } from '../../src/modules/operations/notifications.service.js';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E07 gate: cancellation and return requests, part refunds, order emails, reorder,
// order filters, Page relinking and Messenger collection links. One selling store (Noksha) that
// also sells SKUs of the owner's other business (Elora), promoted by a Page of Elora; an unrelated
// owner is the negative control. Synthetic data only; email goes to an in-memory transport.

const api = (path) => `/api/v1${path}`;
const shop = (path) => api(`/storefronts/noksha-shop${path}`);
const admin = (businessId, path) => api(`/businesses/${businessId}${path}`);
const SHOPPER_PASSWORD = 'shopper secret 42';

let pool;
let app;
let config;
let mailer;
const biz = {};
const staff = {};
const userIds = {};
const sku = {};
const listing = {};
const option = {};
let pageLinkId;
let channelId;
let sequence = 0;
const newKey = () => `request-key-${Date.now()}-${(sequence += 1)}-abcdef`;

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

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mailer = createMemoryMailer();
  ({ app, config } = buildDbApp(pool, {
    mailer,
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', CUSTOMER_REGISTRATIONS_PER_HOUR: '1000' },
  }));
  await registerStaff('owner');
  await registerStaff('outsider');
  await registerStaff('agent');
  for (const [key, name] of [
    ['noksha', 'Noksha'],
    ['elora', 'Elora'],
  ])
    biz[key] = ok(await staff.owner.post(api('/businesses'), { name }), 201).business.id;
  biz.outsider = ok(
    await staff.outsider.post(api('/businesses'), { name: 'Outsider' }),
    201,
  ).business.id;
  // Agents answer chats and read orders but do not change them.
  await pool.execute(
    "INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, 'agent', 'active')",
    [biz.noksha, userIds.agent],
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
  channelId = String(channel.insertId);
}, 90_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

const acct = (path) => shop(`/account${path}`);
const ordersPath = (id, path = '') => admin(biz.noksha, `/orders/${id}${path}`);
const send = (options = {}) =>
  sendDueNotifications({ db: pool, config, mailer, logger: null, limit: 100, ...options });
const mailTo = (email) =>
  mailer.messages.filter((m) => m.to === email && /order NX-/.test(m.subject));
const fail = (res, status, code) => {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  if (code) expect(res.body.error.code).toBe(code);
};

/** A signed-in shopper with a confirmed email and one order. */
async function buyer(items, { verified = true, ...overrides } = {}) {
  const { client, email } = await shopper();
  if (verified)
    await pool.execute(
      'UPDATE customer_accounts SET email_verified_at = clock_timestamp() WHERE email = ?',
      [email],
    );
  const placed = await order(client, items, overrides);
  const number = placed.order.orderNumber;
  return { client, email, number, id: await idOf(number) };
}
const setStatus = async (id, ...statuses) => {
  let last;
  for (const status of statuses)
    last = ok(await staff.owner.patch(ordersPath(id, '/status'), { status }));
  return last?.order;
};
const deliver = (id) => setStatus(id, 'confirmed', 'processing', 'shipped', 'delivered');
const ask = (b, payload) => b.client.post(acct(`/orders/${b.number}/requests`), payload);
const mine = async (b) => ok(await b.client.get(acct(`/orders/${b.number}`))).order;
const decide = (id, requestId, payload, by = staff.owner) =>
  by.post(ordersPath(id, `/requests/${requestId}/decision`), payload);
const receive = (id, requestId, payload = { restock: true }, by = staff.owner) =>
  by.post(ordersPath(id, `/requests/${requestId}/received`), payload);
const wantsCancel = { kind: 'cancel', reason: 'changed_mind', note: 'Bought twice' };

describe('cancellation requests', () => {
  it('changes nothing until the store answers, then cancels and restocks once', async () => {
    const start = await stockOf(sku.shirt);
    const b = await buyer([line('linen-shirt', 2)]);
    expect(await mine(b)).toMatchObject({ canCancel: true, canReturn: false, requests: [] });

    const asked = ok(await ask(b, wantsCancel), 201).order;
    expect(asked).toMatchObject({ status: 'pending', canCancel: false });
    expect(asked.requests[0]).toMatchObject({ kind: 'cancel', status: 'open' });
    expect(JSON.stringify(asked.requests)).not.toMatch(/decidedBy|accountId/);
    expect(await stockOf(sku.shirt)).toBe(start - 2);
    fail(await ask(b, wantsCancel), 409, 'REQUEST_OPEN');

    const { items } = ok(await staff.owner.get(admin(biz.noksha, '/orders?request=open')));
    expect(items.map((o) => o.orderNumber)).toEqual([b.number]);
    const requestId = asked.requests[0].id;
    // Two people press Approve at the same time.
    const answers = await Promise.all([
      decide(b.id, requestId, { decision: 'approved' }),
      decide(b.id, requestId, { decision: 'approved' }),
    ]);
    for (const res of answers) ok(res);
    fail(await decide(b.id, requestId, { decision: 'declined' }), 409, 'REQUEST_CLOSED');
    expect(await stockOf(sku.shirt)).toBe(start);
    const after = await mine(b);
    expect(after).toMatchObject({ status: 'cancelled', paymentStatus: 'void', canCancel: false });
    expect(after.requests[0].status).toBe('approved');
    expect(
      await count('SELECT COUNT(*) AS n FROM order_events WHERE order_id = ? AND to_value = ?', [
        b.id,
        'cancelled',
      ]),
    ).toBe(1);
  });

  it('declines with a message, leaves the order alone and allows a limited number of asks', async () => {
    const b = await buyer([line('linen-shirt')]);
    const first = ok(await ask(b, wantsCancel), 201).order.requests[0];
    ok(await decide(b.id, first.id, { decision: 'declined', note: 'Already packed.' }));
    const after = await mine(b);
    expect(after).toMatchObject({ status: 'pending', canCancel: true });
    expect(after.requests[0]).toMatchObject({
      status: 'declined',
      decisionNote: 'Already packed.',
    });

    for (let i = 0; i < 4; i += 1) {
      const { requests } = ok(await ask(b, wantsCancel), 201).order;
      const path = acct(`/orders/${b.number}/requests/${requests.at(-1).id}/withdraw`);
      ok(await b.client.post(path));
      ok(await b.client.post(path)); // pressing twice is harmless
    }
    fail(await ask(b, wantsCancel), 409, 'REQUEST_LIMIT');
  });

  it('closes an open cancellation when the order ships first, and refuses new ones', async () => {
    const b = await buyer([line('linen-shirt')]);
    ok(await ask(b, wantsCancel), 201);
    await setStatus(b.id, 'confirmed', 'processing', 'shipped');
    const after = await mine(b);
    expect(after.requests[0].status).toBe('declined');
    expect(after.canCancel).toBe(false);
    fail(await ask(b, wantsCancel), 409, 'REQUEST_NOT_ALLOWED');
  });
});

describe('return requests', () => {
  it('returns part of a mixed order to each stock owner once, apart from the refund', async () => {
    const start = [await stockOf(sku.shirt), await stockOf(sku.scent)];
    const b = await buyer([line('linen-shirt', 2), line('oud-attar', 1)]);
    fail(
      await ask(b, { kind: 'return', reason: 'damaged', items: [{ itemId: '1', quantity: 1 }] }),
      409,
      'REQUEST_NOT_ALLOWED',
    );
    await deliver(b.id);
    ok(await staff.owner.patch(ordersPath(b.id, '/payment-status'), { paymentStatus: 'paid' }));
    const delivered = await mine(b);
    expect(delivered.canReturn).toBe(true);
    const [shirt, scent] = ['Linen Shirt', 'Oud Attar'].map((name) =>
      delivered.items.find((i) => i.name === name),
    );
    const payload = {
      kind: 'return',
      reason: 'size_or_fit',
      items: [
        { itemId: shirt.id, quantity: 1 },
        { itemId: scent.id, quantity: 1 },
      ],
    };
    fail(
      await ask(b, { ...payload, items: [{ itemId: shirt.id, quantity: 3 }] }),
      409,
      'INVALID_RETURN',
    );
    fail(await ask(b, { ...payload, items: [{ itemId: '999999', quantity: 1 }] }), 404);
    const [request] = ok(await ask(b, payload), 201).order.requests;

    fail(await receive(b.id, request.id), 409, 'REQUEST_CLOSED'); // not approved yet
    ok(await decide(b.id, request.id, { decision: 'approved', note: 'Use the same box.' }));
    expect(await stockOf(sku.shirt)).toBe(start[0] - 2);
    fail(
      await staff.owner.post(ordersPath(b.id, '/returns'), {
        items: [{ itemId: shirt.id, returnedQuantity: 1 }],
      }),
      409,
      'RETURN_REQUEST_APPROVED',
    );

    const received = await Promise.all([receive(b.id, request.id), receive(b.id, request.id)]);
    for (const res of received) ok(res);
    expect([await stockOf(sku.shirt), await stockOf(sku.scent)]).toEqual([start[0] - 1, start[1]]);
    const after = await mine(b);
    expect(after).toMatchObject({
      status: 'delivered',
      paymentStatus: 'paid',
      refunded: '0.00',
      canReturn: true,
    });
    expect(after.requests[0].status).toBe('received');

    // The refund is its own record. The last unit can still come back.
    ok(await staff.owner.post(ordersPath(b.id, '/refunds'), { refundedTotal: '2150' }));
    ok(await staff.owner.post(ordersPath(b.id, '/refunds'), { refundedTotal: '2150' }));
    expect((await mine(b)).refunded).toBe('2150.00');
    const [, second] = ok(
      await ask(b, { ...payload, items: [{ itemId: shirt.id, quantity: 1 }] }),
      201,
    ).order.requests;
    ok(await decide(b.id, second.id, { decision: 'approved' }));
    ok(await receive(b.id, second.id, { restock: false }));
    expect(await stockOf(sku.shirt)).toBe(start[0] - 1); // damaged: not sellable again
    expect(await mine(b)).toMatchObject({ status: 'returned', canReturn: false });
  });

  it('follows the store return window, and 0 days turns it off', async () => {
    const b = await buyer([line('linen-shirt')]);
    await deliver(b.id);
    expect((await mine(b)).canReturn).toBe(true);
    await pool.execute(
      "UPDATE order_events SET created_at = created_at - INTERVAL '8 days' WHERE order_id = ? AND to_value = 'delivered'",
      [b.id],
    );
    expect((await mine(b)).canReturn).toBe(false);
    expect((await saveSettings({ returnWindowDays: 30 })).returnWindowDays).toBe(30);
    expect((await mine(b)).canReturn).toBe(true);
    await saveSettings({ returnWindowDays: 0 });
    expect(await mine(b)).toMatchObject({ canReturn: false, returnUntil: null });
    await saveSettings();
    fail(
      await staff.owner.put(admin(biz.noksha, '/storefront'), settings({ returnWindowDays: 91 })),
      400,
    );
  });

  it('belongs to the buyer and to staff who may change orders', async () => {
    const b = await buyer([line('linen-shirt')]);
    const stranger = await shopper();
    const path = acct(`/orders/${b.number}/requests`);
    fail(await stranger.client.post(path, wantsCancel), 404);
    fail(await (await browser(app)).post(path, wantsCancel), 401);
    fail(await b.client.post(path, { ...wantsCancel, refund: '100' }), 400);
    fail(await b.client.post(path, { ...wantsCancel, reason: 'undeliverable' }), 400);

    const [request] = ok(await ask(b, wantsCancel), 201).order.requests;
    fail(await stranger.client.post(`${path}/${request.id}/withdraw`), 404);
    fail(await decide(b.id, request.id, { decision: 'approved' }, staff.agent), 403);
    fail(await decide(b.id, request.id, { decision: 'approved' }, staff.outsider), 404);
    fail(
      await staff.outsider.post(
        admin(biz.outsider, `/orders/${b.id}/requests/${request.id}/decision`),
        { decision: 'approved' },
      ),
      404,
    );
    // A request of another order is not found through this one.
    const other = await buyer([line('linen-shirt')]);
    fail(await decide(other.id, request.id, { decision: 'approved' }), 404);
    expect((await mine(b)).status).toBe('pending');
    const audit = ok(await staff.owner.get(admin(biz.noksha, '/audit')));
    const entry = audit.items.find((i) => i.action === 'order.request_created');
    expect(entry).toBeTruthy();
    expect(JSON.stringify(audit)).not.toContain('Bought twice');
  });
});

describe('part refunds and reports', () => {
  const report = async () => ok(await staff.owner.get(admin(biz.noksha, '/analytics')));

  it('subtracts recorded money from what was received and never claims a transfer', async () => {
    const b = await buyer([line('linen-shirt', 2)]); // 2500 + 80
    const refund = (refundedTotal) =>
      staff.owner.post(ordersPath(b.id, '/refunds'), { refundedTotal });
    fail(await refund('100'), 409, 'INVALID_REFUND'); // nothing was received yet
    await setStatus(b.id, 'confirmed');
    ok(await staff.owner.patch(ordersPath(b.id, '/payment-status'), { paymentStatus: 'paid' }));
    const before = await report();
    ok(await refund('250'));
    const [one, two] = await Promise.all([refund('300'), refund('300')]);
    for (const res of [one, two]) ok(res);
    fail(await refund('299'), 409, 'INVALID_REFUND');
    fail(await refund('2580'), 409, 'INVALID_REFUND');
    fail(await refund('-5'), 400);
    const { order: view } = ok(await staff.owner.get(ordersPath(b.id)));
    expect(view).toMatchObject({ refundedAmount: '300.00', paymentStatus: 'paid' });
    expect(view.timeline.filter((e) => e.to === 'part_refund').map((e) => e.amount)).toEqual([
      '250.00',
      '50.00',
    ]);
    const after = await report();
    const change = (key) => Number(after.totals[key]) - Number(before.totals[key]);
    expect(change('paidRevenue')).toBe(-300);
    expect(change('orderValue')).toBe(0);
    expect(after.totals.refunded.value - before.totals.refunded.value).toBe(300);
    const { items } = ok(await staff.owner.get(admin(biz.noksha, '/orders?scope=refunded')));
    expect(items).toHaveLength(after.totals.refunded.orders);
    expect(items.map((o) => o.orderNumber)).toContain(b.number);
  });

  it('refuses card payment: no provider is configured', async () => {
    const guest = await browser(app);
    const payload = await body(guest, [line('linen-shirt')]);
    fail(await place(guest, { ...payload, paymentMethod: 'card' }), 400);
    expect(ok(await guest.get(shop(''))).store.paymentMethods ?? ['cod']).not.toContain('card');
  });
});

describe('order emails', () => {
  it('sends each event once, however often it is recorded or sent', async () => {
    const b = await buyer([line('linen-shirt')]);
    await setStatus(b.id, 'confirmed');
    ok(await staff.owner.patch(ordersPath(b.id, '/status'), { status: 'confirmed' }));
    await Promise.all([send(), send(), send()]);
    await send();
    const mails = mailTo(b.email);
    // Parallel senders do not promise an order between two messages.
    expect(mails.map((m) => m.subject).sort()).toEqual([
      `Noksha: order ${b.number} is confirmed`,
      `Noksha: order ${b.number} was placed`,
    ]);
    expect(mails[1].text).toContain(`/store/noksha-shop/account/orders/${b.number}`);
    expect(mails.map((m) => m.text).join()).not.toMatch(/01711|House 12/);
  });

  it('retries a failed send later with the same message id, and gives up in the end', async () => {
    const b = await buyer([line('linen-shirt')]);
    const ids = [];
    const broken = {
      enabled: true,
      async send(message) {
        ids.push(message.id);
        throw Object.assign(new Error('down'), { code: 'ECONNREFUSED' });
      },
    };
    const state = async () => {
      const [[row]] = await pool.execute(
        'SELECT state, attempts, outcome FROM order_notifications WHERE order_id = ?',
        [b.id],
      );
      return row;
    };
    const makeDue = () =>
      pool.execute('UPDATE order_notifications SET due_at = clock_timestamp() WHERE order_id = ?', [
        b.id,
      ]);
    await send({ mailer: broken });
    expect(await state()).toMatchObject({ state: 'queued', attempts: 1, outcome: 'ECONNREFUSED' });
    await send();
    expect(mailTo(b.email)).toEqual([]); // not due yet
    // A sender that died holding the row: the lease ends and another one sends it.
    await pool.execute("UPDATE order_notifications SET state = 'sending' WHERE order_id = ?", [
      b.id,
    ]);
    await makeDue();
    await send();
    expect(mailTo(b.email).map((m) => m.id)).toEqual([ids[0]]);
    expect(await state()).toMatchObject({ state: 'sent', attempts: 2 });

    const c = await buyer([line('linen-shirt')]);
    for (let i = 0; i < 6; i += 1) {
      await pool.execute(
        'UPDATE order_notifications SET due_at = clock_timestamp() WHERE order_id = ?',
        [c.id],
      );
      await send({ mailer: broken });
    }
    const [[last]] = await pool.execute(
      'SELECT state, attempts FROM order_notifications WHERE order_id = ?',
      [c.id],
    );
    expect(last).toMatchObject({ state: 'failed', attempts: 5 });
  });

  it('respects the choices, the confirmed address, guests and a store without email', async () => {
    const outcome = async (id) => {
      const [rows] = await pool.execute(
        'SELECT event_key, state, outcome FROM order_notifications WHERE order_id = ? ORDER BY id',
        [id],
      );
      return rows.map((r) => [r.event_key, r.state, r.outcome].join(' '));
    };
    const off = await buyer([line('linen-shirt')]);
    const saved = ok(
      await off.client.patch(acct('/notifications'), { orderUpdates: false, requestUpdates: true }),
    );
    expect(saved.account.notifications).toEqual({ orderUpdates: false, requestUpdates: true });
    const [request] = ok(await ask(off, wantsCancel), 201).order.requests;
    ok(await decide(off.id, request.id, { decision: 'declined', note: 'Sorry, it left.' }));
    const unconfirmed = await buyer([line('linen-shirt')], { verified: false });
    await send();
    expect(await outcome(off.id)).toEqual([
      'placed skipped TURNED_OFF',
      `request:${request.id}:declined sent `,
    ]);
    expect(mailTo(off.email)[0].text).toContain('Sorry, it left.');
    expect(await outcome(unconfirmed.id)).toEqual(['placed skipped EMAIL_NOT_CONFIRMED']);

    const guest = await browser(app);
    const placed = await order(guest, [line('linen-shirt')]);
    expect(await outcome(await idOf(placed.order.orderNumber))).toEqual([]);

    const quiet = await buyer([line('linen-shirt')]);
    await send({ mailer: { enabled: false } });
    expect(await outcome(quiet.id)).toEqual(['placed skipped MAIL_OFF']);
  });
});

describe('reorder', () => {
  it('offers only what the store sells now and leaves the price to a new quote', async () => {
    const b = await buyer([line('linen-shirt', 2), line('oud-attar', 1), line('rose-mist', 1)]);
    const again = () => b.client.post(acct(`/orders/${b.number}/reorder`));
    expect(ok(await again()).items).toEqual([
      { name: 'Linen Shirt', slug: 'linen-shirt', quantity: 2, ordered: 2 },
      { name: 'Oud Attar', slug: 'oud-attar', quantity: 1, ordered: 1 },
      { name: 'Rose Mist', slug: 'rose-mist', quantity: 1, ordered: 1 },
    ]);
    const stock = await stockOf(sku.shirt);
    await pool.execute('UPDATE products SET stock_qty = 1 WHERE id = ?', [sku.shirt]);
    ok(await staff.owner.delete(admin(biz.noksha, `/storefront/listings/${listing['EL-ROSE']}`)));
    const { items } = ok(await again());
    expect(items.map((i) => i.quantity)).toEqual([1, 1, 0]);
    expect(items[2].slug).toBeNull();
    expect(JSON.stringify(items)).not.toMatch(/price|cost|stock|business/i);
    await pool.execute('UPDATE products SET stock_qty = ? WHERE id = ?', [stock, sku.shirt]);
    const stranger = await shopper();
    fail(await stranger.client.post(acct(`/orders/${b.number}/reorder`)), 404);
  });
});

describe('saving the cart', () => {
  it('survives many saves of one account at the same time', async () => {
    const { client } = await shopper();
    const carts = Array.from({ length: 12 }, (_, i) => ({
      cart: ['linen-shirt', 'oud-attar', 'rare-musk']
        .slice(0, 1 + (i % 3))
        .map((slug) => ({ slug, qty: 1 + (i % 5) })),
      wishlist: i % 2 ? ['oud-attar'] : [],
    }));
    const saves = await Promise.all(carts.map((c) => client.put(acct('/shopping'), c)));
    expect(saves.map((r) => r.status)).toEqual(carts.map(() => 200));
  });
});

describe('order filters and Page history', () => {
  const list = async (query) =>
    ok(await staff.owner.get(admin(biz.noksha, `/orders?pageSize=100&${query}`))).items.map(
      (o) => o.orderNumber,
    );

  it('filters by Page, category, fulfillment and delivery, and keeps receipts through relinking', async () => {
    const viaPage = await buyer([line('oud-attar')], { ref: 'elora' });
    const pickup = await buyer([line('linen-shirt')], { deliveryOptionId: option.pickup });
    const filters = ok(await staff.owner.get(admin(biz.noksha, '/order-filters')));
    expect(filters.pages).toEqual([{ id: pageLinkId, name: 'Elora Page', connected: true }]);

    const byPage = await list(`referral=${pageLinkId}`);
    expect(byPage).toContain(viaPage.number);
    expect(byPage).not.toContain(pickup.number);
    expect(await list('deliveryKind=pickup')).toEqual([pickup.number]);
    expect(await list('fulfillment=shared')).toContain(viaPage.number);
    expect(await list('fulfillment=own')).toContain(pickup.number);
    expect(await list('fulfillment=own')).not.toContain(viaPage.number);
    fail(await staff.owner.get(admin(biz.noksha, '/orders?fulfillment=all')), 400);
    fail(await staff.outsider.get(admin(biz.noksha, '/order-filters')), 404);

    // The Page is disconnected and linked again: old receipts and reports keep their source.
    const receipt = await mine(viaPage);
    await pool.execute(
      'UPDATE store_page_links SET revoked_at = clock_timestamp(), revoked_by_user_id = ? WHERE id = ?',
      [userIds.owner, pageLinkId],
    );
    expect(await mine(viaPage)).toEqual(receipt);
    expect(await list(`referral=${pageLinkId}`)).toEqual(byPage);
    const context = await buildContext(pool, biz.elora, { testMessage: 'oud' });
    expect(JSON.stringify([...context.links.values()])).not.toContain('noksha-shop');
    await pool.execute(
      'UPDATE store_page_links SET revoked_at = NULL, revoked_by_user_id = NULL WHERE id = ?',
      [pageLinkId],
    );
    expect(await mine(viaPage)).toEqual(receipt);
    expect(ok(await staff.owner.get(ordersPath(viaPage.id))).order.referral).toBe('Elora Page');
  });
});

describe('Messenger collection links', () => {
  it('links a collection only from the Page that promotes it, while it has stock', async () => {
    const { collection } = ok(
      await staff.owner.post(admin(biz.noksha, '/storefront/collections'), {
        name: 'Eid Edit',
        slug: 'eid-edit',
      }),
      201,
    );
    await pool.execute(
      'INSERT INTO collection_listings (business_id, collection_id, listing_id) SELECT store_business_id, ?, id FROM store_listings WHERE id = ?',
      [collection.id, listing['EL-OUD']],
    );
    const [contact] = await pool.execute(
      "INSERT INTO channel_contacts (business_id, channel_id, external_user_id) VALUES (?, ?, 'psid-1') RETURNING id",
      [biz.elora, channelId],
    );
    const [thread] = await pool.execute(
      `INSERT INTO conversations (business_id, channel_id, contact_id, external_conversation_id, last_message_at)
       VALUES (?, ?, ?, 'thread-1', clock_timestamp()) RETURNING id`,
      [biz.elora, channelId, contact.insertId],
    );
    await pool.execute(
      `INSERT INTO messages (business_id, conversation_id, external_message_id, direction, message_text, sender_name, sent_at, delivery_status)
       VALUES (?, ?, 'mid-1', 'inbound', 'Do you have an Eid collection?', 'Shopper', clock_timestamp(), 'received')`,
      [biz.elora, thread.insertId],
    );
    const context = () =>
      buildContext(pool, biz.elora, { conversationId: String(thread.insertId) });
    const ref = 'collection:eid-edit';
    const link = (whole, collectionId) =>
      pool.execute(
        'UPDATE store_page_links SET ai_whole_store = ?, default_collection_id = ? WHERE id = ?',
        [whole, collectionId, pageLinkId],
      );
    // This Page promotes nothing of the store in Messenger yet.
    expect((await context()).links.has(ref)).toBe(false);
    await link(true, null);
    const built = await context();
    expect(built.context.collections).toEqual([{ ref, name: 'Eid Edit', hasStoreLink: true }]);
    expect(built.links.get(ref).path).toBe(
      '/store/noksha-shop/products?collection=eid-edit&ref=elora',
    );

    // The outsider's threads never see it.
    const other = await buildContext(pool, biz.outsider, { testMessage: 'eid collection' });
    expect(other.links.size).toBe(0);
    expect(
      await buildContext(pool, biz.outsider, { conversationId: String(thread.insertId) }),
    ).toBeNull();

    const stock = await stockOf(sku.scent);
    await pool.execute('UPDATE products SET stock_qty = 0 WHERE id = ?', [sku.scent]);
    expect((await context()).links.has(ref)).toBe(false);
    await pool.execute('UPDATE products SET stock_qty = ? WHERE id = ?', [stock, sku.scent]);
    await pool.execute('UPDATE collections SET visible = FALSE WHERE id = ?', [collection.id]);
    expect((await context()).links.has(ref)).toBe(false);
  });
});
