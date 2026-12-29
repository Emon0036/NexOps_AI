import { expect, test } from '@playwright/test';
import { audit, createBusinessViaApi, guardConsole, waitForApiBudget } from './helpers.js';

// Commerce 2.2 E01: one owner's selling store (Noksha Shop) sells its own clothing and a perfume
// granted from the owner's separate Elora business, with collections, a variant group and bulk
// publishing, all against the real API and the isolated test database. The browser suite has no
// Meta credentials or Page tokens, so only the Pages endpoints are fixtures (page.route); the
// live Page check is covered by backend/tests/db/sharedStore.test.js with a stubbed Meta.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e01';

test.use({ reducedMotion: 'reduce' });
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

/** Clears confirmation toasts so they do not cover the captured screen. */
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

function pagesFixture(collectionId) {
  return {
    links: [
      {
        id: '901',
        ref: 'noksha',
        pageName: 'Noksha',
        pageId: '1001',
        channelId: '1',
        business: { id: '1', name: 'Noksha Shop' },
        sameBusiness: true,
        status: 'active',
        state: 'active',
        defaultCollection: { id: collectionId, name: 'Clothing' },
        rightsVerifiedAt: '2026-12-24T10:00:00.000Z',
        rightsExpiresAt: '2027-01-23T10:00:00.000Z',
        revokedAt: null,
      },
      {
        id: '902',
        ref: 'elora',
        pageName: 'Elora',
        pageId: '1002',
        channelId: '2',
        business: { id: '2', name: 'Elora Source' },
        sameBusiness: false,
        status: 'active',
        state: 'expired',
        defaultCollection: null,
        rightsVerifiedAt: '2026-11-20T10:00:00.000Z',
        rightsExpiresAt: '2026-12-20T10:00:00.000Z',
        revokedAt: null,
      },
    ],
    eligible: [
      {
        channelId: '3',
        pageName: 'Noksha Gifts',
        business: { id: '2', name: 'Elora Source' },
        linkedElsewhere: false,
      },
    ],
    collections: [{ id: collectionId, name: 'Clothing' }],
    rightsTtlDays: 30,
  };
}

test('owner runs one store for two businesses and two Pages', async ({ page }) => {
  test.setTimeout(240_000);
  const checkConsole = guardConsole(page);
  const shop = await createBusinessViaApi(page.request, 'Noksha Shop');
  const source = await createBusinessViaApi(page.request, 'Elora Source');
  const own = (path) => `/businesses/${shop.id}${path}`;
  for (const [name, sku, price, stockQty] of [
    ['Black Shirt M', 'NK-SH-M', '1000', 10],
    ['Black Shirt L', 'NK-SH-L', '1000', 0],
    ['Plain Tee', 'NK-TS-1', '500', 20],
  ]) {
    await api(page.request, 'POST', own('/products'), {
      name,
      sku,
      category: 'Shirt',
      price,
      stockQty,
    });
  }
  await api(page.request, 'POST', `/businesses/${source.id}/products`, {
    name: 'Midnight Oud 50 ml',
    sku: 'EL-OUD-50',
    category: 'Perfume',
    price: '1500',
    cost: '600',
    stockQty: 5,
  });
  await api(page.request, 'PUT', own('/storefront'), {
    slug: `noksha-${shop.id}`,
    accentColor: '#b4471f',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
    aiChatEnabled: false,
  });
  await api(page.request, 'PATCH', own('/storefront/status'), { status: 'published' });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/${shop.id}/storefront`);
  await expect(page.getByRole('heading', { level: 1, name: 'Storefront' })).toBeVisible();

  // Collections and a variant group, through the UI.
  await page.getByRole('tab', { name: 'Collections' }).click();
  await page.getByLabel('New collection').fill('Clothing');
  await page.getByRole('button', { name: 'Create collection' }).click();
  await expect(page.getByText('…/collections/clothing, 0 items')).toBeVisible();
  await page.getByLabel('New collection').fill('Perfume');
  await page.getByRole('button', { name: 'Create collection' }).click();
  await page.getByLabel('New variant group').fill('Classic black shirt');
  await page.getByLabel('Options').fill('Size, Color');
  await page.getByRole('button', { name: 'Create group' }).click();
  await expect(page.getByText(/Size, Color\. 0 variants/)).toBeVisible();

  // Variant and collection on a SKU.
  await page.getByRole('tab', { name: /Products/ }).click();
  await page
    .getByRole('row', { name: /Black Shirt M/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Brand').fill('Noksha');
  await dialog.getByLabel('Variant group').selectOption({ label: 'Classic black shirt' });
  await dialog.getByLabel('Size').fill('M');
  await dialog.getByLabel('Color').fill('Black');
  await dialog.getByRole('checkbox', { name: 'Clothing' }).check();
  await dismissToasts(page);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${SHOTS}/product-dialog-${width}.png` });
  }
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Noksha, M / Black')).toBeVisible();

  // Bulk: show all three shirts after a preview.
  await page.getByRole('checkbox', { name: 'Select all products on this page' }).check();
  await page.getByRole('button', { name: 'Show in store' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check items' }).click();
  await expect(page.getByRole('dialog').getByText('3 items will change.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Show 3 items' }).click();
  await expect(page.getByText('3 products updated')).toBeVisible();

  // Shared items: add the perfume from Elora (preview first), then show it.
  await page.getByRole('tab', { name: 'Shared items' }).click();
  await page.getByRole('button', { name: 'Add items' }).click();
  const add = page.getByRole('dialog');
  await add.getByLabel('From business').selectOption({ label: 'Elora Source (1 active product)' });
  await add.getByRole('checkbox', { name: /Midnight Oud/ }).check();
  await add.getByRole('button', { name: 'Check 1 item' }).click();
  await expect(add.getByText(/1 item will be added as hidden items/)).toBeVisible();
  await add.getByRole('button', { name: 'Add 1 item' }).click();
  await page.getByRole('switch', { name: 'Show Midnight Oud 50 ml in the store' }).click();
  await expect(page.getByText('Midnight Oud 50 ml shown in the store')).toBeVisible();

  // The public catalog serves both businesses' items through the one store; cost never leaks.
  const catalog = await (
    await page.request.get(`/api/v1/storefronts/noksha-${shop.id}/products?sort=name`)
  ).json();
  expect(catalog.items.map((i) => i.name)).toEqual([
    'Black Shirt L',
    'Black Shirt M',
    'Midnight Oud 50 ml',
    'Plain Tee',
  ]);
  expect(JSON.stringify(catalog)).not.toContain('600');

  // Pages: fixtures (no Meta in the browser suite).
  const collections = await (
    await page.request.get(`/api/v1/businesses/${shop.id}/storefront/collections`)
  ).json();
  const clothing = collections.collections.find((c) => c.slug === 'clothing').id;
  await page.route(`**/api/v1/businesses/${shop.id}/storefront/pages`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: pagesFixture(clothing) })
      : route.fulfill({
          json: {
            preview: {
              ok: true,
              page: { name: 'Noksha Gifts', business: 'Elora Source' },
              checks: [
                {
                  key: 'store_owner',
                  ok: true,
                  label: 'You are an active owner of this store’s business',
                },
                {
                  key: 'page_owner',
                  ok: true,
                  label: 'You are an active owner of the business that connected this Page',
                },
                {
                  key: 'page_connected',
                  ok: true,
                  label: 'The Page’s Messenger connection is active',
                },
                {
                  key: 'not_linked_elsewhere',
                  ok: true,
                  label: 'The Page is not promoting another store',
                },
                {
                  key: 'page_rights',
                  ok: true,
                  label: 'Meta confirms the saved Page connection still works',
                },
              ],
            },
          },
        }),
  );
  await page.getByRole('tab', { name: 'Pages' }).click();
  await expect(page.getByText('Check needed')).toBeVisible();
  await page.getByLabel('Page', { exact: true }).selectOption('3');
  await page.getByRole('button', { name: 'Check Page' }).click();
  await expect(page.getByText('Meta confirms the saved Page connection still works')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect Page' })).toBeEnabled();

  for (const tab of ['Pages', 'Shared items', 'Collections', 'Products']) {
    await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await page.waitForLoadState('networkidle');
    await dismissToasts(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expectNoHorizontalOverflow(page);
      await audit(page, `${tab} at ${width}px`);
      if (width === 390 || width === 1440) {
        const name = tab.toLowerCase().replace(' ', '-');
        await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
      }
    }
  }

  // The shared item is sold like the store's own (E03).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/store/noksha-${shop.id}/products/midnight-oud-50-ml`);
  await expect(page.getByRole('button', { name: 'Add to cart', exact: true })).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Buy now' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/shared-item-public-390.png`, fullPage: true });
  await page.goto(`/store/noksha-${shop.id}/products/black-shirt-m`);
  await expect(page.getByRole('button', { name: 'Add to cart', exact: true })).toBeVisible();
  checkConsole();
});
