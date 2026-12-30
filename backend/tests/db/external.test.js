import { createHmac } from 'node:crypto';
import request from 'supertest';
import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { browser, buildDbApp, STRONG_PASSWORD } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';
import { processBatch } from '../../src/modules/external/external.worker.js';
import * as woo from '../../src/modules/external/woo.js';

let db, config, app, owner, other, a, b, admin, product;
const origin = 'https://shop.example.org';
const creds = {
  provider: 'woo',
  action: 'connect',
  origin,
  key: 'ck_' + 'a'.repeat(40),
  secret: 'cs_' + 'b'.repeat(40),
};
const remote = {
  id: 88,
  name: 'Remote scarf',
  type: 'simple',
  sku: 'S-1',
  price: '87.50',
  stock_quantity: 999,
};
const wc = {
  id: 902,
  date_modified_gmt: '2025-01-02T10:00:00',
  currency: 'BDT',
  status: 'processing',
  total: '180.00',
  discount_total: '5.00',
  shipping_total: '10.00',
  total_tax: '0',
  fee_lines: [],
  line_items: [{ product_id: 88, sku: 'S-1', quantity: 2, subtotal: '175.00', total: '170.00' }],
};
const api = '/api/v1';
const path = (id) => api + '/businesses/' + id + '/external-stores';
async function setup(name) {
  const user = await browser(app);
  const res = await user.post(api + '/auth/register', {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  const id = (await user.post(api + '/businesses', { name })).body.business.id;
  return { user, id, uid: res.body.user.id };
}
beforeAll(async () => {
  db = createTestPool();
  await freshMigratedDatabase(db);
  ({ app, config } = buildDbApp(db, {
    overrides: {
      COMMERCE_ENCRYPTION_KEY: Buffer.alloc(32, 6).toString('base64'),
      WOO_ALLOWED_ORIGINS: origin,
    },
  }));
  ({ user: owner, id: a } = await setup('Amber'));
  const second = await setup('Slate');
  other = second.user;
  b = second.id;
  await db.execute(
    "INSERT INTO business_members(business_id,user_id,role,status) VALUES (?,?,'manager','active')",
    [a, second.uid],
  );
  admin = (body) => owner.post(path(a), body);
  const [row] = await db.execute(
    "INSERT INTO products(business_id,name,sku,price,cost,stock_qty) VALUES (?,'Scarf','S-1',199,40,5) RETURNING id",
    [a],
  );
  await db.execute(
    "INSERT INTO products(business_id,name,sku,price,cost,stock_qty) VALUES (?,'Other','S-1',88,70,20)",
    [b],
  );
  product = row.insertId;
}, 30000);
afterAll(async () => {
  vi.restoreAllMocks();
  await resetTestDatabase(db);
  await db.end();
});
const batch = () => processBatch(db, config);
function sendWoo(c, data, secret = c.issued) {
  const body = JSON.stringify(data, null, 1);
  return request(app)
    .post(api + '/webhooks/woocommerce?connection=' + c.publicId)
    .type('json')
    .set('X-WC-Webhook-Signature', createHmac('sha256', secret).update(body).digest('base64'))
    .send(body);
}
function sendCustom(c, data, ts = String(Math.floor(Date.now() / 1000))) {
  const body = JSON.stringify(data);
  return request(app)
    .post(api + '/external/orders?connection=' + c.publicId)
    .type('json')
    .set({
      Authorization: 'Bearer ' + c.issued,
      'X-NexOps-Timestamp': ts,
      'X-NexOps-Signature': createHmac('sha256', c.issued)
        .update(ts + '.' + body)
        .digest('hex'),
    })
    .send(body);
}
it('checks owner access, signed raw bytes, replay recovery, immutable pricing and ordered status', async () => {
  expect((await other.get(path(a))).status).toBe(403);
  expect((await other.post(path(a), creds)).status).toBe(403);
  expect((await owner.get(path(b))).status).toBe(404);
  vi.spyOn(woo, 'testShop').mockResolvedValue();
  const get = vi
    .spyOn(woo, 'wooGet')
    .mockImplementation(async (_config, _auth, url) =>
      url.startsWith('products?') ? [remote] : url.startsWith('orders/') ? wc : remote,
    );
  const created = await admin(creds);
  expect(created.status).toBe(200);
  const c = created.body;
  const [[stored]] = await db.query(
    "SELECT credentials FROM external_connections WHERE provider='woo'",
  );
  expect(stored.credentials).not.toContain(creds.secret);
  expect(stored.credentials).not.toContain(c.issued);
  expect((await other.post(path(b), creds)).status).toBe(409);
  expect((await sendWoo(c, wc, 'wrong')).status).toBe(401);
  expect((await sendWoo(c, { ...wc, total: '1' })).status).toBe(422);
  expect((await sendWoo(c, wc)).body).toEqual({ duplicate: false });
  expect((await sendWoo(c, wc)).body).toEqual({ duplicate: true });
  await batch();
  const state = async () =>
    (await owner.get(path(a))).body.connections.find((x) => x.provider === 'woo');
  expect((await state()).events.some((e) => e.failure === 'INVALID_SNAPSHOT')).toBe(true);
  const failed = (await state()).events.find((e) => e.failure !== 'INVALID_SNAPSHOT');
  expect(failed).toMatchObject({ failure: 'MAPPING_REQUIRED', state: 'failed' });
  const preview = async () =>
    (await admin({ provider: 'woo', action: 'preview', page: 1 })).body.products[0];
  const p = await preview();
  expect(p).toMatchObject({ decision: 'map', local: 'Scarf' });
  const mapping = { provider: 'woo', action: 'map', id: p.id, preview: p.preview, mode: 'map' };
  expect((await admin(mapping)).status).toBe(200);
  expect((await admin(mapping)).status).toBe(409);
  expect((await preview()).decision).toBe('conflict');
  expect((await admin({ provider: 'woo', action: 'replay', eventId: failed.id })).status).toBe(200);
  await Promise.all([batch(), batch()]);
  expect((await state()).events.find((e) => e.failure !== 'INVALID_SNAPSHOT').state).toBe('done');
  expect((await admin({ action: 'reconcile', provider: 'woo', id: '902' })).body.duplicate).toBe(
    true,
  );
  await sendWoo(c, { ...wc, status: 'completed', date_modified_gmt: '2025-01-03T10:00:00' });
  await batch();
  await sendWoo(c, { ...wc, status: 'pending', date_modified_gmt: '2025-01-01T10:00:00' });
  await batch();
  expect((await state()).events.find((e) => e.failure !== 'INVALID_SNAPSHOT')).toMatchObject({
    state: 'ignored',
    remoteStatus: 'completed',
    localStatus: 'pending',
  });
  await sendWoo(c, {
    ...wc,
    status: 'completed',
    total: '182.00',
    shipping_total: '12',
    date_modified_gmt: '2025-01-04T10:00:00',
  });
  await batch();
  expect((await state()).events.find((e) => e.failure !== 'INVALID_SNAPSHOT').failure).toBe(
    'SNAPSHOT_CHANGED',
  );
  const [orders] = await db.execute(
    'SELECT o.total,o.source,o.discount,o.delivery_fee,i.unit_price,i.unit_cost FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.business_id=?',
    [a],
  );
  expect(orders).toEqual([
    {
      total: '180.00',
      source: 'external',
      discount: '5.00',
      delivery_fee: '10.00',
      unit_price: '87.50',
      unit_cost: '40.00',
    },
  ]);
  const [moves] = await db.query('SELECT delta_qty FROM inventory_movements');
  expect(moves).toEqual([{ delta_qty: -2 }]);
  const [stocks] = await db.query('SELECT stock_qty,price FROM products ORDER BY id');
  expect(stocks).toMatchObject([{ stock_qty: 3, price: '199.00' }, { stock_qty: 20 }]);
  const draft = { ...remote, id: 89, sku: 'S-2' };
  get.mockResolvedValueOnce([draft]).mockResolvedValueOnce(draft);
  const next = await preview();
  expect(next.decision).toBe('import');
  expect(
    (await admin({ ...mapping, id: '89', preview: next.preview, mode: 'import' })).status,
  ).toBe(200);
  const [[imported]] = await db.query("SELECT status,stock_qty FROM products WHERE sku='S-2'");
  expect(imported).toEqual({ status: 'draft', stock_qty: 0 });
  expect((await admin({ provider: 'woo', action: 'disconnect' })).status).toBe(200);
  expect((await sendWoo(c, wc)).status).toBe(401);
  const renewed = (await admin(creds)).body;
  expect(renewed.publicId).toBe(c.publicId);
  expect((await sendWoo(c, wc)).status).toBe(401);
  expect((await sendWoo(renewed, wc)).body.duplicate).toBe(true);
});
it('authenticates tenant-bound custom orders, backs off on stock failure and resumes once', async () => {
  const c = (await admin({ provider: 'custom', action: 'connect' })).body;
  const d = (await other.post(path(b), { provider: 'custom', action: 'connect' })).body;
  const data = {
    id: 'Z1',
    updatedAt: '2025-01-03T00:00:00Z',
    status: 'pending',
    currency: 'BDT',
    total: '400',
    deliveryFee: '0',
    discount: '0',
    items: [{ id: 'X1', sku: 'S-1', quantity: 4, unitPrice: '100' }],
  };
  expect((await sendCustom({ ...c, publicId: d.publicId }, data)).status).toBe(401);
  expect((await sendCustom(c, data, '1000000000')).status).toBe(401);
  expect((await sendCustom(c, { ...data, businessId: b })).status).toBe(422);
  expect((await admin({ provider: 'custom', action: 'map', id: 'X1', sku: 'S-1' })).status).toBe(
    200,
  );
  expect((await sendCustom(c, data)).status).toBe(202);
  expect((await sendCustom(c, { ...data, status: 'completed' })).status).toBe(409);
  await batch();
  const [[event]] = await db.query(
    "SELECT id,attempts,failure,state,due>clock_timestamp() AS waiting FROM external_events WHERE remote_id='Z1'",
  );
  expect(event).toMatchObject({
    failure: 'INSUFFICIENT_STOCK',
    attempts: 1,
    state: 'queued',
    waiting: true,
  });
  await db.execute('UPDATE products SET stock_qty=8 WHERE id=?', [product]);
  await db.execute('UPDATE external_events SET due=clock_timestamp() WHERE id=?', [event.id]);
  await batch();
  expect((await sendCustom(c, data)).body.duplicate).toBe(true);
  const [[item]] = await db.execute('SELECT stock_qty FROM products WHERE id=?', [product]);
  expect(item.stock_qty).toBe(4);
  const key = (await admin({ provider: 'custom', action: 'connect' })).body;
  expect((await sendCustom(c, data)).status).toBe(401);
  expect((await sendCustom(key, data)).body.duplicate).toBe(true);
  expect(JSON.stringify((await owner.get(path(a))).body)).not.toContain(key.issued);
  const [logs] = await db.query("SELECT safe_metadata FROM audit_logs WHERE action LIKE 'store.%'");
  expect(logs.length).toBeGreaterThan(3);
  expect(JSON.stringify(logs)).not.toContain(c.issued);
});
