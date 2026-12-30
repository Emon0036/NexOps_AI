import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeOperationalData } from '../../src/db/retention.js';
import { createMemoryMailer } from '../../src/shared/mail/mailer.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import { createTestPool, freshMigratedDatabase, uniqueEmail } from './testDatabase.js';

// Commerce 2.2 E01C gate: customer accounts per selling store. Synthetic accounts only; email
// goes to an in-memory test transport. Covers duplicate registration, the same email at two
// stores, wrong passwords, expired and reused links, simultaneous resets, logout in another tab,
// address ownership, staff/customer separation, no private caching, and Page links that never
// decide which account a shopper uses.

const api = (path) => `/api/v1${path}`;
const acct = (slug, path = '') => api(`/storefronts/${slug}/account${path}`);
const SHOPPER_PASSWORD = 'shopper secret 42';
const NEW_PASSWORD = 'brand new secret 77';

let pool;
let app;
let mailer;
const users = {};
const biz = {};
const owners = {};
const ids = {};

const tokenFrom = (message) => /#token=([A-Za-z0-9_-]{43})/.exec(message?.text ?? '')?.[1];
const mailsTo = (to) => mailer.messages.filter((m) => m.to === to);
const lastMailTo = (to) => mailsTo(to).at(-1);
const cookieLine = (res) =>
  (res.headers['set-cookie'] ?? []).find((line) => line.startsWith('nexops_shopper='));
const cookieValue = (res) => cookieLine(res)?.split(';')[0].slice('nexops_shopper='.length);

async function registerOwner(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  users[name] = { id: String(res.body.user.id) };
  return client;
}

async function openStore(owner, businessId, slug) {
  const saved = await owner.put(api(`/businesses/${businessId}/storefront`), {
    slug,
    accentColor: '#603547',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const published = await owner.patch(api(`/businesses/${businessId}/storefront/status`), {
    status: 'published',
  });
  expect(published.status).toBe(200);
  return published.body.storefront.deliveryOptions[0].id;
}

/** A shopper's browser: CSRF token, app Origin and its own cookie jar. */
const shopper = () => browser(app);

async function signUp(slug, email, name = 'Shopper One') {
  const client = await shopper();
  const res = await client.post(acct(slug, '/register'), {
    name,
    email,
    password: SHOPPER_PASSWORD,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { client, res };
}

async function signInAs(slug, email, password = SHOPPER_PASSWORD) {
  const client = await shopper();
  const res = await client.post(acct(slug, '/login'), { email, password });
  return { client, res };
}

const addressInput = (overrides = {}) => ({
  label: 'Home',
  recipientName: 'Nusrat Jahan',
  phone: '01711-000111',
  line: 'House 12, Road 5, Dhanmondi',
  area: 'Dhanmondi',
  city: 'Dhaka',
  ...overrides,
});

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  mailer = createMemoryMailer();
  ({ app } = buildDbApp(pool, {
    mailer,
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', CUSTOMER_REGISTRATIONS_PER_HOUR: '1000' },
  }));
  owners.a = await registerOwner('ownerA');
  owners.b = await registerOwner('ownerB');
  biz.a = (await owners.a.post(api('/businesses'), { name: 'Noksha' })).body.business.id;
  biz.b = (await owners.b.post(api('/businesses'), { name: 'Other Owner Shop' })).body.business.id;
  const created = await owners.a.post(api(`/businesses/${biz.a}/products`), {
    name: 'Cotton Kurti',
    sku: 'NK-KURTI',
    price: '1250',
    cost: '600',
    stockQty: 20,
  });
  expect(created.status).toBe(201);
  ids.kurti = created.body.product;
  await owners.a.patch(api(`/businesses/${biz.a}/storefront/products/${ids.kurti.id}`), {
    visible: true,
  });
  ids.optionA = await openStore(owners.a, biz.a, 'noksha-shop');
  const listed = await request(app).get(api('/storefronts/noksha-shop/products'));
  ids.kurti.slug = listed.body.items[0].slug;
  await openStore(owners.b, biz.b, 'other-shop');
}, 120_000);

afterAll(async () => {
  await pool?.end();
});

describe('registration and sign-in', () => {
  const email = 'nusrat.shopper@example.test';

  it('registers once per store, signs in with a store-scoped HttpOnly cookie and never claims past orders', async () => {
    // A guest order placed earlier with the same email stays a guest order.
    const guest = await shopper();
    const placed = await guest.post(api('/storefronts/noksha-shop/orders'), {
      requestKey: 'guest-before-account-0001',
      items: [{ slug: ids.kurti.slug, quantity: 1 }],
      deliveryOptionId: ids.optionA,
      contact: { name: 'Nusrat Jahan', phone: '01711000111', email },
      address: { line: 'House 12, Road 5', city: 'Dhaka', area: null },
      note: null,
      expectedTotal: '1330',
    });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const [[before]] = await pool.execute(
      'SELECT COUNT(*) AS n FROM customers WHERE business_id = ?',
      [biz.a],
    );

    const { client, res } = await signUp('noksha-shop', `  ${email.toUpperCase()} `);
    expect(res.body.account).toEqual({
      id: expect.any(String),
      name: 'Shopper One',
      email,
      phone: null,
      emailVerified: false,
      notifications: { orderUpdates: true, requestUpdates: true },
      createdAt: expect.any(String),
    });
    expect(res.headers['cache-control']).toBe('no-store');
    const line = cookieLine(res);
    expect(line).toMatch(/Path=\/api\/v1\/storefronts\/noksha-shop;/);
    expect(line).toMatch(/HttpOnly/);
    expect(line).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toMatch(/password|hash|business/i);

    const session = await client.get(acct('noksha-shop', '/session'));
    expect(session.body.account.email).toBe(email);
    expect(session.headers['cache-control']).toBe('no-store');

    // Registration touched neither the CRM customers nor the guest order.
    const [[after]] = await pool.execute(
      'SELECT COUNT(*) AS n FROM customers WHERE business_id = ?',
      [biz.a],
    );
    expect(after.n).toBe(before.n);
    // Same email and phone, yet the guest order is not attached to the new account.
    const [[guestOrder]] = await pool.execute(
      'SELECT customer_account_id FROM orders WHERE business_id = ? AND order_number = ?',
      [biz.a, placed.body.order.orderNumber],
    );
    expect(guestOrder.customer_account_id).toBeNull();
    const mine = await client.get(acct('noksha-shop', '/orders'));
    expect(mine.status).toBe(200);
    expect(mine.body.items).toEqual([]);

    // The verification email links to the configured origin, never the request Host.
    const mail = lastMailTo(email);
    expect(mail.subject).toMatch(/Confirm your email/);
    expect(mail.text).toContain(`${TEST_ORIGIN}/store/noksha-shop/account/verify#token=`);
    ids.firstEmail = email;
  });

  it('refuses a duplicate in the same store but allows the same email at another store', async () => {
    const dup = await (
      await shopper()
    ).post(acct('noksha-shop', '/register'), {
      name: 'Someone Else',
      email: 'Nusrat.Shopper@Example.test',
      password: SHOPPER_PASSWORD,
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_TAKEN');

    const other = await signUp('other-shop', ids.firstEmail, 'Shopper at B');
    expect(other.res.body.account.id).not.toBe(undefined);
    const [rows] = await pool.execute(
      'SELECT business_id FROM customer_accounts WHERE email = ? ORDER BY business_id',
      [ids.firstEmail],
    );
    expect(rows.map((r) => String(r.business_id))).toEqual([String(biz.a), String(biz.b)].sort());

    // Store B's cookie is never sent to store A (path), and even when forged onto a store A
    // request, the session belongs to another store.
    const forged = await request(app)
      .get(acct('noksha-shop', '/addresses'))
      .set('Cookie', `nexops_shopper=${cookieValue(other.res)}`);
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe('CUSTOMER_UNAUTHENTICATED');
    const otherSession = await other.client.get(acct('noksha-shop', '/session'));
    expect(otherSession.body.account).toBeNull();
  });

  it('registers shoppers who arrive at the same moment', async () => {
    const clients = await Promise.all(Array.from({ length: 8 }, () => shopper()));
    const results = await Promise.all(
      clients.map((client, i) =>
        client.post(acct('noksha-shop', '/register'), {
          name: 'Same Moment',
          email: `moment${i}@example.test`,
          password: SHOPPER_PASSWORD,
        }),
      ),
    );
    expect(results.map((res) => res.status)).toEqual(Array(8).fill(201));
  });

  it('answers the same generic error for a wrong password and an unknown email', async () => {
    const wrong = await signInAs('noksha-shop', ids.firstEmail, 'not the password 1');
    const unknown = await signInAs('noksha-shop', 'nobody@example.test');
    for (const { res } of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      });
      expect(cookieLine(res)).toBeUndefined();
    }
  });

  it('starts a new session at sign-in and ends the one the browser held', async () => {
    const first = await signInAs('noksha-shop', ids.firstEmail);
    expect(first.res.status).toBe(200);
    const oldToken = cookieValue(first.res);
    const again = await first.client.post(acct('noksha-shop', '/login'), {
      email: ids.firstEmail,
      password: SHOPPER_PASSWORD,
    });
    expect(again.status).toBe(200);
    expect(cookieValue(again)).not.toBe(oldToken);
    const replay = await request(app)
      .get(acct('noksha-shop', '/addresses'))
      .set('Cookie', `nexops_shopper=${oldToken}`);
    expect(replay.status).toBe(401);
    const current = await first.client.get(acct('noksha-shop', '/addresses'));
    expect(current.status).toBe(200);
  });
});

describe('email verification and change', () => {
  it('verifies once; reused and expired links fail', async () => {
    const email = 'verify.me@example.test';
    const { client } = await signUp('noksha-shop', email);
    const token = tokenFrom(lastMailTo(email));
    const visitor = await shopper();
    const ok = await visitor.post(acct('noksha-shop', '/email/verify'), { token });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ status: 'verified' });
    expect((await client.get(acct('noksha-shop', '/session'))).body.account.emailVerified).toBe(
      true,
    );
    const reused = await visitor.post(acct('noksha-shop', '/email/verify'), { token });
    expect(reused.status).toBe(400);
    expect(reused.body.error.code).toBe('INVALID_TOKEN');

    // A link from store A does nothing at store B.
    const second = await signUp('noksha-shop', 'verify.two@example.test');
    const token2 = tokenFrom(lastMailTo('verify.two@example.test'));
    const crossStore = await visitor.post(acct('other-shop', '/email/verify'), { token: token2 });
    expect(crossStore.status).toBe(400);
    await pool.execute(
      "UPDATE customer_tokens SET expires_at = clock_timestamp() - INTERVAL '1 minute' WHERE business_id = ? AND used_at IS NULL",
      [biz.a],
    );
    const expired = await visitor.post(acct('noksha-shop', '/email/verify'), { token: token2 });
    expect(expired.status).toBe(400);
    const resend = await second.client.post(acct('noksha-shop', '/email/resend'));
    expect(resend.body).toEqual({ sent: true });
    const fresh = tokenFrom(lastMailTo('verify.two@example.test'));
    expect(fresh).not.toBe(token2);
    expect(
      (await visitor.post(acct('noksha-shop', '/email/verify'), { token: fresh })).status,
    ).toBe(200);
  });

  it('changes the email only after the new address confirms, and tells the old one', async () => {
    const email = 'old.address@example.test';
    const { client } = await signUp('noksha-shop', email);
    const wrong = await client.post(acct('noksha-shop', '/email'), {
      email: 'new.address@example.test',
      currentPassword: 'wrong password 123',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
    const taken = await client.post(acct('noksha-shop', '/email'), {
      email: ids.firstEmail,
      currentPassword: SHOPPER_PASSWORD,
    });
    expect(taken.status).toBe(409);

    const asked = await client.post(acct('noksha-shop', '/email'), {
      email: 'new.address@example.test',
      currentPassword: SHOPPER_PASSWORD,
    });
    expect(asked.status).toBe(202);
    expect((await client.get(acct('noksha-shop', '/session'))).body.account.email).toBe(email);
    expect(lastMailTo(email).subject).toMatch(/Email change requested/);
    const token = tokenFrom(lastMailTo('new.address@example.test'));
    const confirmed = await client.post(acct('noksha-shop', '/email/verify'), { token });
    expect(confirmed.body).toEqual({ status: 'changed' });
    const account = (await client.get(acct('noksha-shop', '/session'))).body.account;
    expect(account).toMatchObject({ email: 'new.address@example.test', emailVerified: true });
    expect(lastMailTo(email).subject).toMatch(/email was changed/);
    expect((await signInAs('noksha-shop', 'new.address@example.test')).res.status).toBe(200);
  });
});

describe('password recovery and change', () => {
  const email = 'recover.me@example.test';
  let device1;
  let device2;

  beforeAll(async () => {
    ({ client: device1 } = await signUp('noksha-shop', email));
    ({ client: device2 } = await signInAs('noksha-shop', email));
  });

  it('answers recovery generically and sends only to real accounts', async () => {
    const before = mailer.messages.length;
    const unknown = await (
      await shopper()
    ).post(acct('noksha-shop', '/password/forgot'), {
      email: 'ghost@example.test',
    });
    const known = await (await shopper()).post(acct('noksha-shop', '/password/forgot'), { email });
    expect(unknown.status).toBe(202);
    expect(known.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mailer.messages.slice(before).map((m) => m.to)).toEqual([email]);
  });

  it('lets only one of two simultaneous resets use a link, then revokes every session', async () => {
    // A newer request supersedes the older link.
    const older = tokenFrom(lastMailTo(email));
    await (await shopper()).post(acct('noksha-shop', '/password/forgot'), { email });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const token = tokenFrom(lastMailTo(email));
    expect(token).not.toBe(older);
    const stale = await (
      await shopper()
    ).post(acct('noksha-shop', '/password/reset'), {
      token: older,
      password: NEW_PASSWORD,
    });
    expect(stale.status).toBe(400);

    const [a, b] = await Promise.all([
      (await shopper()).post(acct('noksha-shop', '/password/reset'), {
        token,
        password: NEW_PASSWORD,
      }),
      (await shopper()).post(acct('noksha-shop', '/password/reset'), {
        token,
        password: 'attacker choice 999',
      }),
    ]);
    expect([a.status, b.status].sort()).toEqual([204, 400]);
    const winner = a.status === 204 ? NEW_PASSWORD : 'attacker choice 999';

    for (const device of [device1, device2]) {
      const res = await device.get(acct('noksha-shop', '/addresses'));
      expect(res.status).toBe(401);
    }
    expect((await signInAs('noksha-shop', email)).res.status).toBe(401);
    const signedIn = await signInAs('noksha-shop', email, winner);
    expect(signedIn.res.status).toBe(200);
    ids.recovered = { client: signedIn.client, password: winner };
    const reused = await (
      await shopper()
    ).post(acct('noksha-shop', '/password/reset'), {
      token,
      password: 'another one 4242',
    });
    expect(reused.status).toBe(400);
  });

  it('rejects an expired reset link', async () => {
    await (await shopper()).post(acct('noksha-shop', '/password/forgot'), { email });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const token = tokenFrom(lastMailTo(email));
    await pool.execute(
      "UPDATE customer_tokens SET expires_at = clock_timestamp() - INTERVAL '1 second' WHERE purpose = 'reset_password' AND used_at IS NULL",
    );
    const res = await (
      await shopper()
    ).post(acct('noksha-shop', '/password/reset'), {
      token,
      password: 'too late now 1234',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('changes the password, rotates this session and signs out other devices', async () => {
    const { client, password } = ids.recovered;
    const other = await signInAs('noksha-shop', email, password);
    const wrong = await client.post(acct('noksha-shop', '/password'), {
      currentPassword: 'definitely wrong 1',
      newPassword: 'changed again 5678',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details.issues[0].path).toBe('currentPassword');
    const weak = await client.post(acct('noksha-shop', '/password'), {
      currentPassword: password,
      newPassword: 'short',
    });
    expect(weak.status).toBe(400);
    const changed = await client.post(acct('noksha-shop', '/password'), {
      currentPassword: password,
      newPassword: 'changed again 5678',
    });
    expect(changed.status).toBe(204);
    expect(cookieLine(changed)).toBeDefined();
    expect((await client.get(acct('noksha-shop', '/addresses'))).status).toBe(200);
    expect((await other.client.get(acct('noksha-shop', '/addresses'))).status).toBe(401);
  });
});

describe('addresses', () => {
  let alice;
  let bob;

  beforeAll(async () => {
    ({ client: alice } = await signUp('noksha-shop', 'alice.addr@example.test', 'Alice'));
    ({ client: bob } = await signUp('noksha-shop', 'bob.addr@example.test', 'Bob'));
  });

  it('keeps exactly one default and promotes another when the default is deleted', async () => {
    const first = await alice.post(acct('noksha-shop', '/addresses'), addressInput());
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.address).toMatchObject({ isDefault: true, phone: '01711000111' });
    const second = await alice.post(
      acct('noksha-shop', '/addresses'),
      addressInput({ label: 'Office', line: 'Level 4, Gulshan Avenue', isDefault: true }),
    );
    expect(second.body.address.isDefault).toBe(true);
    const third = await alice.post(
      acct('noksha-shop', '/addresses'),
      addressInput({ label: 'Parents', line: 'Village Road, Sylhet', city: 'Sylhet' }),
    );
    expect(third.body.address.isDefault).toBe(false);
    let list = (await alice.get(acct('noksha-shop', '/addresses'))).body.addresses;
    expect(list.filter((a) => a.isDefault).map((a) => a.label)).toEqual(['Office']);

    const swapped = await alice.post(
      acct('noksha-shop', `/addresses/${first.body.address.id}/default`),
    );
    expect(swapped.body.addresses.filter((a) => a.isDefault).map((a) => a.label)).toEqual(['Home']);

    const edited = await alice.patch(acct('noksha-shop', `/addresses/${third.body.address.id}`), {
      area: 'Zindabazar',
    });
    expect(edited.body.address).toMatchObject({ area: 'Zindabazar', label: 'Parents' });

    const afterDelete = await alice.delete(
      acct('noksha-shop', `/addresses/${first.body.address.id}`),
    );
    list = afterDelete.body.addresses;
    expect(list).toHaveLength(2);
    expect(list.filter((a) => a.isDefault).map((a) => a.label)).toEqual(['Parents']);
    ids.aliceAddress = third.body.address.id;
  });

  it('never lets one shopper read or change another shopper’s address', async () => {
    const id = ids.aliceAddress;
    expect((await bob.get(acct('noksha-shop', '/addresses'))).body.addresses).toEqual([]);
    expect(
      (await bob.patch(acct('noksha-shop', `/addresses/${id}`), { city: 'Khulna' })).status,
    ).toBe(404);
    expect((await bob.post(acct('noksha-shop', `/addresses/${id}/default`))).status).toBe(404);
    expect((await bob.delete(acct('noksha-shop', `/addresses/${id}`))).status).toBe(404);
    const [[row]] = await pool.execute('SELECT city FROM customer_addresses WHERE id = ?', [id]);
    expect(row.city).toBe('Sylhet');
  });

  it('validates fields, rejects mass assignment and caps the list', async () => {
    const bad = await bob.post(
      acct('noksha-shop', '/addresses'),
      addressInput({ phone: 'call me', accountId: '1' }),
    );
    expect(bad.status).toBe(400);
    for (let i = 0; i < 10; i += 1) {
      const res = await bob.post(
        acct('noksha-shop', '/addresses'),
        addressInput({ label: `Place ${i}` }),
      );
      expect(res.status).toBe(201);
    }
    const over = await bob.post(acct('noksha-shop', '/addresses'), addressInput());
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('ADDRESS_LIMIT');
  });
});

describe('sessions, separation and caching', () => {
  it('signs out everywhere the cookie is used, as another tab sees on its next request', async () => {
    const { client, res } = await signUp('noksha-shop', 'two.tabs@example.test');
    const token = cookieValue(res);
    const out = await client.post(acct('noksha-shop', '/logout'));
    expect(out.status).toBe(204);
    expect(cookieLine(out)).toMatch(/Expires=Thu, 01 Jan 1970/);
    const otherTab = await request(app)
      .get(acct('noksha-shop', '/addresses'))
      .set('Cookie', `nexops_shopper=${token}`);
    expect(otherTab.status).toBe(401);
    const session = await request(app)
      .get(acct('noksha-shop', '/session'))
      .set('Cookie', `nexops_shopper=${token}`);
    expect(session.body.account).toBeNull();
  });

  it('ends idle and expired sessions', async () => {
    const { client } = await signUp('noksha-shop', 'idle.one@example.test');
    await pool.execute(
      `UPDATE customer_sessions s SET last_seen_at = clock_timestamp() - INTERVAL '15 days'
         FROM customer_accounts a
        WHERE a.id = s.account_id AND a.email = 'idle.one@example.test'`,
    );
    expect((await client.get(acct('noksha-shop', '/addresses'))).status).toBe(401);
    const second = await signInAs('noksha-shop', 'idle.one@example.test');
    await pool.execute(
      `UPDATE customer_sessions s SET expires_at = clock_timestamp() - INTERVAL '1 second'
         FROM customer_accounts a
        WHERE a.id = s.account_id AND a.email = 'idle.one@example.test'
          AND s.revoked_at IS NULL`,
    );
    expect((await second.client.get(acct('noksha-shop', '/addresses'))).status).toBe(401);
  });

  it('keeps staff and customer sessions independent in one browser', async () => {
    const owner = owners.a;
    const res = await owner.post(acct('noksha-shop', '/register'), {
      name: 'Owner Shopping',
      email: 'owner.as.shopper@example.test',
      password: SHOPPER_PASSWORD,
    });
    expect(res.status).toBe(201);
    // Both work side by side.
    expect((await owner.get(api('/businesses'))).status).toBe(200);
    expect((await owner.get(acct('noksha-shop', '/addresses'))).status).toBe(200);
    // A customer session is not a staff session, and a staff session is not a customer one.
    const customerOnly = await request(app)
      .get(api('/businesses'))
      .set('Cookie', `nexops_shopper=${cookieValue(res)}`);
    expect(customerOnly.status).toBe(401);
    const staffOnly = await signUp('other-shop', 'staffless@example.test');
    expect(staffOnly.res.status).toBe(201);
    expect((await staffOnly.client.get(api('/businesses'))).status).toBe(401);
    // Signing out of the store leaves the owner signed in to the dashboard.
    await owner.post(acct('noksha-shop', '/logout'));
    expect((await owner.get(api('/businesses'))).status).toBe(200);
    expect((await owner.get(acct('noksha-shop', '/addresses'))).status).toBe(401);
  });

  it('denies customers every staff action, including on their own store', async () => {
    const { client } = await signUp('noksha-shop', 'curious.shopper@example.test');
    for (const [method, path] of [
      ['get', `/businesses/${biz.a}/orders`],
      ['get', `/businesses/${biz.a}/customers`],
      ['put', `/businesses/${biz.a}/storefront`],
      ['post', `/businesses/${biz.a}/storefront/editor/publish`],
    ]) {
      const res = await client[method](api(path), {});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses direct calls without a session, CSRF token or the app Origin', async () => {
    for (const [method, path] of [
      ['get', '/addresses'],
      ['post', '/addresses'],
      ['patch', '/profile'],
      ['post', '/password'],
      ['post', '/email'],
      ['post', '/email/resend'],
    ]) {
      const res = await (await shopper())[method](acct('noksha-shop', path), {});
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.body.error.code).toBe('CUSTOMER_UNAUTHENTICATED');
    }
    const noCsrf = await request(app)
      .post(acct('noksha-shop', '/login'))
      .set('Origin', TEST_ORIGIN)
      .send({ email: ids.firstEmail, password: SHOPPER_PASSWORD });
    expect(noCsrf.status).toBe(403);
    const client = await shopper();
    const foreign = await client.agent
      .post(acct('noksha-shop', '/login'))
      .set({ Origin: 'https://evil.example', 'X-CSRF-Token': client.csrf })
      .send({ email: ids.firstEmail, password: SHOPPER_PASSWORD });
    expect(foreign.status).toBe(403);
  });

  it('keeps the public store cacheable and free of account data', async () => {
    const { client } = await signUp('noksha-shop', 'cache.check@example.test');
    const store = await client.get(api('/storefronts/noksha-shop'));
    expect(store.status).toBe(200);
    expect(store.headers['cache-control']).toBe('public, no-cache');
    expect(JSON.stringify(store.body)).not.toContain('cache.check@example.test');
    const profile = await client.patch(acct('noksha-shop', '/profile'), {
      phone: '+880 1711-222333',
    });
    expect(profile.body.account.phone).toBe('+8801711222333');
    expect(profile.headers['cache-control']).toBe('no-store');
  });
});

describe('one account for the whole shop, whichever Page brought the shopper', () => {
  it('keeps sign-in and addresses when a Page disconnects and its link is revoked', async () => {
    const [channel] = await pool.execute(
      `INSERT INTO channels
         (business_id, platform, external_account_id, display_name, token_ciphertext, token_nonce, token_auth_tag)
       VALUES (?, 'facebook_messenger', '990001', 'Noksha Page', ?, ?, ?) RETURNING id`,
      [biz.a, randomBytes(48), randomBytes(12), randomBytes(16)],
    );
    const [link] = await pool.execute(
      `INSERT INTO store_page_links
         (store_business_id, channel_business_id, channel_id, ref_slug, linked_by_user_id,
          rights_verified_at, rights_expires_at)
       VALUES (?, ?, ?, 'noksha-page', ?, clock_timestamp(), clock_timestamp() + INTERVAL '30 days') RETURNING id`,
      [biz.a, biz.a, channel.insertId, users.ownerA.id],
    );
    const { client } = await signUp('noksha-shop', 'page.visitor@example.test');
    await client.post(acct('noksha-shop', '/addresses'), addressInput());
    expect((await client.get(api('/storefronts/noksha-shop?ref=noksha-page'))).status).toBe(200);

    await pool.execute(
      `UPDATE store_page_links SET status = 'revoked', revoked_at = clock_timestamp(),
              revoked_by_user_id = ? WHERE id = ?`,
      [users.ownerA.id, link.insertId],
    );
    // The Page itself disconnects too: its token is dropped.
    await pool.execute(
      "UPDATE channels SET status = 'disconnected', token_ciphertext = NULL, token_nonce = NULL, token_auth_tag = NULL WHERE id = ?",
      [channel.insertId],
    );
    const session = await client.get(acct('noksha-shop', '/session'));
    expect(session.body.account.email).toBe('page.visitor@example.test');
    expect((await client.get(acct('noksha-shop', '/addresses'))).body.addresses).toHaveLength(1);
    expect((await signInAs('noksha-shop', 'page.visitor@example.test')).res.status).toBe(200);
  });

  it('closes account routes while the store is unpublished, except the order history', async () => {
    const { client } = await signUp('other-shop', 'paused.store@example.test');
    await owners.b.patch(api(`/businesses/${biz.b}/storefront/status`), { status: 'draft' });
    // E03: signing in and reading one's own orders keep working; everything else is closed.
    expect((await client.get(acct('other-shop', '/session'))).status).toBe(200);
    expect((await client.get(acct('other-shop', '/orders'))).body.store.open).toBe(false);
    expect((await client.get(acct('other-shop', '/addresses'))).status).toBe(404);
    expect((await client.get(acct('other-shop', '/shopping'))).status).toBe(404);
    expect((await client.get(api('/storefronts/other-shop'))).status).toBe(404);
    await owners.b.patch(api(`/businesses/${biz.b}/storefront/status`), { status: 'published' });
    const back = await client.get(acct('other-shop', '/session'));
    expect(back.body.account.email).toBe('paused.store@example.test');
  });
});

describe('signed-in cart and wishlist', () => {
  it('merges once by SKU and keeps cart and wishlist isolated by store', async () => {
    const email = 'shopping.check@example.test';
    const { client } = await signUp('noksha-shop', email);

    const merged = await client.post(acct('noksha-shop', '/shopping/merge'), {
      cart: [
        { slug: ids.kurti.slug, qty: 2 },
        { slug: ids.kurti.slug, qty: 3 },
      ],
      wishlist: [ids.kurti.slug, ids.kurti.slug],
    });
    expect(merged.status).toBe(200);
    expect(merged.body.cart).toEqual([{ slug: ids.kurti.slug, qty: 5 }]);
    expect(merged.body.wishlist).toEqual([ids.kurti.slug]);

    const refreshed = await client.get(acct('noksha-shop', '/shopping'));
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.cart).toEqual([{ slug: ids.kurti.slug, qty: 5 }]);

    const replaced = await client.put(acct('noksha-shop', '/shopping'), {
      cart: [{ slug: ids.kurti.slug, qty: 1 }],
      wishlist: [],
    });
    expect(replaced.status).toBe(200);
    expect(replaced.body.cart).toEqual([{ slug: ids.kurti.slug, qty: 1 }]);
    expect(replaced.body.wishlist).toEqual([]);

    const other = await signUp('other-shop', 'shopping.other@example.test');
    expect((await other.client.get(acct('other-shop', '/shopping'))).body).toEqual({
      cart: [],
      wishlist: [],
    });
  });
});

describe('retention', () => {
  it('deletes long-dead customer sessions and old links, never live ones', async () => {
    const { client } = await signUp('noksha-shop', 'retention.check@example.test');
    const [[account]] = await pool.execute(
      "SELECT id FROM customer_accounts WHERE email = 'retention.check@example.test'",
    );
    const [old] = await pool.execute(
      `INSERT INTO customer_sessions (business_id, account_id, token_hash, expires_at, revoked_at)
       VALUES (?, ?, ?, clock_timestamp() + INTERVAL '1 day', clock_timestamp() - INTERVAL '31 days') RETURNING id`,
      [biz.a, account.id, randomBytes(32)],
    );
    await pool.execute(
      `UPDATE customer_tokens SET used_at = clock_timestamp() - INTERVAL '8 days'
        WHERE account_id = ?`,
      [account.id],
    );
    const result = await purgeOperationalData(pool);
    expect(result.customerSessionsDeleted).toBeGreaterThanOrEqual(1);
    expect(result.customerTokensDeleted).toBeGreaterThanOrEqual(1);
    const [[gone]] = await pool.execute(
      'SELECT COUNT(*) AS n FROM customer_sessions WHERE id = ?',
      [old.insertId],
    );
    expect(Number(gone.n)).toBe(0);
    expect((await client.get(acct('noksha-shop', '/addresses'))).status).toBe(200);
  });
});

describe('rate limits', () => {
  it('locks one email after five failed sign-ins in a store', async () => {
    const fresh = buildDbApp(pool, { mailer }).app;
    const client = await browser(fresh);
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await client.post(acct('noksha-shop', '/login'), {
        email: 'alice.addr@example.test',
        password: `wrong password ${i}`,
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    // Another store's account with another email is unaffected.
    const other = await client.post(acct('other-shop', '/login'), {
      email: ids.firstEmail,
      password: SHOPPER_PASSWORD,
    });
    expect(other.status).toBe(200);
  });

  it('limits recovery requests per email', async () => {
    const fresh = buildDbApp(pool, { mailer }).app;
    const client = await browser(fresh);
    const statuses = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await client.post(acct('noksha-shop', '/password/forgot'), {
        email: 'bob.addr@example.test',
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([202, 202, 202, 429]);
  });
});
