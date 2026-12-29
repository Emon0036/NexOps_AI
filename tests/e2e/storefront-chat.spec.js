import { expect, test } from '@playwright/test';
import {
  GUEST,
  checkOut,
  createBusinessViaApi,
  guardConsole,
  waitForApiBudget,
} from './helpers.js';

// Commerce E04: website chat on a published store. The e2e backend has no AI provider, so the
// real path shows the graceful fallback: the shopper asks in Bangla on a phone, gets the "can't
// answer" notice, asks for a person; the owner answers from the Unified Inbox and the shopper
// sees it. Checkout still works with the assistant down. A second shopper sees an assistant
// answer from a route fixture (the backend AI path is covered by tests/db/webchat.test.js):
// a verified product card and an add-to-cart offer that changes the cart only when pressed.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const QUESTION = '৳২,০০০ এর মধ্যে হালকা সুগন্ধির কী আছে?';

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

async function captureAll(page, name) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const overflow = await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `screenshots/commerce-e04/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('shopper chat falls back to the store team, who reply from the inbox', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const business = await createBusinessViaApi(page.request, 'Gondho Ghor');
  const base = `/businesses/${business.id}`;
  await api(
    page.request,
    'PUT',
    `${base}/storefront`,
    {
      slug: 'gondho-ghor',
      accentColor: '#5b3a6b',
      tagline: 'Attar and soft fragrances',
      returnsPolicy: 'Unopened bottles within 7 days.',
      privacyPolicy: 'We keep only what we need to deliver your order.',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '60', eta: '1 to 2 days' }],
      aiChatEnabled: true,
    },
    200,
  );
  await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  const products = [];
  for (const body of [
    { name: 'হালকা সুগন্ধি আতর', sku: 'GG-ATTAR', category: 'সুগন্ধি', price: '1850', stockQty: 8 },
    { name: 'Oud gift box', sku: 'GG-OUD', category: 'Gift', price: '4200', stockQty: 3 },
  ]) {
    const { product } = await api(page.request, 'POST', `${base}/products`, body, 201);
    const shown = await api(
      page.request,
      'PATCH',
      `${base}/storefront/products/${product.id}`,
      { visible: true },
      200,
    );
    products.push(shown.product);
  }

  // A shopper on a phone. The chat opens only when asked.
  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 375, height: 812 },
    hasTouch: true,
  });
  const shop = await context.newPage();
  const checkShop = guardConsole(shop);
  await shop.goto('/store/gondho-ghor');
  await expect(shop.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(shop.getByRole('dialog')).toHaveCount(0);
  await shop.getByRole('button', { name: 'Open chat' }).click();
  const panel = shop.getByRole('dialog', { name: 'Gondho Ghor' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Leave a message for the store team')).toBeVisible();
  await expect(panel.getByText(/The store team reads these messages/)).toBeVisible();
  await shop.screenshot({ path: 'screenshots/commerce-e04/chat-open-mobile-375.png' });

  // An on-screen keyboard shrinks the visible area; the composer stays in view.
  const input = panel.getByRole('textbox', { name: 'Your message' });
  await input.fill(QUESTION);
  await shop.setViewportSize({ width: 375, height: 420 });
  // The panel follows the visual viewport on its next render, so wait for that.
  await expect
    .poll(async () => {
      const box = await input.boundingBox();
      return box.y + box.height;
    })
    .toBeLessThanOrEqual(420);
  await shop.screenshot({ path: 'screenshots/commerce-e04/chat-keyboard-375x420.png' });
  await input.press('Enter');
  await expect(panel.getByText(QUESTION)).toBeVisible();
  await expect(panel.getByText(/সহকারী এই মুহূর্তে উত্তর দিতে পারছে না/)).toBeVisible();
  await shop.setViewportSize({ width: 375, height: 812 });

  // Opening the keyboard again keeps the end of the conversation in view.
  const end = panel.getByRole('button', { name: 'Talk to a person' }).last();
  await expect(end).toBeInViewport();
  await shop.setViewportSize({ width: 375, height: 420 });
  await expect(end).toBeInViewport();
  await shop.setViewportSize({ width: 375, height: 812 });

  await end.click();
  await expect(panel.getByText('Waiting for the store team')).toBeVisible();

  // The owner answers from the Unified Inbox.
  const checkOwner = guardConsole(page);
  await page.goto(`/app/${business.id}/inbox?channel=website`);
  await expect(page.getByRole('heading', { name: 'Website chat' })).toBeVisible();
  await page.getByRole('list', { name: 'Chats' }).getByRole('button').first().click();
  await expect(page.getByText(QUESTION)).toBeVisible();
  await page.getByLabel('Reply to shopper').fill('আমাদের হালকা সুগন্ধি আতর ৳১,৮৫০। লিংক পাঠাচ্ছি।');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Website · With the team')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hand back to AI' })).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'screenshots/commerce-e04/inbox-website-1440.png' });
  checkOwner();

  // The shopper sees the reply (checked every few seconds) as coming from the store team.
  await expect(panel.getByText('আমাদের হালকা সুগন্ধি আতর ৳১,৮৫০। লিংক পাঠাচ্ছি।')).toBeVisible({
    timeout: 15_000,
  });
  await expect(panel.getByText('Chatting with the store team')).toBeVisible();
  await expect(panel.getByText('Gondho Ghor team', { exact: true })).toBeVisible();

  // With the assistant down, the shopper still checks out; the chat stays out of the way.
  await panel.getByRole('button', { name: 'Close chat' }).click();
  await shop.goto(`/store/gondho-ghor/products/${products[0].slug}`);
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await shop
    .getByRole('dialog', { name: 'Your cart' })
    .getByRole('link', { name: 'Check out' })
    .click();
  await expect(shop.getByTestId('checkout-total')).toHaveText('৳1,910');
  await expect(shop.getByRole('button', { name: 'Open chat' })).toHaveCount(0);
  await checkOut(shop, {
    name: 'Test Buyer',
    phone: '01711-000999',
    line: 'House 3, Road 9, Mirpur',
  });
  await expect(shop.getByRole('heading', { name: /Thank you, Test Buyer/ })).toBeVisible();
  checkShop();
  await context.close();
});

test('an assistant answer shows a real product and adds to the cart only when pressed', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const business = await createBusinessViaApi(page.request, 'Shurovi');
  const base = `/businesses/${business.id}`;
  await api(
    page.request,
    'PUT',
    `${base}/storefront`,
    {
      slug: 'shurovi',
      look: 'editorial',
      accentColor: '#2f5d50',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '60', eta: '1 to 2 days' }],
      aiChatEnabled: true,
    },
    200,
  );
  await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  const { product } = await api(
    page.request,
    'POST',
    `${base}/products`,
    { name: 'হালকা সুগন্ধি আতর', sku: 'SH-ATTAR', price: '1850', stockQty: 8 },
    201,
  );
  const { product: shown } = await api(
    page.request,
    'PATCH',
    `${base}/storefront/products/${product.id}`,
    { visible: true },
    200,
  );

  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const shop = await context.newPage();
  const checkShop = guardConsole(shop);
  const card = {
    slug: shown.slug,
    name: 'হালকা সুগন্ধি আতর',
    category: null,
    price: '1850.00',
    currency: 'BDT',
    inStock: true,
    image: null,
  };
  const at = new Date().toISOString();
  await shop.route('**/api/v1/storefronts/shurovi/chat', (route) =>
    route.fulfill({ json: { chat: null, assistant: true, messages: [] } }),
  );
  await shop.route('**/api/v1/storefronts/shurovi/chat/messages', async (route) => {
    const body = route.request().postDataJSON();
    await route.fulfill({
      status: 201,
      json: {
        token: 'f'.repeat(43),
        chat: { status: 'ai', assistant: true, remaining: 39 },
        messages: [
          {
            id: '101',
            author: 'customer',
            text: body.text,
            createdAt: at,
            products: [],
            cartProposal: null,
            suggestHandoff: false,
          },
          {
            id: '102',
            author: 'ai',
            text: '৳২,০০০ এর মধ্যে আমাদের হালকা সুগন্ধি আতর আছে, দাম ৳১,৮৫০। চাইলে কার্টে যোগ করতে পারেন।',
            createdAt: at,
            products: [card],
            cartProposal: { slug: shown.slug, quantity: 1 },
            suggestHandoff: false,
          },
        ],
      },
    });
  });

  await shop.goto('/store/shurovi');
  await expect(shop.getByRole('button', { name: 'Cart, 0 items' })).toBeVisible();
  await shop.getByRole('button', { name: 'Open chat' }).click();
  const panel = shop.getByRole('dialog', { name: 'Shurovi' });
  await expect(panel.getByText('AI shopping assistant')).toBeVisible();
  await expect(panel.getByText(/Answers come from an AI assistant/)).toBeVisible();
  await captureAll(shop, 'chat-empty');
  await panel.getByRole('textbox', { name: 'Your message' }).fill(QUESTION);
  await panel.getByRole('button', { name: 'Send message' }).click();
  const link = panel.getByRole('link', { name: /হালকা সুগন্ধি আতর/ });
  await expect(link).toHaveAttribute('href', `/store/shurovi/products/${shown.slug}`);
  await expect(link).toContainText('৳1,850');
  await expect(shop.getByRole('button', { name: 'Cart, 0 items' })).toBeVisible();
  await captureAll(shop, 'chat-answer');

  await panel.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await expect(panel.getByText('Added')).toBeVisible();
  await expect(shop.getByRole('button', { name: 'Cart, 1 item' })).toBeVisible();
  await link.click();
  await expect(shop).toHaveURL(new RegExp(`/store/shurovi/products/${shown.slug}$`));
  checkShop();
  await context.close();
});
