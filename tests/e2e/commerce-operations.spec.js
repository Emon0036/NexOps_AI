import { expect, test } from '@playwright/test';
import { makePng } from '../../backend/tests/fixtures/images.js';
import {
  audit,
  GUEST,
  continueToReview,
  createBusinessViaApi,
  fillShipping,
  guardConsole,
  registerViaApi,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Commerce E07 gate (DEMO.md path): guest COD checkout → admin order, stock, manual delivery,
// payment record → guest tracking → analytics → customer history → return and refund record
// → activity log, with a second, isolated business. Synthetic data clearly marked "(demo)".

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
  return res.status() === 204 ? null : res.json();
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

async function captureAll(page, name) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const overflow = await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, `${name} at ${width}px`).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `screenshots/commerce-e07/${name}-${width}.png`,
      fullPage: true,
    });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('demo path: checkout, fulfilment, payment, tracking, analytics, return and refund', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const checkAdminConsole = guardConsole(page);
  const elora = await createBusinessViaApi(page.request, 'Elora E2E (demo)');
  const base = `/businesses/${elora.id}`;
  const slug = `elora-e2e-${Date.now().toString(36)}`;
  await api(
    page.request,
    'PUT',
    `${base}/storefront`,
    {
      slug,
      look: 'editorial',
      accentColor: '#6b2d4f',
      tagline: 'Demo store with sample data',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
      aiChatEnabled: false,
      codEnabled: true,
      codNote: 'Demo: keep the exact amount ready.',
    },
    200,
  );
  await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  const { product } = await api(
    page.request,
    'POST',
    `${base}/products`,
    { name: 'Rose Mist (demo)', sku: 'E2E-ROSE', price: '1850', cost: '900', stockQty: 10 },
    201,
  );
  const mediaId = await upload(
    page.request,
    elora.id,
    makePng({ width: 600, height: 750, rgb: [233, 214, 224], mark: { rgb: [107, 45, 79] } }),
  );
  const { product: published } = await api(
    page.request,
    'PATCH',
    `${base}/storefront/products/${product.id}`,
    { visible: true, images: [{ mediaId, alt: 'Rose Mist bottle' }] },
    200,
  );

  // A second business owned by someone else must never see Elora's data.
  const otherContext = await browser.newContext({ storageState: GUEST });
  const otherRequest = otherContext.request;
  await registerViaApi(otherRequest, { name: 'Noksha Owner', email: uniqueEmail('e07.noksha') });
  const noksha = await createBusinessViaApi(otherRequest, 'Noksha E2E (demo)');

  // Guest checkout with cash on delivery.
  const guestContext = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  });
  const shop = await guestContext.newPage();
  const checkShopConsole = guardConsole(shop);
  await shop.goto(`/store/${slug}/products/${published.slug}`);
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await shop
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'Check out' })
    .click();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳1,930');
  await fillShipping(shop, {
    name: 'E2E Shopper (demo)',
    phone: '01000000001',
    line: 'House 1, Demo Road',
  });
  await continueToReview(shop);
  await shop.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(shop.getByText('Demo: keep the exact amount ready.')).toBeVisible();
  await shop.getByRole('button', { name: 'Review order' }).click();
  await shop.getByRole('button', { name: /^Place order/ }).click();
  await expect(shop.getByRole('heading', { name: /Thank you/ })).toBeVisible();
  const orderNumber = (await shop.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();
  const trackingUrl = shop.url();

  // Admin: the order arrives as storefront, awaiting payment; stock went down by one.
  await page.goto(`/app/${elora.id}/orders`);
  await page.getByRole('combobox', { name: 'Payment' }).selectOption('pending');
  await expect(page).toHaveURL(/paymentStatus=pending/);
  const row = page.getByRole('row', { name: new RegExp(orderNumber) });
  await expect(row.getByText('Storefront')).toBeVisible();
  await expect(row.getByText('Awaiting payment')).toBeVisible();
  const stockAfterOrder = await (await page.request.get(`/api/v1${base}/inventory`)).json();
  expect(stockAfterOrder.items.find((i) => i.product.id === product.id).stockQty).toBe(9);

  await row.getByRole('button', { name: `View order ${orderNumber}` }).click();
  const dialog = page.getByRole('dialog', { name: `Order ${orderNumber}` });
  await dialog.getByRole('button', { name: 'Confirm order' }).click();
  await dialog.getByLabel(/Courier or rider/).fill('Own rider (demo)');
  await dialog.getByLabel(/Tracking code/).fill('ELR-E2E-1');
  await dialog.getByRole('button', { name: 'Save delivery details' }).click();
  await expect(dialog.getByText('Delivery details: Own rider (demo) · ELR-E2E-1')).toBeVisible();
  for (const action of ['Mark packed', 'Mark shipped', 'Mark delivered']) {
    await dialog.getByRole('button', { name: action }).click();
    await expect(dialog.getByRole('button', { name: action })).toHaveCount(0);
  }
  await dialog.getByRole('button', { name: 'Record payment received' }).click();
  await dialog.getByLabel(/Reference/).fill('Cash from rider (demo)');
  await dialog.getByRole('button', { name: 'Record payment received' }).click();
  const history = dialog.getByRole('list', { name: 'Order history' });
  await expect(history.getByText('Payment recorded as received')).toBeVisible();
  await expect(history.getByText('“Cash from rider (demo)”')).toBeVisible();
  await captureAll(page, 'admin-order-paid');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  // Guest tracking shows the manual delivery details, dates and the paid total.
  await shop.goto(trackingUrl);
  await shop.reload();
  await expect(shop.getByText('Own rider (demo)')).toBeVisible();
  await expect(shop.getByText('ELR-E2E-1')).toBeVisible();
  await expect(shop.getByText('Total, paid')).toBeVisible();
  await expect(
    shop.getByRole('list', { name: 'Order progress' }).getByRole('listitem').nth(4),
  ).toHaveAttribute('aria-current', 'step');
  await captureAll(shop, 'tracking-delivered');

  // Analytics: COD counts as revenue only now that it is recorded as paid.
  await page.goto(`/app/${elora.id}/analytics?range=7`);
  const paidTile = page.getByText('Paid revenue', { exact: true }).first().locator('xpath=../..');
  await expect(paidTile.getByText('৳1,930')).toBeVisible();
  await expect(page.getByText('Estimated profit', { exact: true }).first()).toBeVisible();
  await captureAll(page, 'analytics');

  // Customer history from the storefront order.
  await page.goto(`/app/${elora.id}/customers`);
  await page.getByRole('button', { name: 'View E2E Shopper (demo)' }).click();
  const customer = page.getByRole('dialog', { name: 'E2E Shopper (demo)' });
  await expect(customer.getByText(orderNumber)).toBeVisible();
  await captureAll(page, 'customer-history');
  await customer.getByRole('link', { name: 'View all 1 order' }).click();
  await expect(page).toHaveURL(/customerId=/);
  await expect(page.getByRole('row', { name: new RegExp(orderNumber) })).toBeVisible();

  // Return without restocking (damaged), then record the refund.
  await page
    .getByRole('row', { name: new RegExp(orderNumber) })
    .getByRole('button', { name: `View order ${orderNumber}` })
    .click();
  await dialog.getByRole('button', { name: 'Mark returned' }).click();
  await dialog.getByRole('checkbox', { name: 'Put the items back into stock' }).uncheck();
  await dialog.getByLabel('Note').fill('Damaged in transit (demo)');
  await dialog.getByRole('button', { name: 'Mark returned' }).click();
  await expect(history.getByText('Marked returned, items not restocked')).toBeVisible();
  await dialog.getByRole('button', { name: 'Record refund' }).click();
  await dialog.getByRole('button', { name: 'Record refund' }).click();
  await expect(history.getByText('Refund recorded')).toBeVisible();
  const stockAfterReturn = await (await page.request.get(`/api/v1${base}/inventory`)).json();
  expect(stockAfterReturn.items.find((i) => i.product.id === product.id).stockQty).toBe(9);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  await page.goto(`/app/${elora.id}/analytics?range=7`);
  await expect(paidTile.getByText('৳0')).toBeVisible();
  await expect(page.getByText('refunded on 1 order')).toBeVisible();

  // The owner's activity log records the payment and the refund, read-only.
  await page.goto(`/app/${elora.id}/settings`);
  await page.getByRole('tab', { name: 'Activity' }).click();
  await page.getByRole('combobox', { name: 'Show activity for' }).selectOption('order');
  await expect(page.getByText('Payment recorded').first()).toBeVisible();
  await captureAll(page, 'activity');

  // Store payment settings: COD on, online payment visibly unavailable.
  await page.goto(`/app/${elora.id}/storefront`);
  await expect(page.getByRole('switch', { name: 'Accept cash on delivery' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Online payment' })).toBeDisabled();

  // Isolation: the other owner cannot read Elora's orders, and has none of their own.
  const denied = await otherRequest.get(`/api/v1${base}/orders`);
  expect([403, 404]).toContain(denied.status());
  const own = await (await otherRequest.get(`/api/v1/businesses/${noksha.id}/orders`)).json();
  expect(own.items).toEqual([]);
  const audit = await otherRequest.get(`/api/v1${base}/audit`);
  expect([403, 404]).toContain(audit.status());

  checkShopConsole();
  checkAdminConsole();
  await otherContext.close();
  await guestContext.close();
});
