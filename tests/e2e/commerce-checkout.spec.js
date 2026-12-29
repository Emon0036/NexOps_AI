import { expect, test } from '@playwright/test';
import {
  audit,
  GUEST,
  continueToReview,
  createBusinessViaApi,
  fillShipping,
  guardConsole,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Commerce 2.2 E03: one owner's store sells its own shirt and a perfume stocked by the owner's
// second business. A guest pays once, on delivery, for both; the owner and the supplying business
// each see what they may. Then the store asks for accounts, and a customer keeps an order
// history that outlives the store. Real API, isolated test database, synthetic people.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SHOTS = 'screenshots/commerce22-e03';

test.use({ reducedMotion: 'reduce', actionTimeout: 10_000 });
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

async function dismissToasts(page) {
  const buttons = page.getByRole('button', { name: 'Dismiss notification' });
  while ((await buttons.count()) > 0) await buttons.first().click();
}

const settings = (slug, over = {}) => ({
  slug,
  displayName: 'Noksha Shop',
  accentColor: '#2f5d50',
  freeDeliveryMin: '5000',
  deliveryOptions: [
    { kind: 'standard', label: 'Standard delivery', fee: '80', eta: '2 to 4 days' },
    { kind: 'express', label: 'Express delivery', fee: '150', eta: 'Next day' },
    { kind: 'pickup', label: 'Store pickup', fee: '0', eta: 'Ready in 2 hours' },
  ],
  aiChatEnabled: false,
  ...over,
});

/** A published store selling its own shirt (৳1,250). */
async function openStore(request, label) {
  const shop = await createBusinessViaApi(request, `${label} Shop`);
  const own = (path) => `/businesses/${shop.id}${path}`;
  const { product } = await api(request, 'POST', own('/products'), {
    name: 'Cotton Kurti',
    sku: `KURTI-${shop.id}`,
    category: 'Kurti',
    price: '1250',
    stockQty: 5,
  });
  const slug = `e03-${shop.id}`;
  await api(request, 'PUT', own('/storefront'), settings(slug));
  await api(request, 'PATCH', own('/storefront/status'), { status: 'published' });
  await api(request, 'PATCH', own(`/storefront/products/${product.id}`), { visible: true });
  return { shop, slug, own, product };
}

/** The same owner's second business supplies a perfume (৳900) to the store. */
async function addSupplier(request, { shop, own }, label) {
  const source = await createBusinessViaApi(request, `${label} Perfumes`);
  const { product: perfume } = await api(request, 'POST', `/businesses/${source.id}/products`, {
    name: 'Rose Attar',
    sku: `ATTAR-${source.id}`,
    category: 'Perfume',
    price: '900',
    stockQty: 4,
  });
  await api(request, 'POST', own('/storefront/listings'), {
    sourceBusinessId: source.id,
    productIds: [perfume.id],
  });
  const { items } = await (
    await request.get(`/api/v1/businesses/${shop.id}/storefront/listings`)
  ).json();
  await api(request, 'PATCH', own(`/storefront/listings/${items[0].id}`), { published: true });
  return { source, perfume };
}

const stockOf = async (request, businessId, productId) => {
  const { items } = await (await request.get(`/api/v1/businesses/${businessId}/inventory`)).json();
  return items.find((i) => i.product.id === productId).stockQty;
};

test('a guest orders from two businesses in four steps; each business sees its part', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const store = await openStore(page.request, 'Noksha');
  const { shop, slug, own, product } = store;
  const { source, perfume } = await addSupplier(page.request, store, 'Noksha');

  // The owner writes and activates a code in the dashboard.
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('tab', { name: 'Promotions' }).click();
  await page.getByRole('button', { name: 'New promotion' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Eid offer');
  await page.getByLabel('Coupon code').first().fill('EID10');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await page.getByRole('button', { name: 'Activate Eid offer' }).click();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();

  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const guest = await context.newPage();
  const checkConsole = guardConsole(guest);
  for (const name of ['Cotton Kurti', 'Rose Attar']) {
    await guest.goto(`/store/${slug}/products`);
    await guest
      .getByRole('link', { name: new RegExp(name) })
      .first()
      .click();
    await expect(guest.getByRole('heading', { level: 1, name })).toBeVisible();
    await guest.getByRole('button', { name: 'Add to cart', exact: true }).click();
    await guest.keyboard.press('Escape');
  }

  // Buy now is a separate basket: the cart keeps its two lines.
  await guest.getByRole('link', { name: 'Buy now' }).click();
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳980');
  await expect(guest.getByRole('button', { name: 'Cart, 2 items' })).toBeVisible();

  await guest.goto(`/store/${slug}/checkout`);
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳2,230');
  await fillShipping(guest, {
    name: 'Nusrat Jahan',
    phone: '01711-000111',
    line: 'House 12, Road 5, Dhanmondi',
  });
  await capture(guest, 'step-1-shipping');
  await guest.getByRole('button', { name: 'Continue to delivery' }).click();
  await guest.getByRole('radio', { name: /Express/ }).check();
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳2,300');
  await guest.getByRole('radio', { name: /Store pickup/ }).check();
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳2,150');
  await guest.getByRole('radio', { name: /Standard/ }).check();
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳2,230');
  await capture(guest, 'step-2-delivery');
  await guest.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(guest.getByText('Pay in cash when your order arrives.')).toBeVisible();
  await capture(guest, 'step-3-payment');

  // The browser's Back goes back one step and keeps what was typed.
  await guest.goBack();
  await expect(guest.getByRole('heading', { name: 'Delivery method' })).toBeVisible();
  await guest.goBack();
  await expect(guest.getByLabel('Full name')).toHaveValue('Nusrat Jahan');
  await continueToReview(guest);

  await guest.getByLabel('Discount code').fill('nope');
  await guest.getByRole('button', { name: 'Apply code' }).click();
  await expect(guest.getByText("We don't recognise that code.")).toBeVisible();
  await guest.getByLabel('Discount code').fill('eid10');
  await guest.getByRole('button', { name: 'Apply code' }).click();
  // 10% of ৳2,150 is ৳215; delivery is not discounted.
  await expect(guest.getByTestId('checkout-total')).toHaveText('৳2,015');
  await capture(guest, 'step-4-review');
  await guest.getByRole('button', { name: 'Place order · ৳2,015' }).click();
  await expect(guest.getByRole('heading', { name: 'Thank you, Nusrat Jahan' })).toBeVisible();
  await expect(guest.getByText('Eid offer (EID10)')).toBeVisible();
  await expect(guest.getByRole('link', { name: 'View my orders' })).toHaveCount(0);
  await capture(guest, 'confirmation');
  const orderNumber = (await guest.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();
  checkConsole();
  await context.close();

  // One decrement in each business that holds the stock.
  expect(await stockOf(page.request, shop.id, product.id)).toBe(4);
  expect(await stockOf(page.request, source.id, perfume.id)).toBe(3);

  // The supplying business packs its line and sees no buyer and no money.
  await page.goto(`/app/${source.id}/orders`);
  await page.getByRole('tab', { name: 'For other stores' }).click();
  const supplied = page.getByRole('row', { name: new RegExp(orderNumber) });
  await expect(supplied).toContainText('Rose Attar');
  await expect(page.getByText(/Nusrat|Dhanmondi|2,015/)).toHaveCount(0);
  await capture(page, 'admin-supplied');
  await supplied.getByRole('button', { name: /Mark packed/ }).click();
  await expect(supplied.getByRole('button', { name: /Mark not packed/ })).toBeVisible();

  // The selling store owns the whole order: one total, one delivery fee.
  await page.goto(`/app/${shop.id}/orders`);
  await page.getByRole('button', { name: `View order ${orderNumber}` }).click();
  const dialog = page.getByRole('dialog', { name: `Order ${orderNumber}` });
  await expect(dialog.getByText('Stock from Noksha Perfumes, packed')).toBeVisible();
  await expect(dialog.getByText('Guest checkout')).toBeVisible();
  await expect(dialog.getByText('৳2,015')).toBeVisible();
  for (const action of ['Confirm order', 'Mark packed', 'Mark shipped', 'Mark delivered'])
    await dialog.getByRole('button', { name: action }).click();
  await dismissToasts(page);
  await dialog.getByRole('button', { name: 'Record returned items' }).click();
  await dialog.getByLabel('Returned units of Rose Attar').fill('1');
  await dialog.getByRole('button', { name: 'Save return' }).click();
  await expect(dialog.getByText('Items returned, back in stock')).toBeVisible();
  await dismissToasts(page);
  await capture(page, 'admin-order');
  // The returned unit went back to the business it came from, once.
  expect(await stockOf(page.request, source.id, perfume.id)).toBe(4);
  expect(await stockOf(page.request, shop.id, product.id)).toBe(4);

  // The owner's checkout settings, and the uses of the code.
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('tab', { name: 'Promotions' }).click();
  await expect(page.getByText(/Code EID10\. Used 1 time\./)).toBeVisible();
  await capture(page, 'admin-promotions');
  const saved = await (await page.request.get(`/api/v1${own('/storefront')}`)).json();
  expect(saved.storefront.guestCheckout).toBe(true);
});

test('an account-only store keeps the customer history, also after it closes', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { shop, slug, own } = await openStore(page.request, 'Kantha');

  // Guest checkout is turned off in the settings; delivery types survive the save.
  await page.goto(`/app/${shop.id}/storefront`);
  await page.getByRole('switch', { name: 'Allow guest checkout' }).click();
  await capture(page, 'admin-settings');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Store settings saved')).toBeVisible();

  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const buyer = await context.newPage();
  const checkConsole = guardConsole(buyer, {
    allow: [{ status: 404, path: `/storefronts/${slug}` }],
  });
  await buyer.goto(`/store/${slug}/products`);
  await buyer
    .getByRole('link', { name: /Cotton Kurti/ })
    .first()
    .click();
  await buyer.getByRole('link', { name: 'Buy now' }).click();
  await expect(buyer.getByRole('heading', { name: 'Sign in to check out' })).toBeVisible();
  await capture(buyer, 'sign-in-required');
  await buyer.getByRole('link', { name: 'Create an account' }).click();
  const email = uniqueEmail('e03.buyer');
  await buyer.getByLabel('Full name').fill('Farhana Akter');
  await buyer.getByLabel('Email').fill(email);
  await buyer.getByLabel('Password', { exact: true }).fill('shopper horse battery 1');
  await buyer.getByRole('button', { name: 'Create account' }).click();

  // Back at the same purchase, with the account's details filled in.
  await expect(buyer).toHaveURL(/checkout\?buy=/);
  await expect(buyer.getByLabel('Full name')).toHaveValue('Farhana Akter');
  await fillShipping(buyer, {
    name: 'Farhana Akter',
    phone: '01711-000222',
    line: 'Flat 4, Road 9, Mirpur',
  });
  await buyer.getByLabel('Save this address to my account').check();
  await buyer.getByRole('button', { name: 'Continue to delivery' }).click();
  await buyer.getByRole('radio', { name: /Store pickup/ }).check();
  await buyer.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(buyer.getByText('Pay in cash when you collect your order.')).toBeVisible();
  await buyer.getByRole('button', { name: 'Review order' }).click();
  await buyer.getByRole('button', { name: 'Place order · ৳1,250' }).click();
  await expect(buyer.getByRole('heading', { name: 'Thank you, Farhana Akter' })).toBeVisible();
  const orderNumber = (await buyer.getByText(/^NX-[0-9A-F]{16}$/).textContent()).trim();

  await buyer.getByRole('link', { name: 'View my orders' }).click();
  await expect(buyer.getByRole('link', { name: new RegExp(orderNumber) })).toBeVisible();
  await capture(buyer, 'account-orders');
  await buyer.getByRole('link', { name: new RegExp(orderNumber) }).click();
  await expect(buyer.getByText('Flat 4, Road 9, Mirpur')).toBeVisible();
  await capture(buyer, 'account-order');

  // The next order can start from the address saved with consent.
  await buyer.goto(`/store/${slug}/products`);
  await buyer
    .getByRole('link', { name: /Cotton Kurti/ })
    .first()
    .click();
  await buyer.getByRole('link', { name: 'Buy now' }).click();
  await buyer.getByRole('radio', { name: /Flat 4, Road 9, Mirpur/ }).check();
  await expect(buyer.getByLabel('City')).toHaveValue('Dhaka');
  await capture(buyer, 'saved-address');

  // The store closes. The order stays readable; the shop does not.
  await api(page.request, 'PATCH', own('/storefront/status'), { status: 'draft' });
  await buyer.goto(`/store/${slug}/account/orders/${orderNumber}`);
  await expect(buyer.getByText(/This store is closed at the moment/)).toBeVisible();
  await expect(buyer.getByText('Flat 4, Road 9, Mirpur')).toBeVisible();
  await capture(buyer, 'closed-store-order');
  await buyer.getByRole('button', { name: 'Sign out' }).click();
  await expect(buyer.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(buyer.getByText(orderNumber)).toHaveCount(0);
  await buyer.getByLabel('Email').fill(email);
  await buyer.getByLabel('Password', { exact: true }).fill('shopper horse battery 1');
  await buyer.getByRole('button', { name: 'Sign in' }).click();
  await expect(buyer.getByText('Flat 4, Road 9, Mirpur')).toBeVisible();
  await buyer.goto(`/store/${slug}`);
  await expect(buyer.getByRole('heading', { name: "This store isn't available" })).toBeVisible();
  checkConsole();
  await context.close();
});
