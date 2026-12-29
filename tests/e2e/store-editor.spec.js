import { expect, test } from '@playwright/test';
import { audit, createBusinessViaApi, guardConsole, waitForApiBudget } from './helpers.js';

// Commerce 2.2 E01B: the visual store editor against the real API and the isolated test
// database. Edit sections (add, edit, drag to reorder, hide), check validation, save a draft
// that the public store does not show, publish it, open the version history and copy a Page's
// share link (Pages endpoints are fixtures: the browser suite has no Meta credentials).

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e01b';

test.use({ reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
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

async function dismissToasts(page) {
  const buttons = page.getByRole('button', { name: 'Dismiss notification' });
  while ((await buttons.count()) > 0) await buttons.first().click();
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

const outlineOrder = (page) =>
  page
    .getByRole('navigation', { name: 'Store outline' })
    .locator('li[data-testid^="outline-"]')
    .evaluateAll((items) =>
      items.map((li) => li.querySelector('[data-section-row]').innerText.split('\n')[0]),
    );

test('edits, previews, saves and publishes the store theme without touching the live store early', async ({
  page,
}) => {
  test.setTimeout(240_000);
  guardConsole(page, { allow: [/Failed to load resource/] });
  const shop = await createBusinessViaApi(page.request, 'Editor Shop');
  const own = (path) => `/businesses/${shop.id}${path}`;
  for (const [name, sku, price] of [
    ['Black Shirt', 'ED-SH-1', '1000'],
    ['Plain Tee', 'ED-TS-1', '500'],
  ]) {
    await api(page.request, 'POST', own('/products'), {
      name,
      sku,
      category: 'Shirt',
      price,
      stockQty: 8,
    });
  }
  const slug = `editor-${shop.id}`;
  await api(page.request, 'PUT', own('/storefront'), {
    slug,
    displayName: 'Editor Shop',
    heroTitle: 'Clothes for every day',
    accentColor: '#b4471f',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
  });
  const products = await (await page.request.get(`/api/v1${own('/storefront/products')}`)).json();
  for (const item of products.items) {
    await api(page.request, 'PATCH', own(`/storefront/products/${item.id}`), { visible: true });
  }
  await api(page.request, 'PATCH', own('/storefront/status'), { status: 'published' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('tab', { name: 'Store editor' }).click();
  await expect(page.getByTestId('editor-status')).toContainText(
    'Not saved yet: starting from the NOVARA preset',
  );
  const preview = page.frameLocator('iframe[title="Store preview"]');
  await expect(
    preview.getByRole('heading', { level: 1, name: 'Clothes for every day' }),
  ).toBeVisible();
  await expect(preview.getByText('Plain Tee')).toBeVisible();

  // Add a promo after the hero and write its headline; the preview follows.
  await page.getByRole('button', { name: 'Add a section' }).click();
  await page.getByRole('menuitem', { name: /Promo banner/ }).click();
  const headline = page.getByLabel(/^Headline/);
  await headline.fill('Winter edit');
  await expect(preview.getByRole('heading', { name: 'Winter edit' })).toBeVisible();

  // Drag Delivery to the top, then put it back with the keyboard.
  const rows = page.getByRole('navigation', { name: 'Store outline' });
  await rows
    .getByTestId('outline-deliverydefault')
    .dragTo(rows.locator('li[data-testid^="outline-"]').first());
  expect((await outlineOrder(page))[0]).toBe('Delivery');
  await page.locator('[data-section-row="deliverydefault"]').focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Alt+ArrowDown');
  expect((await outlineOrder(page)).at(-1)).toBe('Delivery');

  // Hide the categories block; it stays in the outline, struck through.
  await page.getByRole('button', { name: 'Hide Shop by category' }).click();
  await expect(page.getByRole('button', { name: 'Show Shop by category' })).toBeVisible();

  // A low-contrast accent is refused with the field marked; Default restores the preset.
  await rows.getByRole('button', { name: 'Brand and colours' }).click();
  await page.getByLabel('Accent', { exact: true }).fill('#f6efe6');
  await expect(page.getByText(/problem.* to fix before saving/)).toBeVisible();
  await expect(
    page.getByText(/The accent against the page background in light mode/).first(),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Default' }).first().click();
  await expect(page.getByText(/problem.* to fix before saving/)).toBeHidden();
  await page.getByLabel('Button shape').selectOption('pill');

  await dismissToasts(page);
  await page.screenshot({ path: `${SHOTS}/editor-1440.png` });

  // Save the draft: the live store keeps its original look.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByTestId('editor-status')).toContainText('Draft version 1 saved');
  const live = await (await page.request.get(`/api/v1/storefronts/${slug}`)).json();
  expect(live.store.theme).toBeNull();

  // Mobile: switch between outline, settings and preview.
  await dismissToasts(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const pane of ['Outline', 'Settings', 'Preview']) {
    await page.getByRole('tab', { name: pane, exact: true }).click();
    await audit(page, `editor ${pane} at 390px`);
    await page.screenshot({ path: `${SHOTS}/editor-390-${pane.toLowerCase()}.png` });
  }
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await page.getByRole('tab', { name: 'Mobile', exact: true }).click();
  await expect(preview.getByRole('heading', { name: 'Winter edit' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/editor-390-preview-mobile.png` });
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(page);
  }

  // Publish (owner) after confirming.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Published version 1')).toBeVisible();
  await expect(page.getByTestId('editor-status')).toContainText('Live: version 1');
  const published = await (await page.request.get(`/api/v1/storefronts/${slug}`)).json();
  expect(published.store.theme.revision).toBe(1);
  expect(published.store.theme.tokens.buttonShape).toBe('pill');

  // Version history.
  await dismissToasts(page);
  await page.getByRole('button', { name: 'Versions' }).click();
  await expect(page.getByRole('dialog').getByText('Version 1')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/versions-1440.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();

  // The public store renders the published theme at every contract width.
  const store = await page.context().newPage();
  await store.goto(`/store/${slug}`);
  await expect(store.getByRole('heading', { name: 'Winter edit' })).toBeVisible();
  await expect(store.locator('.store')).toHaveAttribute('data-look', 'themed');
  await expect(store.getByRole('heading', { name: 'Shop by category' })).toHaveCount(0);
  // The preset's own title font is loaded, not a fallback.
  await expect
    .poll(() =>
      store.evaluate(() =>
        [...globalThis.document.fonts]
          .filter((font) => font.status === 'loaded')
          .map((font) => font.family.replace(/["']/g, '')),
      ),
    )
    .toContain('Fraunces Variable');
  for (const width of WIDTHS) {
    await store.setViewportSize({ width, height: 900 });
    await expectNoHorizontalOverflow(store);
    await audit(store, `published theme at ${width}px`);
    if (width === 390 || width === 1440) {
      await store.screenshot({ path: `${SHOTS}/public-${width}.png`, fullPage: true });
    }
  }
  await store.close();
});

test('copies a share link for each promoting Page', async ({ page }) => {
  guardConsole(page);
  const shop = await createBusinessViaApi(page.request, 'Share Shop');
  const slug = `share-${shop.id}`;
  await api(page.request, 'PUT', `/businesses/${shop.id}/storefront`, {
    slug,
    accentColor: '#b4471f',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: null }],
    aiChatEnabled: false,
  });
  await page.route(`**/api/v1/businesses/${shop.id}/storefront/pages`, (route) =>
    route.fulfill({
      json: {
        links: [
          {
            id: '901',
            ref: 'noksha',
            pageName: 'Noksha',
            pageId: '1001',
            channelId: '1',
            business: { id: shop.id, name: 'Share Shop' },
            sameBusiness: true,
            status: 'active',
            state: 'active',
            defaultCollection: null,
            rightsVerifiedAt: '2026-12-24T10:00:00.000Z',
            rightsExpiresAt: '2027-01-23T10:00:00.000Z',
            revokedAt: null,
          },
        ],
        eligible: [],
        collections: [],
        rightsTtlDays: 30,
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByRole('button', { name: 'Copy share link for Noksha' }).click();
  await expect(page.getByText('Share link for Noksha copied')).toBeVisible();
  const copied = await page.evaluate(() => globalThis.navigator.clipboard.readText());
  expect(copied).toBe(`${APP_ORIGIN}/store/${slug}?ref=noksha`);
});
