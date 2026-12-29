import { expect, test } from '@playwright/test';
import { makePng } from '../../backend/tests/fixtures/images.js';
import { createBusinessViaApi, guardConsole, waitForApiBudget } from './helpers.js';

// Commerce E01: an owner sets up a branded store (Elora), publishes it and one product; the
// public API shows only that product. Screens are captured at the contract widths with reduced
// motion so no capture lands mid-animation. Synthetic data on the isolated test database.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];

test.use({ reducedMotion: 'reduce' });
test.beforeEach(waitForApiBudget);

async function apiPost(request, path, data) {
  const { csrfToken } = await (await request.get('/api/v1/auth/csrf')).json();
  const res = await request.post(`/api/v1${path}`, {
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data,
  });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

test('owner sets up, publishes and checks a branded store', async ({ page }) => {
  test.setTimeout(120_000);
  const checkConsole = guardConsole(page);
  const business = await createBusinessViaApi(page.request, 'Elora Fragrance');
  const base = `/businesses/${business.id}`;
  await apiPost(page.request, `${base}/products`, {
    name: 'Amber Noir 50 ml',
    sku: 'ELR-AMB-50',
    category: 'Eau de parfum',
    price: '4200',
    stockQty: 12,
  });
  await apiPost(page.request, `${base}/products`, {
    name: 'Fig Leaf 30 ml',
    sku: 'ELR-FIG-30',
    category: 'Eau de parfum',
    price: '2900',
    stockQty: 4,
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/${business.id}/storefront`);
  await expect(page.getByRole('heading', { level: 1, name: 'Storefront' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Set up your store' })).toBeVisible();

  await page.getByLabel('Store address').fill('elora');
  await page.getByLabel('Tagline').fill('Fragrance, made slowly');
  await page.getByLabel('Headline').fill('Warm amber, quiet woods');
  await page.getByLabel('Accent colour', { exact: true }).fill('#603547');
  const [logoChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('group', { name: /Logo/ }).getByRole('button', { name: 'Upload' }).click(),
  ]);
  await logoChooser.setFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: makePng({ width: 240, height: 80, rgb: [36, 32, 30] }),
  });
  await expect(page.getByAltText('Current logo')).toBeVisible();
  await page.getByLabel('Delivery option', { exact: true }).first().fill('Inside Dhaka');
  await page.getByLabel('Fee', { exact: true }).first().fill('60');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Your store is a draft' })).toBeVisible();

  // An unsupported file is refused with a clear message before upload.
  const [badChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .getByRole('group', { name: /Home page image/ })
      .getByRole('button', { name: 'Upload' })
      .click(),
  ]);
  await badChooser.setFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await expect(page.getByText('Choose a JPEG, PNG or WebP image.')).toBeVisible();

  await page.getByRole('button', { name: 'Publish store' }).click();
  await expect(page.getByRole('heading', { name: 'Your store is published' })).toBeVisible();

  await page.getByRole('tab', { name: /Products/ }).click();
  await page.getByRole('switch', { name: 'Show Amber Noir 50 ml in the store' }).click();
  await expect(
    page.getByRole('switch', { name: 'Show Amber Noir 50 ml in the store' }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('cell', { name: 'amber-noir-50-ml' })).toBeVisible();

  // The public API shows the published store and only the published product.
  const store = await page.request.get('/api/v1/storefronts/elora');
  expect(store.status()).toBe(200);
  expect((await store.json()).store).toMatchObject({
    name: 'Elora Fragrance',
    accentColor: '#603547',
  });
  const catalog = await (await page.request.get('/api/v1/storefronts/elora/products')).json();
  expect(catalog.items.map((p) => p.slug)).toEqual(['amber-noir-50-ml']);
  expect(
    (await page.request.get('/api/v1/storefronts/elora/products/fig-leaf-30-ml')).status(),
  ).toBe(404);

  // Let the confirmation toasts clear so they do not cover the captures.
  await expect(page.getByRole('status').getByText('Store published')).toHaveCount(0, {
    timeout: 10_000,
  });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    for (const tab of ['settings', 'products']) {
      await page
        .getByRole('tab', { name: tab === 'settings' ? 'Store settings' : /Products/ })
        .click();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: `screenshots/commerce-e01/storefront-${tab}-${width}.png`,
        fullPage: true,
      });
    }
  }
  checkConsole();
});
