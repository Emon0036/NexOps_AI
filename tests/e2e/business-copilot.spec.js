import { expect, test } from '@playwright/test';
import { SECOND_OWNER_STATE } from '../../playwright.config.js';
import { audit, createBusinessViaApi, guardConsole, waitForApiBudget } from './helpers.js';

// Commerce 2.2 E05: the owner records a return with a reason, sees what needs attention, and asks
// for discounts, returns, sources, payments and variants. Each answer opens the orders it counted.
// Real API and database; no AI provider, so the figures must stand on their own.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e05';

test.use({ storageState: SECOND_OWNER_STATE, reducedMotion: 'reduce', actionTimeout: 10_000 });
test.beforeEach(waitForApiBudget);

async function api(request, method, path, data) {
  const { csrfToken } = await (await request.get('/api/v1/auth/csrf')).json();
  const res = await request.fetch(`/api/v1${path}`, {
    method,
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data,
  });
  expect(res.status(), await res.text()).toBeLessThan(300);
  return res.json();
}

async function capture(page, name) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const overflow = await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, `${name} at ${width}px`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('an owner reads returns, discounts, sources and payments and opens the matching orders', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const shop = await createBusinessViaApi(page.request, 'Report Shop');
  const own = (path) => `/businesses/${shop.id}${path}`;
  const { family } = await api(page.request, 'POST', own('/storefront/families'), {
    name: 'Cotton Panjabi',
    optionNames: ['Size'],
  });
  const products = [];
  for (const [size, stockQty] of [
    ['M', 6],
    ['L', 9],
  ]) {
    const { product } = await api(page.request, 'POST', own('/products'), {
      name: `Cotton Panjabi ${size}`,
      sku: `PANJ-${size}-${shop.id}`,
      category: 'Panjabi',
      price: '1000',
      cost: '600',
      stockQty,
    });
    await api(page.request, 'PATCH', own(`/storefront/products/${product.id}`), {
      variant: { familyId: family.id, options: { Size: size } },
    });
    products.push(product);
  }
  const { customer } = await api(page.request, 'POST', own('/customers'), { name: 'Test Buyer' });
  const place = async (quantity, extra, steps = []) => {
    const { order } = await api(page.request, 'POST', own('/orders'), {
      customerId: customer.id,
      items: [{ productId: products[0].id, quantity }],
      ...extra,
    });
    for (const status of steps)
      await api(page.request, 'PATCH', own(`/orders/${order.id}/status`), { status });
    return order;
  };
  const delivered = ['confirmed', 'processing', 'shipped', 'delivered'];
  const first = await place(2, { discount: '150', deliveryFee: '80' }, delivered);
  await place(1, {});

  // Record one unit back, with a reason.
  const checkConsole = guardConsole(page);
  await page.goto(`/app/${shop.id}/orders`);
  await page
    .getByRole('row', { name: new RegExp(first.orderNumber) })
    .getByRole('button')
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record returned items' }).click();
  await dialog.getByLabel('Returned units of Cotton Panjabi M').fill('1');
  await dialog.getByLabel('Why did it come back?').selectOption({ label: 'Size or fit' });
  await capture(page, 'record-return');
  await dialog.getByRole('button', { name: 'Save return' }).click();
  await expect(dialog.getByText('Reason: Size or fit')).toBeVisible();

  // Alerts are exact and open exactly what they counted.
  await page.goto(`/app/${shop.id}/ai?tab=ask`);
  const attention = page.getByRole('region', { name: 'Needs attention' });
  await expect(attention.getByText('1 order is waiting to be confirmed')).toBeVisible();
  await capture(page, 'daily');
  await attention
    .getByRole('link', { name: /1 delivered order with cash still to collect/ })
    .click();
  await expect(page.getByText('1 order · ৳1,930')).toBeVisible();

  const ask = async (question, title) => {
    await page.goto(`/app/${shop.id}/ai?tab=ask`);
    await page.getByText('More reports').click();
    await page.getByRole('button', { name: question, exact: true }).click();
    await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
    const report = page.locator('[aria-live="polite"]').filter({ hasText: title }).last();
    await expect(report.getByText('AI commentary is off')).toBeVisible();
    return report;
  };
  const row = (report, name) => report.getByRole('row', { name });

  let report = await ask('Return reasons', 'Returned items');
  await expect(row(report, /Size or fit 1 1/)).toBeVisible();
  await capture(page, 'returns');
  await report.getByRole('link', { name: 'Size or fit' }).click();
  await expect(
    page.getByText(/Returned or partly returned orders, reason: size or fit/),
  ).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(first.orderNumber) })).toBeVisible();

  report = await ask('Which discounts were used?', 'Discount use');
  await expect(report.getByText('Of that, given by staff')).toBeVisible();
  await report.getByRole('link', { name: 'View orders' }).click();
  await expect(page.getByText('1 order · ৳1,930')).toBeVisible();

  report = await ask('Sales by Page', 'Sales by source');
  await expect(row(report, /Entered by staff 2 ৳2,930 ৳0/)).toBeVisible();
  await expect(row(report, /Panjabi 3 ৳3,000/)).toBeVisible();
  await capture(page, 'sources');

  report = await ask('Unpaid COD and refunds', 'Paid, to collect and refunded');
  await expect(report.getByText('৳2,930', { exact: true })).toBeVisible();
  await report.getByRole('link', { name: 'COD to collect' }).click();
  await expect(page.getByText('2 orders · ৳2,930')).toBeVisible();

  report = await ask('Variant sell-through', 'Variant sell-through');
  await expect(row(report, /Cotton Panjabi M \(M\) 2 4 33%/)).toBeVisible();
  await expect(row(report, /Cotton Panjabi L \(L\) 0 9 0%/)).toBeVisible();
  await capture(page, 'variants');
  checkConsole();
});
