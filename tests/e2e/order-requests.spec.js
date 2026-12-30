import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parseDatabaseUrl } from '../../backend/src/config/database.js';
import { createDatabasePool } from '../../backend/src/db/pool.js';
import { assertSafeTestDatabase } from '../../backend/src/db/testDatabaseGuard.js';
import { AUTH_STATE, E2E_MAIL_DIR, SECOND_OWNER_STATE } from '../../playwright.config.js';
import {
  audit,
  E2E_PASSWORD,
  GUEST,
  continueToReview,
  createBusinessViaApi,
  fillShipping,
  guardConsole,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Commerce 2.2 E07 and the pack's demo: one store promoted by two Pages sells a shirt (৳1,000) and
// a perfume of the owner's second business (৳1,500). A signed-in shopper pays once, ৳2,580, asks
// to return the shirt, and later to cancel another order. The owner answers, records the money by
// hand and sees matching totals. Another owner sees nothing. Synthetic people, no provider.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e07';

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

/** Two linked Pages. Linking one for real needs Meta, so the finished rows are written here. */
async function seedPages(shopId, sourceId) {
  const { config } = parseDatabaseUrl(process.env, 'TEST_DATABASE_URL');
  assertSafeTestDatabase(config, parseDatabaseUrl(process.env, 'DATABASE_URL').config);
  const pool = createDatabasePool(config);
  try {
    for (const [businessId, name, ref] of [
      [shopId, 'Noksha Page', 'noksha'],
      [sourceId, 'Elora Page', 'elora'],
    ]) {
      const [channel] = await pool.execute(
        `INSERT INTO channels (business_id, platform, external_account_id, display_name,
            token_ciphertext, token_nonce, token_auth_tag)
         VALUES (?, 'facebook_messenger', ?, ?, ?, ?, ?) RETURNING id`,
        [businessId, `9${businessId}`, name, Buffer.from('x'), Buffer.alloc(12), Buffer.alloc(16)],
      );
      await pool.execute(
        `INSERT INTO store_page_links (store_business_id, channel_business_id, channel_id, ref_slug,
            linked_by_user_id, rights_verified_at, rights_expires_at)
         SELECT ?, ?, ?, ?, user_id, clock_timestamp(), clock_timestamp() + INTERVAL '30 days'
           FROM business_members WHERE business_id = ? AND role = 'owner'`,
        [shopId, businessId, channel.insertId, ref, shopId],
      );
    }
  } finally {
    await pool.end();
  }
}

/** Subjects of the emails written to the local outbox for one address. */
async function mailsTo(address) {
  const found = [];
  for (const file of (await readdir(E2E_MAIL_DIR)).filter((f) => f.endsWith('.eml')).sort()) {
    const raw = await readFile(join(E2E_MAIL_DIR, file), 'utf8');
    if (!raw.includes(`\r\nTo: ${address}\r\n`)) continue;
    const encoded = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(raw)?.[1] ?? '';
    found.push({ subject: Buffer.from(encoded, 'base64').toString('utf8'), raw });
  }
  return found;
}

const stockOf = async (request, businessId, productId) => {
  const { items } = await (await request.get(`/api/v1/businesses/${businessId}/inventory`)).json();
  return items.find((i) => i.product.id === productId).stockQty;
};

test('a shopper returns part of an order and asks to cancel another; the owner answers', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { request } = page;
  const shop = await createBusinessViaApi(request, 'Noksha (demo)');
  const source = await createBusinessViaApi(request, 'Elora (demo)');
  const own = (path) => `/businesses/${shop.id}${path}`;
  const slug = `e07-${shop.id}`;
  const { product: shirt } = await api(request, 'POST', own('/products'), {
    name: 'Black Shirt',
    sku: `SHIRT-${shop.id}`,
    category: 'Shirts',
    price: '1000',
    cost: '400',
    stockQty: 5,
  });
  const { product: perfume } = await api(request, 'POST', `/businesses/${source.id}/products`, {
    name: 'Rose Attar 50 ml',
    sku: `ATTAR-${source.id}`,
    category: 'Perfume',
    price: '1500',
    cost: '700',
    stockQty: 4,
  });
  await api(request, 'PUT', own('/storefront'), {
    slug,
    displayName: 'Noksha (demo)',
    accentColor: '#2f5d50',
    deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1 to 2 days' }],
    aiChatEnabled: false,
    returnWindowDays: 14,
  });
  await api(request, 'PATCH', own('/storefront/status'), { status: 'published' });
  await api(request, 'PATCH', own(`/storefront/products/${shirt.id}`), { visible: true });
  await api(request, 'POST', own('/storefront/listings'), {
    sourceBusinessId: source.id,
    productIds: [perfume.id],
  });
  const { items: listings } = await api(request, 'GET', own('/storefront/listings'));
  const shared = listings.find((l) => l.sku === `ATTAR-${source.id}`);
  await api(request, 'PATCH', own(`/storefront/listings/${shared.id}`), { published: true });
  await seedPages(shop.id, source.id);

  // The shopper arrives from the Noksha Page, signs up and confirms the email.
  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const buyer = await context.newPage();
  const checkBuyer = guardConsole(buyer);
  const email = uniqueEmail('e07.buyer');
  await buyer.goto(`/store/${slug}?ref=noksha`);
  await expect(buyer.getByRole('contentinfo')).toBeVisible();
  await api(context.request, 'POST', `/storefronts/${slug}/account/register`, {
    name: 'Nusrat Jahan',
    email,
    password: E2E_PASSWORD,
  });
  let confirm;
  await expect
    .poll(async () => {
      confirm = /https?:\/\/\S+token=[A-Za-z0-9_-]{43}/.exec((await mailsTo(email))[0]?.raw)?.[0];
      return Boolean(confirm);
    })
    .toBe(true);
  await buyer.goto(confirm);
  await expect(buyer.getByRole('heading', { name: 'Your email is confirmed' })).toBeVisible();

  const addToCart = async (name) => {
    await buyer.goto(`/store/${slug}/products`);
    await buyer.getByRole('link', { name }).first().click();
    await buyer.getByRole('button', { name: 'Add to cart', exact: true }).first().click();
  };
  const checkOutCart = async (total) => {
    await buyer.goto(`/store/${slug}/checkout`);
    await fillShipping(buyer, {
      name: 'Nusrat Jahan',
      phone: '01711-000333',
      line: 'House 12, Road 5, Dhanmondi',
    });
    await continueToReview(buyer);
    await buyer.getByRole('button', { name: `Place order · ${total}` }).click();
    await expect(buyer.getByRole('heading', { name: /Thank you/ })).toBeVisible();
    return (await buyer.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();
  };
  await addToCart(/Black Shirt/);
  await addToCart(/Rose Attar/);
  const first = await checkOutCart('৳2,580');
  expect(await stockOf(request, shop.id, shirt.id)).toBe(4);
  expect(await stockOf(request, source.id, perfume.id)).toBe(3);

  // Delivered and paid, recorded by hand.
  const checkOwner = guardConsole(page);
  const openOrder = async (number) => {
    await page.goto(`/app/${shop.id}/orders`);
    await page.getByRole('button', { name: `View order ${number}` }).click();
    return page.getByRole('dialog', { name: `Order ${number}` });
  };
  let dialog = await openOrder(first);
  for (const [step, done] of [
    ['Confirm order', 'Order confirmed'],
    ['Mark packed', 'Marked packed'],
    ['Mark shipped', 'Marked shipped'],
    ['Mark delivered', 'Marked delivered'],
  ]) {
    await dialog.getByRole('button', { name: step, exact: true }).click();
    await expect(dialog.getByText(done, { exact: true })).toBeVisible();
  }
  await dialog.getByRole('button', { name: 'Record payment received' }).click();
  await dialog.getByRole('button', { name: 'Record payment received' }).click();
  await expect(dialog.getByText('Payment recorded as received')).toBeVisible();

  // The customer asks to return the shirt only.
  await buyer.goto(`/store/${slug}/account/orders/${first}`);
  await buyer.getByRole('button', { name: 'Return items' }).click();
  const form = buyer.getByRole('form', { name: 'Return items' });
  await form.getByRole('button', { name: 'Send request' }).click();
  await expect(form.getByRole('alert')).toHaveText('Choose at least one item to return.');
  await form.getByLabel('How many of Black Shirt').selectOption('1');
  await form.getByLabel('Reason').selectOption({ label: 'The size or fit is wrong' });
  await form.getByLabel(/Message to the store/).fill('Too tight at the shoulders.');
  await capture(buyer, 'return-form');
  await form.getByRole('button', { name: 'Send request' }).click();
  await expect(buyer.getByText('Waiting for the store')).toBeVisible();
  expect(await stockOf(request, shop.id, shirt.id)).toBe(4);

  // The owner sees it, agrees, and records the shirt when it arrives.
  await page.goto(`/app/${shop.id}/orders`);
  await expect(page.getByText('1 cancellation or return request needs you.')).toBeVisible();
  await capture(page, 'orders-request');
  await page.getByRole('button', { name: 'Show the order' }).click();
  await page.getByRole('button', { name: `View order ${first}` }).click();
  dialog = page.getByRole('dialog', { name: `Order ${first}` });
  await expect(dialog.getByText('“Too tight at the shoulders.”')).toBeVisible();
  await capture(page, 'admin-request');
  await dialog.getByRole('button', { name: 'Approve return' }).click();
  await dialog.getByLabel(/Message to the customer/).fill('Give it to our rider on Sunday.');
  await dialog.getByRole('button', { name: 'Approve return' }).click();
  await expect(dialog.getByText('Waiting for the items')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Record returned items' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Record items received' }).click();
  await dialog.getByRole('button', { name: 'Record items received' }).click();
  await expect(dialog.getByText('Items returned, back in stock')).toBeVisible();
  expect(await stockOf(request, shop.id, shirt.id)).toBe(5);
  expect(await stockOf(request, source.id, perfume.id)).toBe(3);

  // The money is its own record.
  await dialog.getByRole('button', { name: 'Record a part refund' }).click();
  await dialog.getByLabel('Amount given back').fill('1000');
  await dialog.getByLabel(/Reference/).fill('Cash to the customer');
  await dialog.getByRole('button', { name: 'Save part refund' }).click();
  await expect(dialog.getByText('Part refund recorded: ৳1,000')).toBeVisible();
  await capture(page, 'admin-refund');

  await buyer.reload();
  await expect(buyer.getByText('Items received', { exact: true })).toBeVisible();
  await expect(buyer.getByText(/Give it to our rider on Sunday/)).toBeVisible();
  await expect(buyer.getByText('Given back, as recorded by the store')).toBeVisible();
  await capture(buyer, 'account-order');

  // The printed page is the receipt alone.
  await buyer.emulateMedia({ media: 'print' });
  await expect(buyer.getByRole('banner')).toBeHidden();
  await expect(buyer.getByRole('contentinfo')).toBeHidden();
  await expect(buyer.getByRole('button', { name: 'Print receipt' })).toBeHidden();
  await expect(buyer.getByText('৳2,580')).toBeVisible();
  await buyer.setViewportSize({ width: 794, height: 1123 });
  await buyer.screenshot({ path: `${SHOTS}/receipt-print.png`, fullPage: true });
  await buyer.emulateMedia({ media: 'screen' });
  await buyer.setViewportSize({ width: 1440, height: 900 });

  // Order again uses today's price and a new quote.
  await api(request, 'PATCH', own(`/products/${shirt.id}`), { price: '1100' });
  await buyer.getByRole('button', { name: 'Order again' }).click();
  await expect(buyer.getByText(/Added to your cart at today's prices/)).toBeVisible();
  const second = await checkOutCart('৳2,680');
  await buyer.goto(`/store/${slug}/account/orders/${second}`);
  await buyer.getByRole('button', { name: 'Ask to cancel' }).click();
  await buyer.getByLabel('Reason').selectOption({ label: 'I ordered by mistake' });
  await buyer.getByRole('button', { name: 'Send request' }).click();
  await expect(buyer.getByText('Waiting for the store')).toBeVisible();

  dialog = await openOrder(second);
  await dialog.getByRole('button', { name: 'Approve and cancel order' }).click();
  await dialog.getByRole('button', { name: 'Approve and cancel order' }).click();
  await expect(dialog.getByText('Order cancelled, items back in stock')).toBeVisible();
  expect(await stockOf(request, shop.id, shirt.id)).toBe(5);
  await buyer.reload();
  await expect(buyer.getByText('This order was cancelled. Nothing is due.')).toBeVisible();

  // Filters and totals agree: ৳2,580 paid less ৳1,000 given back.
  await page.goto(`/app/${shop.id}/orders`);
  await page.getByText('More filters').click();
  await page.getByLabel('Page the shopper came from').selectOption({ label: 'Noksha Page' });
  await expect(page.getByText(/orders from the Page Noksha Page/)).toBeVisible();
  await page.getByLabel('Product category').selectOption('Perfume');
  await page.getByLabel('Fulfillment').selectOption('shared');
  await expect(page.getByRole('row', { name: new RegExp(first) })).toBeVisible();
  await capture(page, 'orders-filters');
  await page.getByLabel('Page the shopper came from').selectOption({ label: 'Elora Page' });
  await expect(page.getByText('No orders match these filters')).toBeVisible();
  const report = await api(request, 'GET', own('/analytics'));
  expect(report.totals.paidRevenue).toBe('1580.00');
  expect(report.totals.refunded.value).toBe('1000.00');

  // Emails: one per event, to the confirmed address.
  await expect
    .poll(async () => (await mailsTo(email)).filter((m) => m.subject.includes(second)).length)
    .toBe(2);
  const about = (await mailsTo(email)).filter((m) => m.subject.includes(first));
  expect(about.map((m) => m.subject.split(first)[1].trim()).sort()).toEqual(
    [
      'was placed',
      'is confirmed',
      'is on its way',
      'was delivered',
      'return request was approved',
      'return was received',
      'has a refund recorded',
    ].sort(),
  );
  await buyer.goto(`/store/${slug}/account/profile`);
  await buyer.getByLabel(/Order placed, confirmed/).uncheck();
  await expect(buyer.getByLabel(/Order placed, confirmed/)).not.toBeChecked();
  await buyer.reload();
  await expect(buyer.getByLabel(/Order placed, confirmed/)).not.toBeChecked();
  await capture(buyer, 'email-choices');

  // The store's return window, and the activity log.
  await page.goto(`/app/${shop.id}/storefront`);
  await expect(page.getByLabel('Return requests')).toHaveValue('14');
  await capture(page, 'store-settings');
  const { items: activity } = await api(request, 'GET', own('/audit'));
  expect(activity.map((a) => a.action)).toEqual(
    expect.arrayContaining([
      'order.request_created',
      'order.request_decided',
      'order.items_returned',
      'order.refund_recorded',
    ]),
  );

  // An unrelated owner gets nothing.
  const other = await browser.newContext({ storageState: AUTH_STATE });
  for (const path of ['/orders', '/order-filters', '/audit'])
    expect((await other.request.get(`/api/v1${own(path)}`)).status()).toBe(404);
  await other.close();
  checkBuyer();
  checkOwner();
  await context.close();
});
