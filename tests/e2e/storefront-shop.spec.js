import { expect, test } from '@playwright/test';
import { makePng } from '../../backend/tests/fixtures/images.js';
import { audit, GUEST, createBusinessViaApi, guardConsole, waitForApiBudget } from './helpers.js';

// Commerce E02: a shopper browses two published brands (Elora, editorial; Noksha, modern),
// filters and searches, opens products, uses Back, and fills a cart per store. Owners set the
// stores up through the API. Captures at the contract widths, reduced motion. Synthetic data.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const LONG_BANGLA =
  'জামদানি শাড়ি, হাতে বোনা ঢাকাই সুতির লাল পাড় উৎসবের শাড়ি, ব্লাউজ পিস সহ বিশেষ সংস্করণ';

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
  return res.json();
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

/** Creates a published store with products; `photo` adds one generated image per product. */
async function openStore(request, { name, slug, look, accent, hero, products }) {
  const business = await createBusinessViaApi(request, name);
  const base = `/businesses/${business.id}`;
  const heroMediaId = hero ? await upload(request, business.id, hero) : null;
  await api(
    request,
    'PUT',
    `${base}/storefront`,
    {
      slug,
      look,
      accentColor: accent,
      tagline: `${name}, made in Bangladesh`,
      heroMediaId,
      contactEmail: `hello@${slug}.example.test`,
      contactPhone: '+880 1700 000000',
      shippingPolicy: 'Orders leave our studio within two working days.',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '60', eta: '1 to 2 days' }],
      aiChatEnabled: false,
    },
    200,
  );
  await api(request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  for (const product of products) {
    const { product: created } = await api(
      request,
      'POST',
      `${base}/products`,
      {
        name: product.name,
        sku: product.sku,
        category: product.category,
        price: product.price,
        stockQty: product.stockQty,
        description: product.description,
      },
      201,
    );
    const images = product.photo
      ? [{ mediaId: await upload(request, business.id, product.photo), alt: product.name }]
      : [];
    await api(
      request,
      'PATCH',
      `${base}/storefront/products/${created.id}`,
      { visible: true, images },
      200,
    );
  }
}

async function expectNoHorizontalOverflow(page, width) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    const width = globalThis.document.documentElement.clientWidth;
    const offenders = [...globalThis.document.querySelectorAll('body *')]
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          cls: String(element.className).slice(0, 80),
          text: (element.textContent || '').trim().slice(0, 40),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
        };
      })
      .filter((item) => item.right > width + 1 || item.left < -1)
      .slice(0, 8);
    return { amount: root.scrollWidth - root.clientWidth, offenders };
  });
  expect(
    overflow.amount,
    `horizontal overflow at ${width}px: ${JSON.stringify(overflow.offenders)}`,
  ).toBeLessThanOrEqual(0);
}

async function captureAll(page, name) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await expectNoHorizontalOverflow(page, width);
    await page.screenshot({
      path: `screenshots/commerce22-e02/${name}-${width}.png`,
      fullPage: true,
    });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('shopper browses two brands and keeps a separate cart in each', async ({ page, browser }) => {
  test.setTimeout(240_000);
  // Wide hero with a centred mark: the captures show whether each crop keeps it in view.
  await openStore(page.request, {
    name: 'Elora Atelier',
    slug: 'elora-atelier',
    look: 'editorial',
    accent: '#7a2e3a',
    hero: makePng({
      width: 1600,
      height: 1000,
      rgb: [214, 196, 178],
      mark: { rgb: [122, 46, 58] },
    }),
    products: [
      {
        name: 'Rose Kurti',
        sku: 'ELA-ROSE',
        category: 'Kurti',
        price: '1850',
        stockQty: 6,
        description: 'Soft cotton voile.\nHand-finished hem.',
        photo: makePng({
          width: 800,
          height: 1000,
          rgb: [226, 190, 190],
          mark: { rgb: [150, 60, 70] },
        }),
      },
      {
        name: LONG_BANGLA,
        sku: 'ELA-JAM',
        category: 'Saree',
        price: '6400',
        stockQty: 0,
        photo: makePng({
          width: 800,
          height: 1000,
          rgb: [180, 40, 50],
          mark: { rgb: [240, 220, 180] },
        }),
      },
      // No photo: the store shows a quiet placeholder.
      { name: 'Mint Kurti', sku: 'ELA-MINT', category: 'Kurti', price: '1600', stockQty: 3 },
    ],
  });
  await openStore(page.request, {
    name: 'Noksha Home',
    slug: 'noksha',
    look: 'modern',
    accent: '#1f5f8b',
    hero: makePng({
      width: 1200,
      height: 1200,
      rgb: [205, 214, 220],
      mark: { rgb: [31, 95, 139] },
    }),
    products: [
      {
        name: 'Clay Vase',
        sku: 'NKS-VASE',
        category: 'Decor',
        price: '950',
        stockQty: 4,
        photo: makePng({
          width: 900,
          height: 900,
          rgb: [196, 120, 80],
          mark: { rgb: [90, 50, 30] },
        }),
      },
      { name: 'Jute Basket', sku: 'NKS-JUTE', category: 'Storage', price: '700', stockQty: 8 },
    ],
  });

  // The shopper is a signed-out visitor in their own browser.
  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const shop = await context.newPage();
  const checkConsole = guardConsole(shop);

  await shop.goto('/store/elora-atelier');
  await expect(shop.getByRole('heading', { level: 1, name: 'Elora Atelier' })).toBeVisible();
  await expect(shop.locator('.store')).toHaveAttribute('data-look', 'editorial');
  await expect(shop).toHaveTitle('Elora Atelier');
  await expect(shop.getByRole('list', { name: 'New in' }).getByRole('listitem')).toHaveCount(3);
  await captureAll(shop, 'elora-home');

  // Catalog: category, sort and search live in the URL.
  await shop.getByRole('link', { name: 'Shop all products' }).click();
  await expect(shop.getByText('3 products')).toBeVisible();
  await shop
    .getByRole('navigation', { name: 'Categories' })
    .getByRole('link', { name: 'Kurti' })
    .click();
  await expect(shop.getByRole('heading', { level: 1, name: 'Kurti' })).toBeVisible();
  await expect(shop.getByText('2 products')).toBeVisible();
  // The products scroll in their own pane; the filters and the page stay where they are.
  await shop.setViewportSize({ width: 1280, height: 600 });
  const filters = shop.getByRole('complementary', { name: 'Filters' });
  const before = await filters.boundingBox();
  const pane = shop.locator('.n-results');
  await pane.hover();
  await shop.mouse.wheel(0, 120);
  await expect.poll(() => pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await filters.boundingBox()).toEqual(before);
  await expect(shop.getByRole('contentinfo')).not.toBeInViewport();
  await shop.setViewportSize({ width: 1440, height: 900 });
  await shop.getByLabel('Sort by').selectOption('price_asc');
  await expect(shop).toHaveURL(/category=Kurti&sort=price_asc/);
  const names = shop.getByRole('list', { name: 'Kurti' }).getByRole('heading', { level: 3 });
  await expect(names).toHaveText(['Mint Kurti', 'Rose Kurti']);
  await shop.getByRole('link', { name: 'Clear filters' }).click();
  await expect(shop.getByText('3 products')).toBeVisible();
  // Back returns to the filtered view exactly as it was.
  await shop.goBack();
  await expect(shop.getByRole('heading', { level: 1, name: 'Kurti' })).toBeVisible();
  await expect(names).toHaveText(['Mint Kurti', 'Rose Kurti']);
  await shop.getByRole('link', { name: 'Clear filters' }).click();
  await captureAll(shop, 'elora-catalog');

  await shop.getByRole('searchbox', { name: 'Search products' }).fill('জামদানি');
  await shop.getByRole('searchbox', { name: 'Search products' }).press('Enter');
  await expect(shop.getByText('1 product', { exact: true })).toBeVisible();

  // The long Bangla title wraps, and a sold-out product cannot be added.
  await shop.getByRole('link', { name: LONG_BANGLA, exact: true }).click();
  await expect(shop.getByRole('heading', { level: 1, name: LONG_BANGLA })).toBeVisible();
  await expect(shop.getByRole('button', { name: 'Sold out' })).toBeDisabled();
  await captureAll(shop, 'elora-product-sold-out');
  await shop.goBack();
  await expect(shop).toHaveURL(/[?]q=/);

  // A product without a photo can still be bought.
  await shop.goto('/store/elora-atelier/products/mint-kurti');
  await expect(shop.getByRole('heading', { level: 1, name: 'Mint Kurti' })).toBeVisible();
  await expect(shop.getByText('Soft cotton voile.')).toHaveCount(0);
  await shop.getByRole('button', { name: 'Increase quantity' }).click();
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  const drawer = shop.getByRole('dialog', { name: 'Your cart' });
  await expect(drawer.getByRole('link', { name: 'Mint Kurti' })).toBeVisible();
  await expect(drawer.getByText('Estimated subtotal').locator('..')).toContainText('৳3,200');
  await captureAll(shop, 'elora-cart-drawer');
  await shop.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(shop.getByRole('button', { name: 'Cart, 2 items' })).toBeVisible();

  await shop.goto('/store/elora-atelier/products/rose-kurti');
  await expect(shop.getByRole('img', { name: 'Rose Kurti' })).toBeVisible();
  // Beside the price and in full under Description.
  await expect(shop.getByText('Hand-finished hem.')).toHaveCount(2);
  await expect(shop.getByRole('heading', { name: 'More in Kurti' })).toBeVisible();
  await captureAll(shop, 'elora-product');

  // The second brand has its own look and an empty cart of its own.
  await shop.goto('/store/noksha');
  await expect(shop.locator('.store')).toHaveAttribute('data-look', 'modern');
  await expect(shop.getByRole('button', { name: 'Cart, 0 items' })).toBeVisible();
  await expect(shop.getByRole('heading', { level: 1, name: 'Noksha Home' })).toBeVisible();
  await expect(shop.getByRole('list', { name: 'New in' }).getByRole('listitem')).toHaveCount(2);
  await captureAll(shop, 'noksha-home');
  await shop.goto('/store/noksha/products/clay-vase');
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await expect(
    shop.getByRole('dialog', { name: 'Your cart' }).getByText('Clay Vase'),
  ).toBeVisible();
  await shop.keyboard.press('Escape');
  await shop.goto('/store/noksha/products');
  await expect(shop.getByText('2 products')).toBeVisible();
  await captureAll(shop, 'noksha-catalog');

  await shop.goto('/store/elora-atelier/cart');
  const items = shop.getByRole('list', { name: 'Cart items' });
  await expect(items.getByRole('link', { name: 'Mint Kurti' })).toBeVisible();
  await expect(items.getByText('Clay Vase')).toHaveCount(0);
  await expect(shop.getByRole('link', { name: 'Check out' })).toBeVisible();
  await captureAll(shop, 'elora-cart');

  // Phone menu: categories and search in a drawer.
  await shop.setViewportSize({ width: 390, height: 844 });
  await shop.getByRole('button', { name: 'Open menu' }).click();
  const menu = shop.getByRole('dialog', { name: 'Menu' });
  await expect(menu.getByRole('link', { name: 'Saree' })).toBeVisible();
  await shop.screenshot({ path: 'screenshots/commerce-e02/elora-menu-390.png' });
  await menu.getByRole('link', { name: 'Saree' }).click();
  await expect(shop.getByRole('heading', { level: 1, name: 'Saree' })).toBeVisible();
  checkConsole();

  // A store that does not exist gets a clear message (the 404 itself is expected).
  await shop.goto('/store/no-such-store');
  await expect(shop.getByRole('heading', { name: "This store isn't available" })).toBeVisible();
  await context.close();
});
