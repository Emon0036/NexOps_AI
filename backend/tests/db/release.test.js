import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeOperationalData } from '../../src/db/retention.js';
import { DOCUMENT_CSP, PREVIEW_DOCUMENT_CSP } from '../../src/web/webHost.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

// Commerce E08 gate: owner-only personal-data erasure that keeps the books, and the optional
// single-host web server with server-rendered store share metadata. Synthetic data only.

let pool;
let app;
let distDir;
const users = {};
const biz = {};
const ids = {};
const api = (p) => `/api/v1${p}`;
let seq = 0;
const key = () => `e08-${Date.now()}-${(seq += 1)}-abcdef`;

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
let phoneSeq = 0;
async function guestOrder(quantity = 1) {
  // A fresh phone per order, so checkout creates a separate customer each time.
  const phone = `0171${String(2000000 + (phoneSeq += 1))}`;
  const guest = await browser(app);
  const res = await guest.post(api('/storefronts/e08-shop/orders'), {
    requestKey: key(),
    items: [{ slug: ids.slug, quantity }],
    deliveryOptionId: ids.option,
    contact: { name: 'Erase Me Buyer', phone, email: 'erase.me@example.test' },
    address: { line: 'House 9, Road 2', city: 'Dhaka', area: 'Mirpur' },
    note: 'Ring twice',
    expectedTotal: String(1500 * quantity + 80),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const [[row]] = await pool.execute('SELECT id, customer_id FROM orders WHERE order_number=?', [
    res.body.order.orderNumber,
  ]);
  return {
    id: String(row.id),
    customerId: String(row.customer_id),
    token: res.body.tracking.token,
  };
}
const erase = (client, customerId, body = { confirm: 'ERASE' }, businessId = biz.a) =>
  client.post(api(`/businesses/${businessId}/customers/${customerId}/erase`), body);

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  distDir = mkdtempSync(path.join(tmpdir(), 'nexops-dist-'));
  mkdirSync(path.join(distDir, 'assets'));
  writeFileSync(
    path.join(distDir, 'index.html'),
    '<!doctype html><html><head><meta name="description" content="shell" /><title>NexOps AI</title></head><body><div id="root"></div></body></html>',
  );
  writeFileSync(path.join(distDir, 'assets', 'app-abc123.js'), 'console.log(1);');
  ({ app } = buildDbApp(pool, {
    overrides: { CHECKOUT_ORDERS_PER_10_MIN: '1000', WEB_DIST_DIR: distDir },
  }));
  for (const name of ['e08Owner', 'e08Manager', 'e08Other']) await register(name);
  const owner = await as('e08Owner');
  biz.a = (await owner.post(api('/businesses'), { name: 'E08 Shop' })).body.business.id;
  const other = await as('e08Other');
  biz.b = (await other.post(api('/businesses'), { name: 'E08 Other' })).body.business.id;
  await pool.execute(
    `INSERT INTO business_members (business_id,user_id,role,status) VALUES (?,?,'manager','active')`,
    [biz.a, users.e08Manager.id],
  );
  const created = await owner.post(api(`/businesses/${biz.a}/products`), {
    name: 'Rose <Mist> "Deluxe"',
    sku: 'E08-MIST',
    price: '1500',
    stockQty: 50,
    description: 'Hand-poured & gentle <script>alert(1)</script>',
  });
  ids.product = created.body.product.id;
  const shown = await owner.patch(api(`/businesses/${biz.a}/storefront/products/${ids.product}`), {
    visible: true,
  });
  ids.slug = shown.body.product.slug;
  const saved = await owner.put(api(`/businesses/${biz.a}/storefront`), {
    slug: 'e08-shop',
    accentColor: '#603547',
    tagline: 'Small-batch fragrance from Dhaka',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  const published = await owner.patch(api(`/businesses/${biz.a}/storefront/status`), {
    status: 'published',
  });
  ids.option = published.body.storefront.deliveryOptions[0].id;
}, 60_000);

afterAll(async () => {
  rmSync(distDir, { recursive: true, force: true });
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Commerce E08 personal-data erasure', () => {
  it('is owner-only, tenant-scoped and needs the typed confirmation', async () => {
    const placed = await guestOrder();
    const manager = await as('e08Manager');
    expect((await erase(manager, placed.customerId)).status).toBe(403);
    const other = await as('e08Other');
    expect((await erase(other, placed.customerId, undefined, biz.b)).status).toBe(404);
    expect((await erase(other, placed.customerId)).status).toBe(404);
    const owner = await as('e08Owner');
    for (const body of [{}, { confirm: 'erase' }, { confirm: 'ERASE', extra: 1 }]) {
      expect((await erase(owner, placed.customerId, body)).status).toBe(400);
    }
  });

  it('refuses while an order is in progress, then erases PII and keeps the books', async () => {
    const placed = await guestOrder(2);
    const owner = await as('e08Owner');
    const blocked = await erase(owner, placed.customerId);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('CUSTOMER_HAS_OPEN_ORDERS');

    const statusPath = api(`/businesses/${biz.a}/orders/${placed.id}/status`);
    for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
      expect((await owner.patch(statusPath, { status })).status).toBe(200);
    }
    const [[before]] = await pool.execute('SELECT total, status FROM orders WHERE id=?', [
      placed.id,
    ]);
    const res = await erase(owner, placed.customerId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.customer).toMatchObject({
      name: `Erased customer #${placed.customerId}`,
      phone: null,
      email: null,
    });
    expect(res.body.erased.orders).toBeGreaterThanOrEqual(1);

    const [[row]] = await pool.execute(
      `SELECT total, status, shipping_name, shipping_phone, shipping_email, shipping_address,
              customer_note, tracking_token_hash FROM orders WHERE id=?`,
      [placed.id],
    );
    expect(row).toMatchObject({ total: before.total, status: before.status });
    for (const column of [
      'shipping_name',
      'shipping_phone',
      'shipping_email',
      'shipping_address',
      'customer_note',
      'tracking_token_hash',
    ]) {
      expect(row[column]).toBeNull();
    }
    // The buyer's tracking link stops working.
    const guest = await browser(app);
    const tracked = await guest.post(api('/storefronts/e08-shop/orders/track'), {
      token: placed.token,
    });
    expect(tracked.status).toBe(404);

    // The audit entry records counts, never the erased values.
    const [[audit]] = await pool.execute(
      `SELECT safe_metadata FROM audit_logs WHERE action='customer.erased' AND resource_id=?`,
      [placed.customerId],
    );
    expect(JSON.stringify(audit.safe_metadata)).not.toMatch(/Erase Me|erase\.me|Mirpur|Ring twice/);
  });
});

describe('Commerce E08 single-host web server', () => {
  it('renders escaped store share metadata and keeps private pages out of search', async () => {
    const home = await request(app).get('/store/e08-shop');
    expect(home.status).toBe(200);
    expect(home.headers['content-security-policy']).toBe(DOCUMENT_CSP);
    // Only the store editor's preview page may be framed, and only by the same origin (E01B).
    const previewFrame = await request(app).get('/store-preview/12');
    expect(previewFrame.headers['content-security-policy']).toBe(PREVIEW_DOCUMENT_CSP);
    expect(PREVIEW_DOCUMENT_CSP).toContain("frame-ancestors 'self'");
    expect(previewFrame.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(home.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(home.text).toContain('<title>E08 Shop</title>');
    expect(home.text).toContain('content="Small-batch fragrance from Dhaka"');
    expect(home.text).toContain('property="og:url" content="http://localhost:5173/store/e08-shop"');
    expect(home.text).not.toContain('content="shell"');

    const productPage = await request(app).get(`/store/e08-shop/products/${ids.slug}`);
    expect(productPage.status).toBe(200);
    expect(productPage.text).toContain(
      '<title>Rose &lt;Mist&gt; &quot;Deluxe&quot; | E08 Shop</title>',
    );
    expect(productPage.text).toContain('property="og:type" content="product"');
    expect(productPage.text).not.toContain('<script>alert');

    const checkout = await request(app).get('/store/e08-shop/checkout');
    expect(checkout.text).toContain('<meta name="robots" content="noindex" />');
    expect(checkout.text).not.toContain('og:url');

    const missing = await request(app).get('/store/no-such-shop');
    expect(missing.status).toBe(404);
    expect(missing.text).toContain('noindex');
  });

  it('serves hashed assets immutably, falls back for app routes, and leaves the API alone', async () => {
    const asset = await request(app).get('/assets/app-abc123.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toContain('immutable');
    expect((await request(app).get('/assets/missing-123.js')).status).toBe(404);

    const appRoute = await request(app).get('/businesses/1/orders');
    expect(appRoute.status).toBe(200);
    expect(appRoute.text).toContain('<title>NexOps AI</title>');
    expect(appRoute.headers['cache-control']).toBe('no-cache');

    const apiMiss = await request(app).get('/api/v1/nope');
    expect(apiMiss.status).toBe(404);
    expect(apiMiss.body.error.code).toBe('NOT_FOUND');
    expect(apiMiss.headers['content-security-policy']).toContain("default-src 'none'");
  });
});

describe('Commerce E08 operational retention', () => {
  it('clears handled webhook text, drops old handled events and long-dead sessions only', async () => {
    const [channel] = await pool.execute(
      `INSERT INTO channels
         (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
       VALUES (?,'facebook_messenger',?,'Retention Page',?,?,?) RETURNING id`,
      [biz.a, `ret-${Date.now()}`, randomBytes(32), randomBytes(12), randomBytes(16)],
    );
    const event = async (status, daysAgo) => {
      const [r] = await pool.execute(
        `INSERT INTO meta_webhook_events
           (business_id,channel_id,event_key,message_text,occurred_at,status,updated_at)
         VALUES (?,?,?,?,clock_timestamp(),?,clock_timestamp() - make_interval(days => ?)) RETURNING id`,
        [biz.a, channel.insertId, randomBytes(32), 'Synthetic message text', status, daysAgo],
      );
      return r.insertId;
    };
    const fresh = await event('processed', 0);
    const handled = await event('processed', 2);
    const old = await event('ignored', 31);
    const queued = await event('pending', 40);
    const session = async (expiresDaysAgo) => {
      const [r] = await pool.execute(
        `INSERT INTO sessions (user_id, refresh_token_hash, expires_at)
         VALUES (?, ?, clock_timestamp() - make_interval(days => ?)) RETURNING id`,
        [users.e08Owner.id, randomBytes(32), expiresDaysAgo],
      );
      return r.insertId;
    };
    const dead = await session(31);
    const recent = await session(2);

    const result = await purgeOperationalData(pool);
    expect(result.webhookTextCleared).toBeGreaterThanOrEqual(1);
    const text = async (id) => {
      const [[row]] = await pool.execute(
        'SELECT message_text FROM meta_webhook_events WHERE id=?',
        [id],
      );
      return row?.message_text;
    };
    expect(await text(fresh)).toBe('Synthetic message text');
    expect(await text(handled)).toBeNull();
    expect(await text(old)).toBeUndefined();
    // Queued work is never touched, however old.
    expect(await text(queued)).toBe('Synthetic message text');
    const [[{ n: deadLeft }]] = await pool.execute('SELECT COUNT(*) n FROM sessions WHERE id=?', [
      dead,
    ]);
    const [[{ n: recentLeft }]] = await pool.execute('SELECT COUNT(*) n FROM sessions WHERE id=?', [
      recent,
    ]);
    expect([Number(deadLeft), Number(recentLeft)]).toEqual([0, 1]);
  });
});
