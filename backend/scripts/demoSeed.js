#!/usr/bin/env node
/**
 * Seeds two independent demo businesses (Elora, fragrances; Noksha, apparel) for the
 * three-minute demo in NexOps_Commerce/DEMO.md. Development only.
 *
 *   DEMO_PASSWORD='…' npm run demo:seed -w backend            seed the DB_* database
 *   DEMO_PASSWORD='…' npm run demo:seed -w backend -- --allow-remote
 *
 * Everything goes through the real HTTP API in-process (validation, audit log, order path,
 * stock movements), so the data looks exactly like data created in the app. All names, phone
 * numbers and addresses are synthetic and labelled "(demo)"; emails use the reserved
 * example.com domain. Re-running is safe: a business whose demo owner already exists is skipped.
 * The password comes from DEMO_PASSWORD and is never printed.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { isLoopbackHost } from '../src/config/database.js';
import { loadConfig } from '../src/config/env.js';
import { createDatabasePool } from '../src/db/pool.js';
import { createLogger } from '../src/shared/logger.js';
import { paintProduct } from './demoImages.js';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const { values: args } = parseArgs({
  options: { 'allow-remote': { type: 'boolean', default: false } },
});

function fail(message) {
  console.error(`demo:seed: ${message}`);
  process.exit(1);
}
if (process.env.NODE_ENV === 'production') fail('refusing to seed demo data in production.');
const password = process.env.DEMO_PASSWORD ?? '';
if (password.length < 12) fail('set DEMO_PASSWORD (at least 12 characters) for the demo owners.');
// Many guest orders in one run; this only affects this process.
process.env.CHECKOUT_ORDERS_PER_10_MIN = '1000';
process.env.LOG_LEVEL = 'silent';

const config = loadConfig();
if (!isLoopbackHost(config.database.host) && !args['allow-remote'])
  fail('the DATABASE_URL host is remote. Re-run with --allow-remote once you have approved it.');

const DEMO = {
  elora: {
    owner: { name: 'Elora Demo Owner', email: 'owner@elora-demo.example.com' },
    business: { name: 'Elora Fragrances (demo)', category: 'Beauty & Personal care' },
    store: {
      slug: 'elora-demo',
      displayName: 'Elora',
      tagline: 'Light, everyday fragrances. Demo store with sample data.',
      heroTitle: 'Scents for warm days',
      heroBody: 'This is a demonstration store. Products and orders are sample data.',
      accentColor: '#6b2d4f',
      look: 'editorial',
      freeDeliveryMin: '3000',
      deliveryOptions: [
        { label: 'Inside Dhaka', fee: '80', eta: '1–2 days' },
        { label: 'Outside Dhaka', fee: '150', eta: '3–5 days' },
      ],
      codNote: 'Demo store: please keep the exact amount ready.',
      shippingPolicy: 'Demo policy. Inside Dhaka in 1–2 days, outside Dhaka in 3–5 days.',
      returnsPolicy: 'Demo policy. Unopened bottles can be returned within 3 days of delivery.',
      privacyPolicy: 'Demo policy. We use your phone and address only to deliver your order.',
      contactPhone: '01000000000',
    },
    background: ['#f6eef2', '#e9d6e0'],
    products: [
      [
        'Rose Mist Eau de Parfum 50 ml',
        'ELR-ROSE-50',
        'Eau de parfum',
        '1850',
        '900',
        24,
        5,
        ['#d98ca5', '#6b2d4f'],
      ],
      [
        'Jasmine Dew Body Mist 100 ml',
        'ELR-JAS-100',
        'Body mist',
        '950',
        '420',
        40,
        8,
        ['#f1e3b5', '#a07b2c'],
      ],
      [
        'Oud Noir Eau de Parfum 50 ml',
        'ELR-OUD-50',
        'Eau de parfum',
        '3200',
        '1700',
        6,
        8,
        ['#4a3328', '#c9a46a'],
      ],
      [
        'Citrus Bloom Eau de Toilette 75 ml',
        'ELR-CIT-75',
        'Eau de toilette',
        '1450',
        '700',
        0,
        5,
        ['#f5c76b', '#3f7d3a'],
      ],
      [
        'Sandal Amber Attar 12 ml',
        'ELR-SAN-12',
        'Attar',
        '1200',
        '520',
        15,
        4,
        ['#c98d4f', '#5a3a1e'],
      ],
    ],
    expenses: [
      ['1200', 'Packaging', 'Gift boxes (demo)'],
      ['2500', 'Marketing', 'Facebook ads (demo)'],
    ],
  },
  noksha: {
    owner: { name: 'Noksha Demo Owner', email: 'owner@noksha-demo.example.com' },
    business: { name: 'Noksha Apparel (demo)', category: 'Fashion & Clothing' },
    store: {
      slug: 'noksha-demo',
      displayName: 'Noksha',
      tagline: 'Handloom and block-print clothing. Demo store with sample data.',
      heroTitle: 'Made by hand, worn every day',
      heroBody: 'This is a demonstration store. Products and orders are sample data.',
      accentColor: '#1f5f5b',
      look: 'modern',
      freeDeliveryMin: null,
      deliveryOptions: [
        { label: 'Inside Dhaka', fee: '70', eta: '1–3 days' },
        { label: 'Outside Dhaka', fee: '130', eta: '3–6 days' },
      ],
      codNote: null,
      shippingPolicy: 'Demo policy. Orders ship within 2 days.',
      returnsPolicy: 'Demo policy. Exchanges within 7 days if unworn with tags.',
      privacyPolicy: 'Demo policy. Your details are used only for delivery.',
      contactPhone: '01000000009',
    },
    background: ['#eef4f2', '#d5e6e2'],
    products: [
      [
        'Block-print Cotton Kurti',
        'NKS-KURTI-BP',
        'Kurti',
        '1650',
        '800',
        30,
        6,
        ['#c4553a', '#f2d7a6'],
      ],
      [
        'Handloom Saree, Indigo',
        'NKS-SAREE-IND',
        'Saree',
        '4800',
        '2900',
        5,
        6,
        ['#27406b', '#d9b45a'],
      ],
      [
        'Linen Panjabi, Sand',
        'NKS-PANJ-LIN',
        'Panjabi',
        '2450',
        '1300',
        18,
        5,
        ['#cbb994', '#6d5b3a'],
      ],
      ['Nakshi Dupatta', 'NKS-DUP-NAK', 'Dupatta', '1100', '480', 22, 5, ['#9c2f4c', '#f0e2c8']],
    ],
    expenses: [['8000', 'Fabric', 'Cotton and linen stock (demo)']],
  },
};

const pool = createDatabasePool(config.database, { logger: createLogger(config) });
const app = createApp({ config, logger: createLogger(config), db: pool });
const api = (path) => `/api/v1${path}`;

async function client() {
  const agent = request.agent(app);
  let csrf = (await agent.get(api('/auth/csrf'))).body.csrfToken;
  const send = async (method, path, body) => {
    const res = await agent[method](api(path))
      .set({ Origin: config.appOrigin, 'X-CSRF-Token': csrf })
      .send(body ?? {});
    if (res.body?.csrfToken) csrf = res.body.csrfToken;
    if (res.status >= 400)
      throw new Error(`${method.toUpperCase()} ${path} → ${res.status} ${res.body?.error?.code}`);
    return res.body;
  };
  return {
    get: async (path) => (await agent.get(api(path))).body,
    post: (path, body) => send('post', path, body),
    patch: (path, body) => send('patch', path, body),
    put: (path, body) => send('put', path, body),
    upload: async (path, bytes) => {
      const res = await agent
        .post(api(path))
        .set({ Origin: config.appOrigin, 'X-CSRF-Token': csrf, 'Content-Type': 'image/png' })
        .send(bytes);
      if (res.status >= 400) throw new Error(`upload → ${res.status} ${res.body?.error?.code}`);
      return res.body;
    },
  };
}

let shopper = 0;
/** One synthetic guest order through the public checkout, priced by the server's own quote. */
async function guestOrder(guest, slug, items, optionId) {
  shopper += 1;
  const { quote } = await guest.post(`/storefronts/${slug}/checkout/quote`, {
    items,
    deliveryOptionId: optionId,
  });
  const placed = await guest.post(`/storefronts/${slug}/orders`, {
    requestKey: `demo-seed-${slug}-${shopper}-${Date.now()}`,
    items,
    deliveryOptionId: optionId,
    contact: {
      name: `Demo Shopper ${shopper} (demo)`,
      phone: `0100000${String(shopper).padStart(4, '0')}`,
      email: null,
    },
    address: { line: `House ${shopper}, Demo Road (demo)`, city: 'Dhaka', area: 'Demo Area' },
    note: null,
    expectedTotal: quote.total,
  });
  return placed.order.orderNumber;
}

async function seedTenant(key) {
  const spec = DEMO[key];
  const owner = await client();
  const [existing] = await pool.execute('SELECT id FROM users WHERE email=?', [spec.owner.email]);
  if (existing.length) {
    console.log(`demo:seed: ${spec.business.name} already exists, skipped.`);
    return null;
  }
  await owner.post('/auth/register', { ...spec.owner, password });
  const { business } = await owner.post('/businesses', spec.business);
  const b = `/businesses/${business.id}`;

  const products = [];
  for (const [name, sku, category, price, cost, stockQty, lowStockAt, colors] of spec.products) {
    const { product } = await owner.post(`${b}/products`, {
      name,
      sku,
      category,
      description: `${name}. Sample product for the NexOps demo.`,
      price,
      cost,
      stockQty,
      lowStockAt,
    });
    const png = paintProduct({
      shape: key === 'elora' ? 'bottle' : 'garment',
      background: spec.background,
      body: colors[0],
      accent: colors[1],
    });
    const { media } = await owner.upload(`${b}/media`, png);
    const shown = await owner.patch(`${b}/storefront/products/${product.id}`, {
      visible: true,
      images: [{ mediaId: media.id, alt: `${name} (illustration)` }],
    });
    products.push({ id: product.id, slug: shown.product.slug, name });
  }

  const saved = await owner.put(`${b}/storefront`, {
    ...spec.store,
    aiChatEnabled: false,
    codEnabled: true,
  });
  await owner.patch(`${b}/storefront/status`, { status: 'published' });
  const [inside] = saved.storefront.deliveryOptions;
  for (const [amount, category, note] of spec.expenses) {
    await owner.post(`${b}/expenses`, {
      amount,
      category,
      note,
      expenseDate: new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10),
    });
  }

  // Orders: a guest window shops; the owner moves them through fulfilment.
  const guest = await client();
  const slug = spec.store.slug;
  const p = products;
  const placedNumbers = [
    await guestOrder(guest, slug, [{ slug: p[0].slug, quantity: 1 }], inside.id),
    await guestOrder(guest, slug, [{ slug: p[1].slug, quantity: 2 }], inside.id),
    await guestOrder(guest, slug, [{ slug: p[p.length - 1].slug, quantity: 1 }], inside.id),
    await guestOrder(guest, slug, [{ slug: p[2].slug, quantity: 1 }], inside.id),
  ];
  const { items: listed } = await owner.get(`${b}/orders?source=storefront&pageSize=20`);
  const byNumber = new Map(listed.map((o) => [o.orderNumber, o.id]));
  const [delivered, shipped, , cancelled] = placedNumbers.map((n) => byNumber.get(n));
  const move = async (id, steps, extra = {}) => {
    for (const status of steps) await owner.patch(`${b}/orders/${id}/status`, { status, ...extra });
  };
  await move(delivered, ['confirmed', 'processing']);
  await owner.patch(`${b}/orders/${delivered}/delivery`, {
    courierName: 'Own rider (demo)',
    trackingCode: `${key.toUpperCase()}-1001`,
  });
  await move(delivered, ['shipped', 'delivered']);
  await owner.patch(`${b}/orders/${delivered}/payment-status`, {
    paymentStatus: 'paid',
    note: 'Cash handed over by rider (demo)',
  });
  await move(shipped, ['confirmed', 'processing']);
  await owner.patch(`${b}/orders/${shipped}/delivery`, {
    courierName: 'Demo Courier',
    trackingCode: `DC-${key === 'elora' ? '20419' : '31877'}`,
  });
  await move(shipped, ['shipped']);
  await owner.patch(`${b}/orders/${cancelled}/status`, {
    status: 'cancelled',
    note: 'Shopper changed their mind (demo)',
  });

  // A manual order that was paid, returned and refunded (Elora) or returned damaged (Noksha).
  const { customer } = await owner.post(`${b}/customers`, {
    name: 'Walk-in Customer (demo)',
    city: 'Dhaka',
    notes: 'Synthetic customer for the demo.',
  });
  const { order: manual } = await owner.post(`${b}/orders`, {
    customerId: customer.id,
    items: [{ productId: p[0].id, quantity: 2 }],
    deliveryFee: '0',
    requestKey: `demo-seed-${key}-manual`,
  });
  await move(manual.id, ['confirmed', 'processing', 'shipped', 'delivered']);
  if (key === 'elora') {
    await owner.patch(`${b}/orders/${manual.id}/payment-status`, { paymentStatus: 'paid' });
    await owner.patch(`${b}/orders/${manual.id}/status`, {
      status: 'returned',
      restock: true,
      note: 'Wrong scent chosen (demo)',
    });
    await owner.patch(`${b}/orders/${manual.id}/payment-status`, {
      paymentStatus: 'refunded',
      note: 'Cash returned at the counter (demo)',
    });
  } else {
    await owner.patch(`${b}/orders/${manual.id}/status`, {
      status: 'returned',
      restock: false,
      note: 'Damaged in transit, not resellable (demo)',
    });
  }
  return {
    name: spec.business.name,
    email: spec.owner.email,
    store: `${config.appOrigin}/store/${slug}`,
  };
}

try {
  const results = [];
  for (const key of Object.keys(DEMO)) results.push(await seedTenant(key));
  for (const r of results.filter(Boolean)) {
    console.log(`demo:seed: ${r.name} ready. Owner ${r.email}, store ${r.store}`);
  }
  console.log('demo:seed: done. Sign in with DEMO_PASSWORD; it is not shown here.');
} catch (error) {
  console.error(`demo:seed: failed. ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
