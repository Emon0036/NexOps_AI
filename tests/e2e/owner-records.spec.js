import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { readSheet } from '../../backend/tests/fixtures/xlsx.js';
import {
  audit,
  createBusinessViaApi,
  GUEST,
  guardConsole,
  registerViaApi,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Owner records: a shopper registers, orders and cancels; the owner sees the account and the
// cancellation, records a damaged return, and downloads the lists. Synthetic data only.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;

test.use({ storageState: GUEST, reducedMotion: 'reduce' });
test.beforeEach(waitForApiBudget);

async function api(request, method, path, data, expected = 200) {
  const { csrfToken } = await (await request.get('/api/v1/auth/csrf')).json();
  const res = await request.fetch(`/api/v1${path}`, {
    method,
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data,
  });
  expect(res.status(), await res.text()).toBe(expected);
  return res.json();
}

async function downloaded(page, name) {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), rows: readSheet(await readFile(await file.path())) };
}

test('registered accounts, cancellations, sold and defective products', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const checkConsole = guardConsole(page);
  const owner = page.request;
  await registerViaApi(owner, { name: 'Records Owner', email: uniqueEmail('records') });
  const { id } = await createBusinessViaApi(owner, 'Records (demo)');
  const base = `/businesses/${id}`;
  const slug = `records-${id}`;
  await api(owner, 'PUT', `${base}/storefront`, {
    slug,
    accentColor: '#b4471f',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
  });
  const { product } = await api(
    owner,
    'POST',
    `${base}/products`,
    { name: 'Demo Shirt', sku: 'DEMO-1', price: '1000', stockQty: 20 },
    201,
  );
  await api(owner, 'PATCH', `${base}/storefront/products/${product.id}`, { visible: true });
  const { storefront } = await api(owner, 'PATCH', `${base}/storefront/status`, {
    status: 'published',
  });

  const context = await browser.newContext({
    baseURL: APP_ORIGIN,
    storageState: GUEST,
  });
  const shopper = context.request;
  const store = `/storefronts/${slug}`;
  const email = uniqueEmail('records-shopper');
  await api(
    shopper,
    'POST',
    `${store}/account/register`,
    { name: 'Demo Shopper', email, password: 'shopper secret 42' },
    201,
  );
  const buy = async () => {
    const { order } = await api(
      shopper,
      'POST',
      `${store}/orders`,
      {
        requestKey: `records-${Date.now()}-${Math.random().toString(36).slice(2)}-abc`,
        items: [{ slug: 'demo-shirt', quantity: 2 }],
        deliveryOptionId: storefront.deliveryOptions[0].id,
        contact: { name: 'Demo Shopper', phone: '01711000111', email: null },
        address: { line: 'House 1', city: 'Dhaka', area: 'Mirpur' },
        note: null,
        expectedTotal: '2080.00',
      },
      201,
    );
    const { items } = await api(owner, 'GET', `${base}/orders?search=${order.orderNumber}`);
    return { id: items[0].id, number: order.orderNumber };
  };
  const cancelled = await buy();
  const asked = await api(
    shopper,
    'POST',
    `${store}/account/orders/${cancelled.number}/requests`,
    { kind: 'cancel', reason: 'changed_mind', note: null },
    201,
  );
  await api(
    owner,
    'POST',
    `${base}/orders/${cancelled.id}/requests/${asked.order.requests[0].id}/decision`,
    { decision: 'approved' },
  );
  const sold = await buy();
  for (const status of ['confirmed', 'processing', 'shipped', 'delivered'])
    await api(owner, 'PATCH', `${base}/orders/${sold.id}/status`, { status });
  const { order } = await api(owner, 'GET', `${base}/orders/${sold.id}`);
  await api(owner, 'POST', `${base}/orders/${sold.id}/returns`, {
    items: [{ itemId: order.items[0].id, returnedQuantity: 1 }],
    restock: false,
    returnReason: 'damaged',
    note: 'Torn sleeve',
  });
  await context.close();

  const views = [];
  const look = async (name) => {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(() => {
        const root = globalThis.document.documentElement;
        return root.scrollWidth - root.clientWidth;
      });
      expect(overflow, `${name} at ${width}px`).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: `screenshots/owner-records/${name}-${width}.png`,
        fullPage: true,
      });
      await audit(page, `${name} at ${width}px`);
    }
    views.push(name);
  };

  await page.goto(`/app/${id}/customers`);
  await expect(page.getByRole('cell', { name: 'Demo Shopper', exact: true })).toBeVisible();
  await look('customers');
  await page.getByRole('tab', { name: 'Registered accounts' }).click();
  await expect(page.getByRole('cell', { name: email })).toBeVisible();
  await expect(page.getByRole('cell', { name: '2 (1 cancelled)' })).toBeVisible();
  await look('accounts');
  const accounts = await downloaded(page, 'Download Excel');
  expect(accounts.name).toMatch(/^records-demo-accounts-\d{4}-\d\d-\d\d\.xlsx$/);
  expect(accounts.rows).toMatchObject([{ Name: 'Demo Shopper', Email: email, Orders: '2' }]);

  await page.getByRole('tab', { name: 'Cancelled orders' }).click();
  await expect(page.getByText('1 of 2 orders')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Changed their mind' })).toBeVisible();
  await look('cancelled');
  const cancellations = await downloaded(page, 'Download Excel');
  expect(cancellations.rows).toMatchObject([{ Order: cancelled.number, 'Asked by': 'Customer' }]);
  await page.getByRole('link', { name: 'Cancelled orders of Demo Shopper' }).click();
  await expect(page.getByText(cancelled.number)).toBeVisible();
  await expect(page.getByText(sold.number)).toHaveCount(0);

  await page.goto(`/app/${id}/products`);
  await expect(page.getByRole('cell', { name: 'DEMO-1' })).toBeVisible();
  await look('products');
  expect((await downloaded(page, 'Download Excel')).rows).toMatchObject([{ SKU: 'DEMO-1' }]);
  await page.getByRole('tab', { name: 'Sold', exact: true }).click();
  await expect(page.getByText('1 unit sold for ৳1,000.')).toBeVisible();
  await look('sold');
  const sales = await downloaded(page, 'Download every sale');
  expect(sales.rows).toMatchObject([{ Order: sold.number, Returned: '1' }]);
  await page.getByRole('tab', { name: 'Defective' }).click();
  await expect(page.getByRole('cell', { name: 'Torn sleeve' })).toBeVisible();
  await look('defective');
  const defects = await downloaded(page, 'Download Excel');
  expect(defects.rows).toMatchObject([{ Product: 'Demo Shirt', Units: '1', Note: 'Torn sleeve' }]);

  await page.goto(`/app/${id}/settings`);
  await page.getByRole('tab', { name: /Activity/ }).click();
  await expect(page.getByText('Data downloaded').first()).toBeVisible();
  expect(views).toHaveLength(6);
  checkConsole();
});
