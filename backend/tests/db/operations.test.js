import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

let pool;
let app;
const users = {};
const biz = {};
const api = (path) => `/api/v1${path}`;

async function register(name) {
  const { app: fresh } = buildDbApp(pool);
  const client = await browser(fresh);
  const res = await client.post(api('/auth/register'), {
    name,
    email: uniqueEmail(name),
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(201);
  users[name] = { email: res.body.user.email };
}
async function signIn(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}
async function createBusiness(client, name) {
  const res = await client.post(api('/businesses'), { name });
  expect(res.status).toBe(201);
  return res.body.business.id;
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool));
  await register('phase05Owner');
  await register('phase05Agent');
  await register('phase05Viewer');
  await register('phase05Outside');
  const owner = await signIn('phase05Owner');
  biz.a = await createBusiness(owner, 'Phase 05 Store');
  const outside = await signIn('phase05Outside');
  biz.b = await createBusiness(outside, 'Other Store');
}, 60_000);

beforeEach(() => {
  ({ app } = buildDbApp(pool));
});

afterAll(async () => {
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Phase 05 operations', () => {
  it('creates tenant-scoped products and rejects cross-tenant reads', async () => {
    const owner = await signIn('phase05Owner');
    const created = await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Blue Shirt',
      sku: 'BLUE-S',
      category: 'Shirts',
      price: '1250.50',
      stockQty: 10,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const productId = created.body.product.id;
    expect(created.body.product.price).toBe('1250.50');

    const inventory = await owner.get(api(`/businesses/${biz.a}/inventory`));
    expect(inventory.status).toBe(200);
    expect(inventory.body.items[0].stockQty).toBe(10);

    const wrongBusiness = await owner.get(api(`/businesses/${biz.b}/products/${productId}`));
    expect(wrongBusiness.status).toBe(404);

    const duplicate = await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Duplicate',
      sku: 'BLUE-S',
      price: '100.00',
    });
    expect(duplicate.status).toBe(409);
  });

  it('adjusts stock safely and refuses negative stock', async () => {
    const owner = await signIn('phase05Owner');
    const product = await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Stock Item',
      sku: 'STOCK-1',
      price: '300.00',
      stockQty: 3,
    });
    expect(product.status).toBe(201);

    const applied = await owner.post(api(`/businesses/${biz.a}/inventory/adjustments`), {
      productId: product.body.product.id,
      deltaQty: 2,
      reason: 'Received shipment',
    });
    expect(applied.status).toBe(201);
    expect(applied.body.product.stockQty).toBe(5);

    const rejected = await owner.post(api(`/businesses/${biz.a}/inventory/adjustments`), {
      productId: product.body.product.id,
      deltaQty: -6,
      reason: 'Correction',
    });
    expect(rejected.status).toBe(409);
  });

  it('creates exact-total orders, decrements stock, and restores it on cancellation', async () => {
    const owner = await signIn('phase05Owner');
    const product = await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Order Item',
      sku: 'ORDER-1',
      price: '100.25',
      stockQty: 5,
    });
    const customer = await owner.post(api(`/businesses/${biz.a}/customers`), {
      name: 'Test Customer',
      phone: '01700000000',
    });
    expect(product.status).toBe(201);
    expect(customer.status).toBe(201);

    const order = await owner.post(api(`/businesses/${biz.a}/orders`), {
      customerId: customer.body.customer.id,
      items: [{ productId: product.body.product.id, quantity: 2 }],
      discount: '10.50',
      deliveryFee: '50.00',
      requestKey: 'phase05-order-1',
    });
    expect(order.status).toBe(201);
    expect(order.body.order.subtotal).toBe('200.50');
    expect(order.body.order.total).toBe('240.00');

    const retried = await owner.post(api(`/businesses/${biz.a}/orders`), {
      customerId: customer.body.customer.id,
      items: [{ productId: product.body.product.id, quantity: 2 }],
      discount: '10.50',
      deliveryFee: '50.00',
      requestKey: 'phase05-order-1',
    });
    expect(retried.status).toBe(201);
    expect(retried.body.order.id).toBe(order.body.order.id);

    const cancelled = await owner.patch(
      api(`/businesses/${biz.a}/orders/${order.body.order.id}/status`),
      { status: 'cancelled' },
    );
    expect(cancelled.status).toBe(200);
    const inventory = await owner.get(api(`/businesses/${biz.a}/inventory`));
    const restored = inventory.body.items.find((row) => row.product.id === product.body.product.id);
    expect(restored.stockQty).toBe(5);
  });

  it('rolls back an order when stock is insufficient', async () => {
    const owner = await signIn('phase05Owner');
    const product = await owner.post(api(`/businesses/${biz.a}/products`), {
      name: 'Limited Item',
      sku: 'LIMIT-1',
      price: '50.00',
      stockQty: 1,
    });
    const customer = await owner.post(api(`/businesses/${biz.a}/customers`), {
      name: 'Limited Customer',
    });
    const order = await owner.post(api(`/businesses/${biz.a}/orders`), {
      customerId: customer.body.customer.id,
      items: [{ productId: product.body.product.id, quantity: 2 }],
    });
    expect(order.status).toBe(409);
    expect(order.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('supports scoped expenses and analytics', async () => {
    const owner = await signIn('phase05Owner');
    const expense = await owner.post(api(`/businesses/${biz.a}/expenses`), {
      amount: '125.75',
      category: 'Packaging',
      expenseDate: '2026-12-12',
      note: 'Boxes',
    });
    expect(expense.status).toBe(201);
    expect(expense.body.expense.amount).toBe('125.75');

    const analytics = await owner.get(
      api(`/businesses/${biz.a}/analytics?from=2026-12-01&to=2026-12-31`),
    );
    expect(analytics.status).toBe(200);
    expect(analytics.body.expenses).toBe('125.75');

    const deleted = await owner.delete(
      api(`/businesses/${biz.a}/expenses/${expense.body.expense.id}`),
    );
    expect(deleted.status).toBe(204);
  });
});
