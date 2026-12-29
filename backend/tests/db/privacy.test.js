import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countPendingMigrations } from '../../src/db/migrator.js';
import { sendDueNotifications } from '../../src/modules/operations/notifications.service.js';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce 2.2 E08 gate: a shopper deletes their account while the store keeps its books, the
// owner's erasure also reaches the store account, and no emailed link outlives a password reset.
// Synthetic data only; email goes to an in-memory transport.

const api = (path) => `/api/v1${path}`;
const shop = (path, slug = 'privacy-shop') => api(`/storefronts/${slug}${path}`);
const PASSWORD = 'shopper secret 42';

let pool;
let app;
let config;
let mailer;
let owner;
let manager;
let agent;
let biz;
let slug;
let option;
let seq = 0;

function ok(res, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body;
}
const count = async (sql, params) => {
  const [[row]] = await pool.execute(sql, params);
  return Number(row.n);
};
const tokenFrom = (to, subject) =>
  /#token=([A-Za-z0-9_-]{43})/.exec(
    mailer.messages.findLast((m) => m.to === to && subject.test(m.subject))?.text ?? '',
  )?.[1];

async function staffClient(name, target = app) {
  const client = await browser(target);
  const { user } = ok(
    await client.post(api('/auth/register'), {
      name,
      email: uniqueEmail(name),
      password: STRONG_PASSWORD,
    }),
    201,
  );
  return { client, id: user.id };
}
async function openStore(client, name, storeSlug) {
  const id = ok(await client.post(api('/businesses'), { name }), 201).business.id;
  ok(
    await client.put(api(`/businesses/${id}/storefront`), {
      slug: storeSlug,
      accentColor: '#603547',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: true,
    }),
  );
  const { storefront } = ok(
    await client.patch(api(`/businesses/${id}/storefront/status`), { status: 'published' }),
  );
  return { id, option: storefront.deliveryOptions[0].id };
}
const phone = () => `0171${String(3000000 + (seq += 1))}`;
async function shopper(email = uniqueEmail('buyer'), { verified = false, store } = {}) {
  const client = await browser(app);
  const { account } = ok(
    await client.post(shop('/account/register', store), {
      name: 'Private Person',
      email,
      password: PASSWORD,
    }),
    201,
  );
  if (verified)
    ok(
      await client.post(shop('/account/email/verify', store), {
        token: tokenFrom(email, /Confirm your email/),
      }),
    );
  return { client, email, id: account.id };
}
const orderBody = (overrides = {}) => ({
  requestKey: `privacy-${Date.now()}-${(seq += 1)}-abcdef`,
  items: [{ slug, quantity: 1 }],
  deliveryOptionId: option,
  contact: { name: 'Private Person', phone: phone(), email: null },
  address: { line: 'House 9, Road 2', city: 'Dhaka', area: 'Mirpur' },
  note: 'Ring twice',
  expectedTotal: '1580.00',
  ...overrides,
});
async function order(client, overrides) {
  const { order: placed, tracking } = ok(
    await client.post(shop('/orders'), orderBody(overrides)),
    201,
  );
  const [[row]] = await pool.execute('SELECT * FROM orders WHERE order_number = ?', [
    placed.orderNumber,
  ]);
  return { ...row, id: String(row.id), tracking: tracking.token };
}
async function deliver(orderId) {
  for (const status of ['confirmed', 'processing', 'shipped', 'delivered'])
    ok(await owner.patch(api(`/businesses/${biz}/orders/${orderId}/status`), { status }));
}
const remove = (client, body = {}, store) =>
  client.post(shop('/account/delete', store), {
    currentPassword: PASSWORD,
    confirm: 'DELETE',
    ...body,
  });
const login = async (email, password = PASSWORD) =>
  (await browser(app)).post(shop('/account/login'), { email, password });

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mailer = createMemoryMailer();
  ({ app, config } = buildDbApp(pool, {
    mailer,
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', CUSTOMER_REGISTRATIONS_PER_HOUR: '1000' },
  }));
  ({ client: owner } = await staffClient('privacyOwner'));
  ({ id: biz, option } = await openStore(owner, 'Costs $& more', 'privacy-shop'));
  for (const role of ['manager', 'agent']) {
    const staff = await staffClient(`privacy-${role}`);
    await pool.execute(
      `INSERT INTO business_members (business_id, user_id, role, status) VALUES (?, ?, ?, 'active')`,
      [biz, staff.id, role],
    );
    if (role === 'manager') manager = staff.client;
    else agent = staff.client;
  }
  const { product } = ok(
    await owner.post(api(`/businesses/${biz}/products`), {
      name: 'Rose Mist',
      sku: 'PRV-MIST',
      price: '1500',
      stockQty: 100,
    }),
    201,
  );
  ({
    product: { slug },
  } = ok(
    await owner.patch(api(`/businesses/${biz}/storefront/products/${product.id}`), {
      visible: true,
    }),
  ));
}, 120_000);

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('emailed links after an account is taken back', () => {
  const askForChange = async (client, email) =>
    ok(await client.post(shop('/account/email'), { email, currentPassword: PASSWORD }), 202);
  const follow = async (token) =>
    (await browser(app)).post(shop('/account/email/verify'), { token });

  it('a password reset cancels an email change someone else started', async () => {
    const victim = await shopper();
    const intruder = uniqueEmail('intruder');
    await askForChange(victim.client, intruder);
    const change = tokenFrom(intruder, /Confirm your new email/);
    expect(change).toBeTruthy();

    ok(
      await (await browser(app)).post(shop('/account/password/forgot'), { email: victim.email }),
      202,
    );
    await expect.poll(() => tokenFrom(victim.email, /Reset your/)).toBeTruthy();
    ok(
      await (
        await browser(app)
      ).post(shop('/account/password/reset'), {
        token: tokenFrom(victim.email, /Reset your/),
        password: 'a brand new phrase 9',
      }),
      204,
    );
    const late = await follow(change);
    expect(late.status).toBe(400);
    expect(late.body.error.code).toBe('INVALID_TOKEN');
    expect((await login(victim.email, 'a brand new phrase 9')).status).toBe(200);
  });

  it('changing the password cancels it too', async () => {
    const { client } = await shopper();
    const other = uniqueEmail('other');
    await askForChange(client, other);
    ok(
      await client.post(shop('/account/password'), {
        currentPassword: PASSWORD,
        newPassword: 'another good phrase 7',
      }),
      204,
    );
    expect((await follow(tokenFrom(other, /Confirm your new email/))).status).toBe(400);
  });

  it('puts tokens where no server log can see them', () => {
    const links = mailer.messages.flatMap((m) => m.text.match(/https?:\S+/g) ?? []);
    expect(links.length).toBeGreaterThan(3);
    for (const link of links) expect(new URL(link).search).toBe('');
  });
});

describe('a shopper deletes their account', () => {
  it('needs the password and the typed word', async () => {
    const { client, email } = await shopper();
    expect((await remove(client, { confirm: 'delete' })).status).toBe(400);
    expect((await remove(client, { extra: 1 })).status).toBe(400);
    const wrong = await remove(client, { currentPassword: 'not my password 1' });
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
    expect((await remove(await browser(app))).status).toBe(401);
    expect((await login(email)).status).toBe(200);
  });

  it('removes everything personal to the account and keeps the store’s order', async () => {
    const buyer = await shopper(undefined, { verified: true });
    const { client, id, email } = buyer;
    // The same person at another store has a separate account there.
    const other = await staffClient('privacyOther');
    await openStore(other.client, 'Unrelated', 'unrelated-shop');
    const elsewhere = await shopper(email, { store: 'unrelated-shop' });

    ok(
      await client.post(shop('/account/addresses'), {
        label: 'Home',
        recipientName: 'Private Person',
        phone: '01711-000111',
        line: 'House 9, Road 2',
        city: 'Dhaka',
      }),
      201,
    );
    ok(await client.put(shop('/account/shopping'), { cart: [{ slug, qty: 1 }], wishlist: [slug] }));
    ok(
      await client.post(shop('/chat/messages'), {
        account: true,
        clientMessageId: randomUUID(),
        text: 'Is this light?',
      }),
      201,
    );
    ok(await client.post(shop('/newsletter'), { email }), 202);
    const done = await order(client);
    await deliver(done.id);
    const { items } = ok(await client.post(shop('/reviews/items'), { token: done.tracking }));
    ok(
      await client.post(shop('/reviews'), {
        token: done.tracking,
        itemId: items[0].itemId,
        rating: 5,
        name: 'Private Person',
        body: 'Lovely and light, lasts all day.',
      }),
      202,
    );
    const open = await order(client);
    ok(
      await client.post(shop(`/account/orders/${open.order_number}/requests`), {
        kind: 'cancel',
        reason: 'changed_mind',
      }),
      201,
    );
    const second = await browser(app);
    ok(await second.post(shop('/account/login'), { email, password: PASSWORD }));

    const before = mailer.messages.length;
    const gone = await remove(client);
    expect(gone.status, JSON.stringify(gone.body)).toBe(204);
    expect(gone.headers['set-cookie']?.join()).toMatch(/nexops_shopper=;/);

    for (const table of [
      'customer_sessions',
      'customer_tokens',
      'customer_addresses',
      'customer_carts',
      'customer_wishlists',
    ])
      expect(
        await count(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`, [id]),
        table,
      ).toBe(0);
    for (const table of ['orders', 'order_requests', 'promotion_redemptions', 'web_chat_sessions'])
      expect(
        await count(`SELECT COUNT(*) AS n FROM ${table} WHERE customer_account_id = ?`, [id]),
        table,
      ).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM customer_accounts WHERE id = ?', [id])).toBe(0);
    expect(
      await count('SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE email = ?', [email]),
    ).toBe(0);
    const [[review]] = await pool.execute(
      'SELECT author_name, rating FROM product_reviews WHERE order_id = ?',
      [done.id],
    );
    expect(review).toMatchObject({ author_name: 'Former customer', rating: 5 });

    // Every device is signed out, sign-in fails, and another store is not touched.
    for (const device of [client, second])
      expect((await device.get(shop('/account/orders'))).status).toBe(401);
    expect((await login(email)).status).toBe(401);
    expect((await elsewhere.client.get(shop('/account/orders', 'unrelated-shop'))).status).toBe(
      200,
    );

    // The books: same total and status; the open order can still be answered and delivered to.
    const [[kept]] = await pool.execute('SELECT * FROM orders WHERE id = ?', [open.id]);
    expect(kept).toMatchObject({
      status: 'pending',
      total: open.total,
      shipping_address: 'House 9, Road 2',
      updated_at: expect.any(Date),
    });
    const detail = ok(await owner.get(api(`/businesses/${biz}/orders/${open.id}`)));
    const requestId = (detail.order.requests ?? detail.requests)[0].id;
    ok(
      await owner.post(api(`/businesses/${biz}/orders/${open.id}/requests/${requestId}/decision`), {
        decision: 'approved',
      }),
    );
    // The tracking link from the confirmation still opens the order; no more email is sent.
    expect(
      (await (await browser(app)).post(shop('/orders/track'), { token: done.tracking })).status,
    ).toBe(200);
    await sendDueNotifications({ db: pool, config, mailer });
    const sent = mailer.messages.slice(before).filter((m) => m.to === email);
    expect(sent.map((m) => m.subject)).toEqual([expect.stringMatching(/account was deleted/)]);

    const [[audit]] = await pool.execute(
      `SELECT * FROM audit_logs WHERE action = 'customer.account_deleted' AND resource_id = ?`,
      [id],
    );
    expect(audit.safe_metadata).toEqual({ orders: 2 });

    // The address is free again, and a new account starts empty.
    const again = await shopper(email);
    expect(ok(await again.client.get(shop('/account/orders'))).total).toBe(0);
  });

  it('also works after the store closes', async () => {
    const { client, id } = await shopper();
    const status = (value) =>
      owner.patch(api(`/businesses/${biz}/storefront/status`), { status: value });
    ok(await status('draft'));
    try {
      expect((await remove(client)).status).toBe(204);
    } finally {
      ok(await status('published'));
    }
    expect(await count('SELECT COUNT(*) AS n FROM customer_accounts WHERE id = ?', [id])).toBe(0);
  });

  it('never leaves a half-made order when both happen at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { client, id } = await shopper();
      const [placed, removed] = await Promise.all([
        client.post(shop('/orders'), orderBody()),
        remove(client),
      ]);
      expect([201, 401], JSON.stringify(placed.body)).toContain(placed.status);
      expect(removed.status, JSON.stringify(removed.body)).toBe(204);
      expect(
        await count('SELECT COUNT(*) AS n FROM orders WHERE customer_account_id = ?', [id]),
      ).toBe(0);
    }
  });
});

describe('the owner erases a customer', () => {
  it('deletes their store account, messages and newsletter entry, and nobody else’s', async () => {
    const buyer = await shopper();
    const bystander = await shopper();
    const placed = await order(buyer.client);
    const kept = await order(bystander.client);
    for (const { email } of [buyer, bystander]) {
      ok(
        await (
          await browser(app)
        ).post(shop('/contact'), {
          name: 'Private Person',
          email,
          message: 'Please call me about my parcel.',
        }),
        202,
      );
      ok(await (await browser(app)).post(shop('/newsletter'), { email }), 202);
    }
    await deliver(placed.id);
    const { erased } = ok(
      await owner.post(api(`/businesses/${biz}/customers/${placed.customer_id}/erase`), {
        confirm: 'ERASE',
      }),
    );
    expect(erased).toMatchObject({ orders: 1, accounts: 1 });
    expect((await buyer.client.get(shop('/account/orders'))).status).toBe(401);
    const left = async (table, email) =>
      count(`SELECT COUNT(*) AS n FROM ${table} WHERE business_id = ? AND email = ?`, [biz, email]);
    for (const table of ['customer_accounts', 'contact_messages', 'newsletter_subscribers']) {
      expect(await left(table, buyer.email), table).toBe(0);
      expect(await left(table, bystander.email), table).toBe(1);
    }
    expect(ok(await bystander.client.get(shop('/account/orders'))).items[0].orderNumber).toBe(
      kept.order_number,
    );
  });

  it('lets owners and managers, but not agents, delete one contact message', async () => {
    const email = uniqueEmail('asker');
    const guest = await browser(app);
    ok(
      await guest.post(shop('/contact'), { name: 'Asker', email, message: 'Hello there, hi.' }),
      202,
    );
    const base = api(`/businesses/${biz}/storefront/contact-messages`);
    const { messages } = ok(await agent.get(base));
    const { id } = messages.find((m) => m.email === email);
    expect((await agent.delete(`${base}/${id}`)).status).toBe(403);
    const other = await staffClient('privacyStranger');
    const theirs = await openStore(other.client, 'Stranger', 'stranger-shop');
    expect(
      (await other.client.delete(api(`/businesses/${theirs.id}/storefront/contact-messages/${id}`)))
        .status,
    ).toBe(404);
    const after = ok(await manager.delete(`${base}/${id}`));
    expect(after.messages.some((m) => m.email === email)).toBe(false);
  });
});

describe('honest operation', () => {
  it('says recovery is unavailable when the server cannot send email', async () => {
    const { app: quiet } = buildDbApp(pool);
    const client = await browser(quiet);
    for (const email of [uniqueEmail('nobody'), (await shopper()).email]) {
      const res = await client.post(shop('/account/password/forgot'), { email });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('MAIL_UNAVAILABLE');
    }
  });

  it('knows whether the database matches this build', async () => {
    expect(await countPendingMigrations(pool)).toBe(0);
    await pool.query(`DELETE FROM schema_migrations WHERE version = '0033'`);
    expect(await countPendingMigrations(pool)).toBe(1);
  });

  it('answers health checks without details', async () => {
    const res = await request(app).get(api('/health/ready'));
    expect(res.body).toEqual({ status: 'ready' });
  });
});
