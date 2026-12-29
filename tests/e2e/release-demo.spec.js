import { expect, test } from '@playwright/test';
import { makePng } from '../../backend/tests/fixtures/images.js';
import {
  audit,
  GUEST,
  checkOut,
  createBusinessViaApi,
  guardConsole,
  waitForApiBudget,
} from './helpers.js';

// Commerce E08 acceptance: DEMO.md from a fresh guest session, with two isolated stores owned by
// one signed-in owner, plus an automated accessibility audit of every page the demo shows. The AI
// provider is off in e2e, so the store chat shows the human handoff and the copilot answers from
// records only (DEMO.md allows both). Synthetic data, clearly marked "(demo)".

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;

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

test('DEMO.md from a fresh session: two stores, guest COD order, admin, isolation', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const checkAdmin = guardConsole(page);
  const stamp = Date.now().toString(36);

  // Preload two isolated stores for the same owner.
  const elora = await createBusinessViaApi(page.request, 'Elora (demo)');
  const noksha = await createBusinessViaApi(page.request, 'Noksha (demo)');
  const stores = [
    {
      biz: elora,
      slug: `elora-demo-${stamp}`,
      look: 'editorial',
      accentColor: '#6b2d4f',
      tagline: 'Light, everyday fragrances. Demo store with sample data.',
      aiChatEnabled: true,
      product: {
        name: 'Jasmine Light (demo)',
        sku: 'DEMO-JAS',
        category: 'Fragrance',
        price: '1650',
      },
      rgb: [236, 226, 214],
    },
    {
      biz: noksha,
      slug: `noksha-demo-${stamp}`,
      look: 'modern',
      accentColor: '#1f5f5b',
      tagline: 'Everyday cotton apparel. Demo store with sample data.',
      aiChatEnabled: false,
      product: {
        name: 'Cotton Panjabi (demo)',
        sku: 'DEMO-PNJ',
        category: 'Apparel',
        price: '2200',
      },
      rgb: [214, 228, 226],
    },
  ];
  for (const store of stores) {
    const base = `/businesses/${store.biz.id}`;
    await api(
      page.request,
      'PUT',
      `${base}/storefront`,
      {
        slug: store.slug,
        look: store.look,
        accentColor: store.accentColor,
        tagline: store.tagline,
        deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1–2 days' }],
        aiChatEnabled: store.aiChatEnabled,
        codEnabled: true,
      },
      200,
    );
    await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
    const { product } = await api(
      page.request,
      'POST',
      `${base}/products`,
      { ...store.product, cost: '700', stockQty: 10 },
      201,
    );
    const mediaId = await upload(
      page.request,
      store.biz.id,
      makePng({ width: 600, height: 750, rgb: store.rgb, mark: { rgb: [60, 40, 50] } }),
    );
    const shown = await api(
      page.request,
      'PATCH',
      `${base}/storefront/products/${product.id}`,
      { visible: true, images: [{ mediaId, alt: `${store.product.name} photo` }] },
      200,
    );
    store.productId = product.id;
    store.productSlug = shown.product.slug;
  }
  const [eloraStore, nokshaStore] = stores;

  // 1. A Facebook visitor opens the published Elora link (simulated referral: a direct link with
  //    Facebook's UTM tags) in a fresh guest window on a phone.
  const guest = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const shop = await guest.newPage();
  const checkShop = guardConsole(shop);
  await shop.goto(`/store/${eloraStore.slug}?utm_source=facebook&utm_medium=social`);
  await expect(shop.getByRole('heading', { level: 1 })).toBeVisible();
  const card = shop.getByRole('link', { name: /Jasmine Light \(demo\)/ }).first();
  await expect(card).toBeVisible();
  await expect(shop.getByText('৳1,650').first()).toBeVisible();
  await expect(shop.getByRole('img', { name: 'Jasmine Light (demo) photo' }).first()).toBeVisible();
  await audit(shop, 'store home 390');
  await shop.screenshot({ path: 'screenshots/commerce-e08/demo-1-store-390.png', fullPage: true });

  // 2. Ask the web assistant. The provider is offline here, so it offers a person (handoff).
  await shop.getByRole('button', { name: 'Open chat' }).click();
  const panel = shop.getByRole('dialog', { name: 'Elora (demo)' });
  const question = 'A light fragrance under ৳2,000?';
  await panel.getByRole('textbox', { name: 'Your message' }).fill(question);
  await panel.getByRole('textbox', { name: 'Your message' }).press('Enter');
  await expect(
    panel.getByText('The assistant can’t answer right now.', { exact: false }),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Talk to a person' }).last().click();
  await expect(panel.getByText('Waiting for the store team')).toBeVisible();
  await audit(shop, 'store chat 390');
  await shop.screenshot({ path: 'screenshots/commerce-e08/demo-2-handoff-390.png' });
  await panel.getByRole('button', { name: 'Close chat' }).click();

  // Continue manually: open the product, confirm a quantity of 2 and add it.
  await card.click();
  await expect(shop.getByRole('heading', { level: 1, name: 'Jasmine Light (demo)' })).toBeVisible();
  await shop.getByRole('button', { name: 'Increase quantity' }).click();
  await audit(shop, 'product 390');
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();

  // 3. Delivery fee, one COD order, confirmation and secure tracking (no token on screen).
  await shop
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'Check out' })
    .click();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳3,380');
  await audit(shop, 'checkout 390');
  await checkOut(shop, {
    name: 'Demo Shopper (demo)',
    phone: '01000000009',
    line: 'House 1, Demo Road',
  });
  await expect(shop.getByRole('heading', { name: /Thank you/ })).toBeVisible();
  const orderNumber = (await shop.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();
  expect(await shop.locator('body').innerText()).not.toMatch(/[A-Za-z0-9_-]{43}/);
  await audit(shop, 'confirmation 390');
  await shop.screenshot({
    path: 'screenshots/commerce-e08/demo-3-confirmation-390.png',
    fullPage: true,
  });
  const trackingUrl = shop.url();

  // 4. Admin: same order, source, total and stock change; update fulfilment; copilot.
  await page.goto(`/app/${elora.id}/orders`);
  const row = page.getByRole('row', { name: new RegExp(orderNumber) });
  await expect(row.getByText('Storefront')).toBeVisible();
  await expect(row.getByText('৳3,380')).toBeVisible();
  const inventory = await (
    await page.request.get(`/api/v1/businesses/${elora.id}/inventory`)
  ).json();
  expect(inventory.items.find((i) => i.product.id === eloraStore.productId).stockQty).toBe(8);
  await audit(page, 'admin orders');
  await row.getByRole('button', { name: `View order ${orderNumber}` }).click();
  const dialog = page.getByRole('dialog', { name: `Order ${orderNumber}` });
  await dialog.getByRole('button', { name: 'Confirm order' }).click();
  await dialog.getByRole('button', { name: 'Mark packed' }).click();
  await expect(dialog.getByRole('button', { name: 'Mark shipped' })).toBeVisible();
  await audit(page, 'admin order detail');
  await dialog.getByRole('button', { name: 'Close dialog' }).click();

  await shop.goto(trackingUrl);
  await shop.reload();
  await expect(
    shop.getByRole('list', { name: 'Order progress' }).getByRole('listitem').nth(2),
  ).toHaveAttribute('aria-current', 'step');
  await audit(shop, 'tracking 390');

  // A second order stays pending, so the copilot has something to report.
  await shop.goto(`/store/${eloraStore.slug}/products/${eloraStore.productSlug}`);
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await shop
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'Check out' })
    .click();
  await checkOut(shop, {
    name: 'Second Shopper (demo)',
    phone: '01000000010',
    line: 'House 2, Demo Road',
  });
  await expect(shop.getByRole('heading', { name: /Thank you/ })).toBeVisible();
  const pendingNumber = (await shop.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();

  // From Orders, "Ask AI" opens the copilot with the pending-orders question ready.
  await page.goto(`/app/${elora.id}/orders`);
  await page.getByRole('link', { name: 'Ask AI' }).click();
  await expect(page.getByLabel('Your question')).toHaveValue('Which orders are pending?', {
    timeout: 10_000,
  });
  await page.getByRole('button', { name: 'Ask AI', exact: true }).click();
  const report = page.locator('[aria-live="polite"]').filter({ hasText: 'Pending orders' }).last();
  await expect(report).toBeVisible();
  await audit(page, 'copilot');
  await report.getByRole('link', { name: 'View orders' }).click();
  await expect(page).toHaveURL(/status=pending/);
  await expect(page.getByRole('row', { name: new RegExp(pendingNumber) })).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(orderNumber) })).toHaveCount(0);

  // 5. Switch to Noksha: its own apparel design; no Elora orders or chats.
  await page.goto(`/store/${nokshaStore.slug}`);
  await expect(page.getByRole('link', { name: /Cotton Panjabi \(demo\)/ }).first()).toBeVisible();
  await expect(page.getByText('Jasmine Light (demo)')).toHaveCount(0);
  await audit(page, 'noksha store');
  await page.goto(`/app/${noksha.id}/orders`);
  await expect(page.getByText('No orders yet')).toBeVisible();
  await page.goto(`/app/${noksha.id}/inbox?channel=website`);
  await expect(page.getByRole('heading', { name: 'Website chat' })).toBeVisible();
  await expect(page.getByText(question)).toHaveCount(0);
  const crossTenant = await page.request.get(
    `/api/v1/businesses/${noksha.id}/orders?search=${encodeURIComponent(orderNumber)}`,
  );
  expect((await crossTenant.json()).items).toEqual([]);

  // Actual integration status: Messenger not connected, AI not configured here, payments off.
  await page.goto(`/app/${elora.id}/integrations`);
  await expect(page.getByRole('heading', { name: 'AI assistant' })).toBeVisible();
  await expect(page.getByText('Not configured').first()).toBeVisible();
  await expect(page.getByText(/orders are cash on delivery/)).toBeVisible();
  await audit(page, 'integrations');
  await page.screenshot({
    path: 'screenshots/commerce-e08/demo-5-integrations-1440.png',
    fullPage: true,
  });

  checkShop();
  checkAdmin();
  await guest.close();
});
