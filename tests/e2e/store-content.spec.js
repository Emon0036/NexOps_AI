import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  audit,
  GUEST,
  createBusinessViaApi,
  guardConsole,
  uniqueEmail,
  waitForApiBudget,
} from './helpers.js';

// Commerce 2.2 E02B: the owner writes pages and a draft coupon; a shopper reads them, reviews a
// delivered item from the tracking link, asks a question, writes to the store and subscribes and
// unsubscribes by email (local outbox). Drafts stay hidden. Synthetic data only.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const MAIL_DIR = resolve('test-results/e2e-mail');
const SHOTS = 'screenshots/commerce22-e02b';
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SLUG = 'shital-pati';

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

async function mailLink(to, action) {
  let link = null;
  await expect
    .poll(
      async () => {
        const files = (await readdir(MAIL_DIR).catch(() => [])).filter((f) => f.endsWith('.eml'));
        for (const file of files.sort().reverse()) {
          const raw = await readFile(join(MAIL_DIR, file), 'utf8');
          if (!raw.includes(`\r\nTo: ${to}\r\n`)) continue;
          link = new RegExp(`https?://\\S+#${action}=[A-Za-z0-9_-]{43}`).exec(raw)?.[0] ?? null;
          if (link) return true;
        }
        return false;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return link;
}

async function capture(page, name, { shots = [390, 1440] } = {}) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    const overflow = await page.evaluate(() => {
      const root = globalThis.document.documentElement;
      return root.scrollWidth - root.clientWidth;
    });
    expect(overflow, `${name} overflows at ${width}`).toBeLessThanOrEqual(0);
    if (shots.includes(width))
      await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('published content, verified reviews, questions, contact and newsletter', async ({
  page,
  browser,
}) => {
  test.setTimeout(300_000);
  const checkOwner = guardConsole(page);
  const business = await createBusinessViaApi(page.request, 'Shital Pati');
  const base = `/businesses/${business.id}`;
  const own = (path = '') => `${base}/storefront${path}`;
  await api(
    page.request,
    'PUT',
    own(),
    {
      slug: SLUG,
      look: 'editorial',
      accentColor: '#3f5d45',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1 to 2 days' }],
      aiChatEnabled: false,
    },
    200,
  );
  await api(page.request, 'PATCH', own('/status'), { status: 'published' }, 200);
  const { product } = await api(
    page.request,
    'POST',
    `${base}/products`,
    { name: 'Woven Mat', sku: 'SP-MAT', category: 'Home', price: '1500', stockQty: 8 },
    201,
  );
  const shown = await api(
    page.request,
    'PATCH',
    own(`/products/${product.id}`),
    { visible: true },
    200,
  );
  const productSlug = shown.product.slug;
  const { delivery } = (await api(page.request, 'GET', `/storefronts/${SLUG}`, undefined, 200))
    .store;

  // A guest order, delivered through the dashboard's status steps.
  const placed = await api(
    page.request,
    'POST',
    `/storefronts/${SLUG}/orders`,
    {
      requestKey: `e2e-content-${Date.now()}-abcdef`,
      items: [{ slug: productSlug, quantity: 1 }],
      deliveryOptionId: delivery.options[0].id,
      contact: { name: 'Nusrat Jahan', phone: '01711-000111' },
      address: { line: 'House 12, Road 5', city: 'Dhaka' },
      expectedTotal: '1580',
    },
    201,
  );
  const { items: orders } = await api(page.request, 'GET', `${base}/orders`, undefined, 200);
  for (const status of ['confirmed', 'processing', 'shipped', 'delivered']) {
    await api(page.request, 'PATCH', `${base}/orders/${orders[0].id}/status`, { status }, 200);
  }

  const guest = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const shop = await guest.newPage();
  const checkConsole = guardConsole(shop);

  // Nothing is published yet: no links to empty sections.
  await shop.goto(`/store/${SLUG}`);
  const footer = shop.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'Contact' })).toBeVisible();
  await expect(footer.getByRole('link', { name: 'Journal' })).toHaveCount(0);

  // The owner writes and publishes in the dashboard.
  await page.goto(`/app/${business.id}/storefront`);
  await page.getByRole('tab', { name: 'Content' }).click();
  await page.getByRole('button', { name: 'New entry' }).click();
  await page.getByLabel('Title', { exact: true }).fill('About our weaving');
  await page.getByLabel('Text', { exact: true }).fill('Mats woven to order in Sylhet.');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
  await capture(page, 'admin-content');
  for (const entry of [
    { kind: 'faq', title: 'Can I wash a mat?', body: 'Wipe it with a damp cloth.' },
    { kind: 'journal', title: 'How a mat is made', slug: 'how-a-mat-is-made', body: 'Cane first.' },
  ]) {
    const { entries } = await api(page.request, 'POST', own('/content'), entry, 201);
    const { id } = entries.find((e) => e.title === entry.title);
    await api(page.request, 'PATCH', own(`/content/${id}/status`), { status: 'published' }, 200);
  }

  // A draft coupon: testable by the owner, invisible to shoppers.
  await page.getByRole('tab', { name: 'Promotions' }).click();
  await page.getByRole('button', { name: 'New promotion' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Monsoon offer');
  const form = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Save draft' }) });
  await form.getByLabel('Coupon code').fill('MONSOON10');
  await capture(page, 'admin-promotion-form');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('list', { name: 'Promotions' })).toContainText('Monsoon offer');
  await page.getByLabel('Quantity of Woven Mat').fill('2');
  await page.getByLabel('Coupon code').fill('MONSOON10');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText('Applied: Monsoon offer')).toBeVisible();
  await capture(page, 'admin-promotions');

  // Content pages.
  await shop.reload();
  await footer.getByRole('link', { name: 'About' }).click();
  await expect(shop.getByRole('heading', { level: 1 })).toHaveText('About our weaving');
  await capture(shop, 'about');
  await shop.goto(`/store/${SLUG}/faq`);
  await shop.getByText('Can I wash a mat?').click();
  await expect(shop.getByText('Wipe it with a damp cloth.')).toBeVisible();
  await capture(shop, 'faq');
  await shop.goto(`/store/${SLUG}/journal`);
  await shop.getByRole('link', { name: 'How a mat is made' }).click();
  await expect(shop.getByRole('heading', { level: 1 })).toHaveText('How a mat is made');
  await capture(shop, 'journal-post');

  // Review from the delivered order's tracking link.
  await shop.goto(`/store/${SLUG}/orders/track#${placed.tracking.token}`);
  await shop.getByText('Review Woven Mat').click();
  await shop.getByLabel('5 stars').check();
  await shop.getByLabel('Name shown with your review').fill('Nusrat');
  await shop.getByLabel('Your review', { exact: true }).fill('Tight weave and it lies flat.');
  await capture(shop, 'review-form');
  await shop.getByRole('button', { name: 'Submit review' }).click();
  await expect(shop.getByText('appears once the store has published it')).toBeVisible();

  // A question from the product page; neither is public yet.
  await shop.goto(`/store/${SLUG}/products/${productSlug}`);
  await shop.getByRole('tab', { name: 'Reviews' }).click();
  await expect(shop.getByText('No reviews yet.')).toBeVisible();
  await shop.getByRole('tab', { name: 'Questions' }).click();
  await shop.getByLabel('Name shown with your question').fill('Rafi');
  await shop.getByLabel('Your question', { exact: true }).fill('How long is it?');
  await shop.getByRole('button', { name: 'Ask question' }).click();
  await expect(shop.getByText('once the store has reviewed it')).toBeVisible();

  await page.getByRole('tab', { name: 'Reviews and Q&A' }).click();
  const reviews = page.getByRole('list', { name: 'Reviews' });
  await reviews.getByLabel('Your reply').fill('Thank you!');
  await reviews.getByRole('button', { name: 'Publish' }).click();
  await expect(reviews.getByText('Published')).toBeVisible();
  const questions = page.getByRole('list', { name: 'Product questions' });
  await questions.getByLabel('Your answer').fill('It is 2 metres long.');
  await questions.getByRole('button', { name: 'Publish' }).click();
  await expect(questions.getByText('Published')).toBeVisible();
  await capture(page, 'admin-community');

  await shop.reload();
  await shop.getByRole('tab', { name: 'Reviews (1)' }).click();
  await expect(shop.getByText('5 from 1 verified buyer')).toBeVisible();
  await shop.getByRole('tab', { name: 'Questions (1)' }).click();
  await expect(shop.getByText('Shital Pati: It is 2 metres long.')).toBeVisible();
  await capture(shop, 'product-reviews');

  // Contact form to the dashboard inbox.
  const email = uniqueEmail('pati.reader');
  await shop.goto(`/store/${SLUG}/contact`);
  await shop.getByLabel('Your name').fill('Tania');
  await shop.getByLabel('Email address').fill(email);
  await shop.getByLabel('Message', { exact: true }).fill('Do you make round mats as well?');
  await capture(shop, 'contact');
  await shop.getByRole('button', { name: 'Send message' }).click();
  await expect(shop.getByText('Your message has reached Shital Pati.')).toBeVisible();
  await page.goto(`/app/${business.id}/inbox?channel=contact`);
  await expect(page.getByRole('list', { name: 'Contact messages' })).toContainText('round mats');
  await capture(page, 'admin-contact-inbox');

  // Theme blocks, published through the editor API.
  const editor = await api(page.request, 'GET', own('/editor'), undefined, 200);
  const saved = await api(
    page.request,
    'PUT',
    own('/editor/draft'),
    {
      baseRevisionId: editor.draft?.id ?? null,
      document: {
        ...editor.document,
        sections: [
          { ...editor.defaults.sections.reviews, id: 'reviews1' },
          { ...editor.defaults.sections.newsletter, id: 'newsletter1' },
        ],
      },
    },
    200,
  );
  await api(page.request, 'POST', own('/editor/publish'), { revisionId: saved.draft.id }, 200);
  await shop.goto(`/store/${SLUG}`);
  await expect(shop.getByText('Tight weave and it lies flat.')).toBeVisible();
  await capture(shop, 'home-blocks');

  // Subscribe, confirm and unsubscribe from the emailed links.
  await shop.getByRole('main').getByLabel('Email address').fill(email);
  await shop.getByRole('button', { name: 'Subscribe' }).click();
  await expect(shop.getByText('Check your email for a link to confirm.')).toBeVisible();
  await shop.goto(await mailLink(email, 'confirm'));
  await shop.getByRole('button', { name: 'Confirm subscription' }).click();
  await expect(shop.getByText('You are subscribed.')).toBeVisible();
  await expect(shop).not.toHaveURL(/#confirm/);
  await capture(shop, 'newsletter-confirmed');
  await shop.goto(await mailLink(email, 'unsubscribe'));
  await shop.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(shop.getByText('Your address has been removed from the list.')).toBeVisible();

  checkConsole();
  checkOwner();
  await guest.close();
});
