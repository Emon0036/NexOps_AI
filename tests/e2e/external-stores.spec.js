import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { SHOP_STATE } from '../../playwright.config.js';
import { createBusinessViaApi, waitForApiBudget, guardConsole } from './helpers.js';

test.use({ reducedMotion: 'reduce', trace: 'off' });
test.beforeEach(waitForApiBudget);
test('owner maps and retries a signed custom order, then disconnects', async ({ page }) => {
  test.setTimeout(120000);
  const business = await createBusinessViaApi(page.request, 'River Loom');
  // Mapping an unknown SKU is refused on purpose.
  const check = guardConsole(page, {
    allow: [{ status: 409, path: `/businesses/${business.id}/external-stores` }],
  });
  const base = '/api/v1/businesses/' + business.id;
  const { csrfToken } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const created = await page.request.post(base + '/products', {
    headers: {
      Origin: 'http://localhost:' + (process.env.E2E_WEB_PORT ?? '5174'),
      'X-CSRF-Token': csrfToken,
    },
    data: { name: 'Indigo scarf', sku: 'SCARF-17', price: '900', stockQty: 5 },
  });
  expect(created.status()).toBe(201);
  await page.goto('/app/' + business.id + '/integrations');
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('Custom API');
  await click('Create API key');
  await click('Issue key');
  const token = await page.getByLabel('One-time credential').textContent();
  await click('I saved it');
  const endpoint = await page
    .locator('code')
    .filter({ hasText: '/external/orders?connection=' })
    .textContent();
  const body = JSON.stringify({
    id: 'RL-210',
    updatedAt: '2025-09-16T12:00:00Z',
    status: 'processing',
    items: [{ id: '17', variantId: 'indigo', sku: 'SCARF-17', quantity: 2, unitPrice: '750' }],
    currency: 'BDT',
    deliveryFee: '50',
    discount: '0',
    total: '1550',
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const order = await page.request.post(endpoint, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
      'X-NexOps-Timestamp': ts,
      'X-NexOps-Signature': createHmac('sha256', token)
        .update(ts + '.' + body)
        .digest('hex'),
    },
    data: body,
  });
  expect(order.status()).toBe(202);
  async function waitForState(state) {
    await expect
      .poll(
        async () => {
          const result = await page.request.get(base + '/external-stores');
          return (await result.json()).connections[0].events[0].state;
        },
        { timeout: 20000, intervals: [1000, 2000] },
      )
      .toBe(state);
    await click('Refresh stores');
  }
  await waitForState('failed');
  await expect(page.getByText(/Map the external product ID/)).toBeVisible();
  await page.getByLabel('External product ID').fill('17');
  await page.getByLabel('Variant ID').fill('indigo');
  await page.getByLabel('NexOps SKU').fill('SCARF-71');
  await click('Map product');
  await expect(page.getByRole('alert')).toHaveText('No item in your store has this exact SKU.');
  await page.getByLabel('NexOps SKU').fill('SCARF-17');
  await click('Map product');
  await expect(page.getByText(/17 \/ indigo → Indigo scarf/)).toBeVisible();
  await click('Replay');
  await waitForState('done');
  await expect(page.getByText(/RL-210 · Imported/)).toBeVisible();
  for (const width of [360, 375, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 960 });
    await page
      .getByText('External stores', { exact: true })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }));
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({
      fullPage: true,
      path: 'screenshots/commerce22-e06/stores-' + width + '.png',
    });
  }
  await click('Disconnect');
  await click('Confirm disconnect');
  await expect(page.getByText(/Disconnected · Last import/)).toBeVisible();
  await page.getByRole('link', { name: /External orders/ }).click();
  await expect(page.getByRole('tab', { name: 'External' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByText('৳1,550')).toBeVisible();
  check();
});

// No WooCommerce shop is connected in tests: the API answers here are fixtures, so this checks the
// page only. The server side is covered by backend/tests/db/externalShared.test.js.
test('the WooCommerce page shows variants, shared items, conflicts and what needs attention', async ({
  page,
}) => {
  const check = guardConsole(page);
  const connection = {
    provider: 'woo',
    enabled: true,
    publicId: 'a0000000-0000-4000-8000-000000000000',
    origin: 'https://shop.example.org',
    lastSync: '2026-12-20T10:00:00.000Z',
    mappings: [
      { remoteId: '50', variantId: '51', sku: 'PANJ-M', name: 'Cotton Panjabi M', problem: null },
      {
        remoteId: '60',
        variantId: null,
        sku: 'OUD',
        name: 'Oud Attar',
        sourceName: 'Elora Perfumes',
        problem: 'grant_ended',
      },
    ],
    events: [
      {
        id: 2,
        remoteId: '901',
        version: '2026-12-20T10:00:00.000Z',
        state: 'failed',
        attempts: 1,
        failure: 'GRANT_ENDED',
        retryAt: null,
      },
      {
        id: 3,
        remoteId: '902',
        version: '2026-12-20T11:00:00.000Z',
        state: 'queued',
        attempts: 2,
        failure: 'INSUFFICIENT_STOCK',
        retryAt: '2026-12-20T11:01:00.000Z',
      },
    ],
    counts: { failed: 1, review: 0, queued: 1 },
  };
  const variant = (variantId, size, rest) => ({
    id: '50',
    variantId,
    name: 'Cotton Panjabi - ' + size,
    sku: 'PANJ-' + size,
    price: '1250.00',
    preview: 'a'.repeat(64),
    ...rest,
  });
  await page.route('**/external-stores**', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: { configured: true, wooAvailable: true, connections: [connection] },
      });
    const body = route.request().postDataJSON();
    return route.fulfill({
      json: {
        products: body.productId
          ? [
              variant('51', 'M', { decision: 'conflict', reason: 'mapped' }),
              variant('52', 'L', { decision: 'map', local: 'Cotton Panjabi L' }),
              variant('53', 'XL', { decision: 'import' }),
              variant('54', 'S', { decision: 'conflict', reason: 'ambiguous' }),
            ]
          : [{ id: '50', name: 'Cotton Panjabi', decision: 'variants' }],
      },
    });
  });
  const shopId = (await readFile(SHOP_STATE, 'utf8')).trim();
  await page.goto('/app/' + shopId + '/integrations');
  await page.getByRole('button', { name: 'Preview products' }).click();
  await page.getByRole('button', { name: 'Show variants of Cotton Panjabi' }).click();
  await expect(page.getByText('Two items in your store have this SKU')).toBeVisible();
  await expect(page.getByText(/stock from Elora Perfumes/)).toBeVisible();
  await expect(page.getByText(/Attempt 2 of 5/)).toBeVisible();
  for (const width of [360, 375, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1400 });
    await page
      .getByText('Product mappings', { exact: true })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }));
    expect(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'screenshots/commerce22-e06/woo-' + width + '.png' });
  }
  check();
});
