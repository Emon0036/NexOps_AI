import { expect, test } from '@playwright/test';
import { SECOND_OWNER_STATE } from '../../playwright.config.js';
import {
  audit,
  E2E_PASSWORD,
  GUEST,
  createBusinessViaApi,
  guardConsole,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Commerce 2.2 E04: the store chat belongs to whoever is here now. A guest asks about an order and
// is told to sign in; after signing in they choose to save the chat, see their own order, and
// signing out clears it. Real API, no AI provider: order questions are answered by NexOps itself.
// The Page switch and Page-only knowledge use fixture Page lists (no Meta connection exists here).

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e04';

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

async function capture(page, name, { fullPage = false } = {}) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const overflow = await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, `${name} at ${width}px`).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('a shopper saves a chat, sees only their own order and loses access at sign-out', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const shop = await createBusinessViaApi(page.request, 'Assistant Shop');
  const own = (path) => `/businesses/${shop.id}${path}`;
  const slug = `e04-${shop.id}`;
  const { product } = await api(page.request, 'POST', own('/products'), {
    name: 'Cotton Kurti',
    sku: `KURTI-${shop.id}`,
    price: '1250',
    stockQty: 5,
  });
  const { storefront } = await api(page.request, 'PUT', own('/storefront'), {
    slug,
    displayName: 'Noksha Shop',
    accentColor: '#2f5d50',
    returnsPolicy: 'Unused items within 7 days.',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1 to 2 days' }],
    aiChatEnabled: true,
  });
  await api(page.request, 'PATCH', own('/storefront/status'), { status: 'published' });
  const shown = await api(page.request, 'PATCH', own(`/storefront/products/${product.id}`), {
    visible: true,
  });

  const context = await browser.newContext({ storageState: GUEST, reducedMotion: 'reduce' });
  const store = await context.newPage();
  const checkStore = guardConsole(store);
  await store.goto(`/store/${slug}/pages/returns`);
  await store.getByRole('button', { name: 'Open chat' }).click();
  const panel = store.getByRole('dialog', { name: 'Noksha Shop' });
  const ask = async (text) => {
    await panel.getByRole('textbox', { name: 'Your message' }).fill(text);
    await panel.getByRole('button', { name: 'Send message' }).click();
  };
  await ask('Where is my order?');
  await expect(panel.getByText(/only show orders to the person who placed them/)).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    `/store/${slug}/account/sign-in`,
  );
  await capture(store, 'guest-order-question');

  // The shopper signs up on this device and orders while signed in.
  await api(context.request, 'POST', `/storefronts/${slug}/account/register`, {
    name: 'Asha Rahman',
    email: uniqueEmail('assistant'),
    password: E2E_PASSWORD,
  });
  const { order } = await api(context.request, 'POST', `/storefronts/${slug}/orders`, {
    requestKey: `e2e-assistant-${Date.now()}-abcdefgh`,
    items: [{ slug: shown.product.slug, quantity: 1 }],
    deliveryOptionId: storefront.deliveryOptions[0].id,
    contact: { name: 'Asha Rahman', phone: '01711-000444' },
    address: { line: 'House 4, Road 7', city: 'Dhaka', area: 'Mirpur' },
    expectedTotal: '1330',
  });

  await store.reload();
  await store.getByRole('button', { name: 'Open chat' }).click();
  const offer = panel.getByRole('group', { name: 'Save this chat' });
  await expect(offer).toBeVisible();
  await capture(store, 'save-offer');
  await offer.getByRole('button', { name: 'Save to my account' }).click();
  await expect(offer).toHaveCount(0);
  await expect(panel.getByText(/saved to your account/)).toBeVisible();
  await expect(panel.getByText('Where is my order?')).toBeVisible();

  await ask('আমার অর্ডার কোথায়?');
  const card = panel.getByRole('link', { name: new RegExp(order.orderNumber) });
  await expect(card).toContainText('Placed');
  await capture(store, 'own-order');
  await panel.getByRole('button', { name: 'Talk to a person' }).last().click();
  await expect(panel.getByText('Waiting for the store team')).toBeVisible();

  // The store team sees whose chat it is and answers.
  const checkOwner = guardConsole(page);
  await page.goto(`/app/${shop.id}/inbox?channel=website`);
  await page.getByRole('list', { name: 'Chats' }).getByRole('button').first().click();
  await expect(page.getByRole('heading', { name: 'Asha Rahman' })).toBeVisible();
  await expect(page.getByText(`their order ${order.orderNumber}`)).toBeVisible();
  await capture(page, 'inbox-signed-in');
  await page.getByLabel('Reply to shopper').fill('It ships tomorrow.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText('It ships tomorrow.')).toBeVisible({ timeout: 15_000 });
  checkOwner();

  // Signing out in this browser closes the chat: nothing of it stays on screen or on the device.
  await store.goto(`/store/${slug}/account`);
  await store.getByRole('button', { name: 'Sign out' }).first().click();
  await expect(store).not.toHaveURL(/\/account$/);
  await store.getByRole('button', { name: 'Open chat' }).click();
  await expect(panel.getByText('How can we help?')).toBeVisible();
  await expect(store.getByText(order.orderNumber)).toHaveCount(0);
  const stored = await store.evaluate(() => JSON.stringify(globalThis.localStorage));
  expect(stored).not.toContain('nexops:chat');
  checkStore();
  await context.close();
});

test('an owner chooses what a Page’s AI may recommend and which answers it uses', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const shop = await createBusinessViaApi(page.request, 'Pages Shop');
  const link = {
    id: '1',
    ref: 'elora',
    pageName: 'Elora',
    pageId: '1',
    channelId: '2',
    business: { id: '999', name: 'Elora Perfumes' },
    sameBusiness: false,
    status: 'active',
    state: 'active',
    defaultCollection: null,
    aiWholeStore: false,
    rightsVerifiedAt: '2026-12-20T00:00:00.000Z',
    rightsExpiresAt: '2027-01-19T00:00:00.000Z',
    revokedAt: null,
  };
  const channel = (id, pageName) => ({
    id,
    platform: 'facebook_messenger',
    pageId: `9${id}`,
    pageName,
    status: 'connected',
    lastSyncedAt: null,
    webhookSubscribed: true,
  });
  await page.route('**/storefront/pages', (route) =>
    route.fulfill({ json: { links: [link], eligible: [], collections: [], rightsTtlDays: 30 } }),
  );
  await page.route('**/storefront/pages/1', async (route) => {
    Object.assign(link, route.request().postDataJSON());
    await route.fulfill({ json: { link } });
  });
  await page.route(`**/businesses/${shop.id}/channels`, (route) =>
    route.fulfill({
      json: {
        setupAvailable: false,
        oauthAvailable: false,
        channels: [channel('2', 'Noksha'), channel('3', 'Noksha Kids')],
      },
    }),
  );
  const check = guardConsole(page);
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('tab', { name: 'Pages' }).click();
  const toggle = page.getByRole('switch', { name: 'Recommend the whole store on Elora' });
  await toggle.click();
  await expect(toggle).toBeChecked();
  const dismiss = page.getByRole('button', { name: 'Dismiss notification' });
  while ((await dismiss.count()) > 0) await dismiss.first().click();
  await capture(page, 'page-ai-scope', { fullPage: true });

  await page.goto(`/app/${shop.id}/ai?tab=knowledge`);
  await expect(page.getByLabel('Used for')).toBeVisible();
  await capture(page, 'page-knowledge', { fullPage: true });
  check();
});
