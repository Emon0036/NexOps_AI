import { expect, test } from '@playwright/test';
import { makePng } from '../../backend/tests/fixtures/images.js';
import {
  audit,
  GUEST,
  createBusinessViaApi,
  fillShipping,
  guardConsole,
  waitForApiBudget,
} from './helpers.js';

// Commerce E03: a guest buys 2 × ৳1,250 with ৳80 delivery (৳2,580, cash on delivery), sees the
// confirmation and tracking; the owner finds the order labelled Storefront, opens its details
// and confirms it; tracking follows. Another visitor cannot open the order. Synthetic data.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];

test.use({ reducedMotion: 'reduce' });
test.beforeEach(waitForApiBudget);

async function api(request, method, path, data, expected) {
  const { csrfToken } = await (await request.get('/api/v1/auth/csrf')).json();
  const res = await request.fetch(`/api/v1${path}`, {
    method,
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data,
  });
  expect(res.status(), await res.text()).toBe(expected);
  return res.json();
}

async function upload(request, businessId, png) {
  const { csrfToken } = await (await request.get('/api/v1/auth/csrf')).json();
  const res = await request.post(`/api/v1/businesses/${businessId}/media`, {
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken, 'Content-Type': 'image/png' },
    data: png,
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).media.id;
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

async function captureAll(page, name) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: `screenshots/commerce-e03/${name}-${width}.png`,
      fullPage: true,
    });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('guest checks out with cash on delivery and the owner confirms the order', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const business = await createBusinessViaApi(page.request, 'Tanti Loom');
  const base = `/businesses/${business.id}`;
  await api(
    page.request,
    'PUT',
    `${base}/storefront`,
    {
      slug: 'tanti-loom',
      look: 'editorial',
      accentColor: '#2f5d50',
      tagline: 'Handloom cotton from Tangail',
      contactPhone: '+880 1700 000000',
      returnsPolicy: 'Unworn items within 7 days.',
      deliveryOptions: [
        { label: 'Inside Dhaka', fee: '80', eta: '1 to 2 days' },
        { label: 'Outside Dhaka', fee: '150', eta: '3 to 5 days' },
      ],
      aiChatEnabled: false,
    },
    200,
  );
  await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  const { product } = await api(
    page.request,
    'POST',
    `${base}/products`,
    {
      name: 'Tangail Cotton Kurti',
      sku: 'TL-KURTI',
      category: 'Kurti',
      price: '1250',
      stockQty: 5,
    },
    201,
  );
  const mediaId = await upload(
    page.request,
    business.id,
    makePng({ width: 800, height: 1000, rgb: [196, 214, 204], mark: { rgb: [47, 93, 80] } }),
  );
  await api(
    page.request,
    'PATCH',
    `${base}/storefront/products/${product.id}`,
    { visible: true, images: [{ mediaId, alt: 'Tangail Cotton Kurti' }] },
    200,
  );

  // The guest: a separate, signed-out browser.
  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const shop = await context.newPage();
  const checkConsole = guardConsole(shop);
  await shop.goto('/store/tanti-loom/products/tangail-cotton-kurti');
  await shop.getByRole('button', { name: 'Increase quantity' }).click();
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await shop
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'Check out' })
    .click();

  await expect(shop.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳2,580');
  // A missing field is reported on its own step and nothing is ordered.
  await fillShipping(shop, {
    name: 'Nusrat Jahan',
    phone: '01711-000111',
    line: 'House 12, Road 5, Dhanmondi',
    city: '',
  });
  await shop.getByRole('button', { name: 'Continue to delivery' }).click();
  await expect(shop.getByText('Enter your city.')).toBeVisible();
  await shop.getByLabel('City').fill('Dhaka');
  await captureAll(shop, 'checkout');
  await shop.getByRole('button', { name: 'Continue to delivery' }).click();

  // Switching delivery re-quotes on the server; switch back to the fixture total.
  await shop.getByRole('radio', { name: /Outside Dhaka/ }).check();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳2,650');
  await shop.getByRole('radio', { name: /Inside Dhaka/ }).check();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳2,580');

  await shop.getByRole('button', { name: 'Continue to payment' }).click();
  await shop.getByRole('button', { name: 'Review order' }).click();
  await shop.getByRole('button', { name: 'Place order · ৳2,580' }).click();
  await expect(shop.getByRole('heading', { name: 'Thank you, Nusrat Jahan' })).toBeVisible();
  await expect(
    shop.getByText('Pay ৳2,580 in cash when your order arrives.', { exact: false }),
  ).toBeVisible();
  const orderNumber = (await shop.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();
  const trackingUrl = shop.url();
  expect(trackingUrl).toMatch(/\/store\/tanti-loom\/orders\/track#[A-Za-z0-9_-]{43}$/);
  await expect(shop.getByRole('button', { name: 'Cart, 0 items' })).toBeVisible();
  await captureAll(shop, 'confirmation');

  // Back never offers the same order again: the order page replaced the review step, the cart is
  // empty, and an earlier step is only an empty-cart message.
  await shop.goBack();
  await expect(shop.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
  await expect(shop.getByRole('button', { name: /^Place order/ })).toHaveCount(0);

  // The owner sees the order, labelled Storefront, and confirms it.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/${business.id}/orders`);
  await page.getByRole('tab', { name: 'Storefront' }).click();
  const row = page.getByRole('row', { name: new RegExp(orderNumber) });
  await expect(row.getByText('Storefront')).toBeVisible();
  await expect(row.getByText('৳2,580')).toBeVisible();
  await row.getByRole('button', { name: `View order ${orderNumber}` }).click();
  const dialog = page.getByRole('dialog', { name: `Order ${orderNumber}` });
  await expect(dialog.getByText('House 12, Road 5, Dhanmondi')).toBeVisible();
  await expect(dialog.getByText('01711000111')).toBeVisible();
  await page.screenshot({ path: 'screenshots/commerce-e03/admin-order-detail-1440.png' });
  await dialog.getByRole('button', { name: 'Confirm order' }).click();
  await expect(dialog.getByText('Confirmed', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: 'screenshots/commerce-e03/admin-order-detail-390.png' });
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.screenshot({ path: 'screenshots/commerce-e03/admin-orders-390.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'screenshots/commerce-e03/admin-orders-1440.png' });

  await expect(page.getByRole('button', { name: 'Dismiss notification' })).toHaveCount(0);
  // E05: reconcile a real COD checkout with the same date and status filters in Orders.
  await page.getByRole('link', { name: 'Ask AI' }).click();
  await expect(page.getByText('Today at a glance')).toBeVisible();
  await page.getByRole('button', { name: 'আজ কত টাকার অর্ডার এসেছে?' }).click();
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
  const report = page
    .locator('[aria-live="polite"]')
    .filter({ hasText: 'AI commentary is off' })
    .last();
  await expect(report.getByText('৳2,580', { exact: true })).toBeVisible();
  await expect(report.getByText('৳0', { exact: true })).toBeVisible();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await report.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: 'screenshots/commerce-e05/copilot-' + width + '.png',
      fullPage: true,
    });
  }
  await report.getByRole('link', { name: 'View orders' }).click();
  await expect(page.getByText(/1 order · ৳2,580/)).toBeVisible();
  await expect(row).toBeVisible();
  await expect(page).toHaveURL(/scope=eligible/);
  for (const [prompt, link, heading] of [
    ['Show stock movements', 'View movements', 'Stock movements'],
    ['What is my profit?', 'View expenses', 'Finance'],
    ['How many repeat customers?', 'Previous orders', 'Orders'],
  ]) {
    await page.getByRole('link', { name: 'Ask AI' }).click();
    await page.getByRole('button', { name: prompt, exact: true }).click();
    await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
    await report.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page).toHaveURL(/from=.*to=/);
    if (link === 'View movements')
      await expect(page.getByText('-2', { exact: true })).toBeVisible();
  }
  // The stock went down once, by two.
  const inventory = await (await page.request.get(`/api/v1${base}/inventory`)).json();
  expect(inventory.items.find((i) => i.product.id === product.id).stockQty).toBe(3);

  // The guest's tracking follows the status.
  await shop.goto(trackingUrl);
  await shop.reload();
  await expect(shop.getByRole('heading', { name: 'Your order' })).toBeVisible();
  await expect(
    shop.getByRole('list', { name: 'Order progress' }).getByRole('listitem').nth(1),
  ).toHaveAttribute('aria-current', 'step');
  await captureAll(shop, 'tracking');
  checkConsole();

  // Another visitor without the link sees no order; the device list is empty for them.
  const other = await browser.newContext({ storageState: GUEST, reducedMotion: 'reduce' });
  const stranger = await other.newPage();
  await stranger.goto('/store/tanti-loom/orders/track');
  await expect(stranger.getByRole('heading', { name: 'Track an order' })).toBeVisible();
  await expect(stranger.getByText(orderNumber)).toHaveCount(0);
  await stranger.goto(`/store/tanti-loom/orders/track#${'x'.repeat(43)}`);
  await expect(stranger.getByRole('alert')).toContainText("couldn't find an order");
  await other.close();
  await context.close();
});
