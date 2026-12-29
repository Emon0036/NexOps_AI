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

// Commerce 2.2 E01C: a shopper registers once for the whole shop, confirms the email from the
// local mail outbox, saves an address, keeps the same sign-in, addresses and cart when arriving
// from another Page link, stays signed in after a reload, is signed out in a second tab, and
// recovers the password. The owner's dashboard session is untouched. Synthetic accounts only.

const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;
const MAIL_DIR = resolve('test-results/e2e-mail');
const SHOTS = 'screenshots/commerce22-e01c';
const WIDTHS = [360, 375, 390, 768, 1024, 1440, 1920];
const SLUG = 'kantha-house';
const PASSWORD = 'kantha shopper 2026';
const NEW_PASSWORD = 'kantha renewed 2027';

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

/** The newest outbox message to `to` whose subject matches, as { subject, link }. */
async function mailTo(to, subject) {
  let found = null;
  await expect
    .poll(
      async () => {
        const files = (await readdir(MAIL_DIR).catch(() => [])).filter((f) => f.endsWith('.eml'));
        for (const file of files.sort().reverse()) {
          const raw = await readFile(join(MAIL_DIR, file), 'utf8');
          const [head, ...body] = raw.split('\r\n\r\n');
          if (!head.includes(`\r\nTo: ${to}\r\n`)) continue;
          const encoded = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(head)?.[1] ?? '';
          const decoded = Buffer.from(encoded, 'base64').toString('utf8');
          if (!subject.test(decoded)) continue;
          const link = /https?:\/\/\S+token=[A-Za-z0-9_-]{43}/.exec(body.join('\n'))?.[0];
          found = { subject: decoded, link };
          return true;
        }
        return false;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return found;
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

async function capture(page, name, { shots = [390, 1440] } = {}) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await expectNoHorizontalOverflow(page);
    if (shots.includes(width))
      await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
    await audit(page, `${name} at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('a shopper registers once, keeps one account across Page links and recovers the password', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  // The owner's store, set up through the dashboard API.
  const business = await createBusinessViaApi(page.request, 'Kantha House');
  const base = `/businesses/${business.id}`;
  await api(
    page.request,
    'PUT',
    `${base}/storefront`,
    {
      slug: SLUG,
      look: 'editorial',
      accentColor: '#7a3b2e',
      tagline: 'Hand-stitched kantha from Jessore',
      deliveryOptions: [{ label: 'Inside Dhaka', fee: '80', eta: '1 to 2 days' }],
      aiChatEnabled: false,
    },
    200,
  );
  await api(page.request, 'PATCH', `${base}/storefront/status`, { status: 'published' }, 200);
  const { product } = await api(
    page.request,
    'POST',
    `${base}/products`,
    { name: 'Kantha Throw', sku: 'KH-THROW', category: 'Home', price: '2400', stockQty: 6 },
    201,
  );
  await api(
    page.request,
    'PATCH',
    `${base}/storefront/products/${product.id}`,
    { visible: true },
    200,
  );

  const email = uniqueEmail('kantha.shopper');
  const context = await browser.newContext({
    storageState: GUEST,
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const shop = await context.newPage();
  const checkConsole = guardConsole(shop, {
    allow401: [`/storefronts/${SLUG}/account/login`, `/storefronts/${SLUG}/account/addresses`],
    // The deliberate second use of a reset link.
    allow: [{ status: 400, path: `/storefronts/${SLUG}/account/password/reset` }],
  });

  // A protected page sends the shopper to sign in and remembers where they were going.
  await shop.goto(`/store/${SLUG}/account/addresses`);
  await expect(shop.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(shop).toHaveURL(new RegExp(`/store/${SLUG}/account/sign-in\\?next=`));
  await capture(shop, 'sign-in');

  await shop.getByRole('link', { name: 'Create an account' }).click();
  await expect(shop.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible();
  await capture(shop, 'register');
  await shop.getByLabel('Full name').fill('Nusrat Jahan');
  await shop.getByLabel('Email').fill(email);
  await shop.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await shop.getByRole('button', { name: 'Create account' }).click();
  await expect(shop.getByRole('heading', { level: 2, name: 'Addresses' })).toBeVisible();
  await expect(shop).toHaveURL(new RegExp(`/store/${SLUG}/account/addresses$`));

  // Confirm the email from the local outbox; the link uses the configured origin.
  const verify = await mailTo(email, /Confirm your email/);
  expect(verify.link.startsWith(`${APP_ORIGIN}/store/${SLUG}/account/verify#token=`)).toBe(true);
  await shop.goto(verify.link);
  await expect(shop.getByRole('heading', { name: 'Your email is confirmed' })).toBeVisible();
  await expect(shop).not.toHaveURL(/token=/);

  // A first address becomes the default.
  await shop.goto(`/store/${SLUG}/account/addresses`);
  await shop.getByRole('button', { name: 'Add address' }).click();
  await shop.getByLabel('Recipient').fill('Nusrat Jahan');
  await shop.getByLabel('Phone').fill('01711-000111');
  await shop.getByRole('textbox', { name: 'Address' }).fill('House 12, Road 5, Dhanmondi');
  await shop.getByLabel('City').fill('Dhaka');
  await shop.getByLabel('Label').fill('Home');
  await shop.getByRole('button', { name: 'Save address' }).click();
  await expect(shop.getByTestId('address-card')).toContainText('Default');
  await capture(shop, 'addresses');

  // Add to the cart, then arrive through another Page's share link: same account, same cart.
  await shop.goto(`/store/${SLUG}/products/kantha-throw`);
  await shop.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await shop.keyboard.press('Escape');
  await shop.goto(`/store/${SLUG}?ref=another-page`);
  await expect(shop.getByRole('link', { name: 'Your account, Nusrat Jahan' })).toBeVisible();
  await expect(shop.getByRole('button', { name: 'Cart, 1 item' })).toBeVisible();
  await shop.getByRole('link', { name: 'Your account, Nusrat Jahan' }).click();
  await expect(shop.getByText('House 12, Road 5, Dhanmondi')).toBeVisible();
  await expect(shop.getByText('Confirm your email')).toHaveCount(0);
  await capture(shop, 'account');

  // Still signed in after a reload.
  await shop.reload();
  await expect(shop.getByRole('heading', { level: 1, name: 'Nusrat Jahan' })).toBeVisible();
  await shop.goto(`/store/${SLUG}/account/security`);
  await expect(shop.getByRole('heading', { level: 2, name: 'Password' })).toBeVisible();
  await capture(shop, 'security');

  // Signing out in one tab signs the other tab out too.
  const second = await context.newPage();
  await second.goto(`/store/${SLUG}/account/profile`);
  await expect(second.getByRole('heading', { level: 2, name: 'Profile' })).toBeVisible();
  await shop.getByRole('button', { name: 'Sign out' }).click();
  await expect(shop.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(second).toHaveURL(new RegExp(`/store/${SLUG}/account/sign-in`), {
    timeout: 10_000,
  });
  await second.close();

  // The customer cookie is not a staff session.
  const staff = await shop.request.get('/api/v1/businesses');
  expect(staff.status()).toBe(401);

  // Password recovery: generic answer, single-use link, then sign in with the new password.
  await shop.goto(`/store/${SLUG}/account/forgot-password`);
  await shop.getByLabel('Email').fill(email);
  await shop.getByRole('button', { name: 'Send reset link' }).click();
  await expect(
    shop.getByRole('status').filter({ hasText: 'If an account uses this email' }),
  ).toBeVisible();
  const reset = await mailTo(email, /Reset your/);
  await shop.goto(reset.link);
  await expect(shop).not.toHaveURL(/token=/);
  await shop.getByLabel('New password').fill(NEW_PASSWORD);
  await shop.getByRole('button', { name: 'Save new password' }).click();
  await expect(shop.getByText('Your password is changed')).toBeVisible();
  // The link works once.
  await shop.goto(`/store/${SLUG}`);
  await shop.goto(reset.link);
  await shop.getByLabel('New password').fill('kantha third try 99');
  await shop.getByRole('button', { name: 'Save new password' }).click();
  await expect(shop.getByRole('alert')).toContainText('invalid or has expired');

  await shop.goto(`/store/${SLUG}/account/sign-in`);
  await shop.getByLabel('Email').fill(email);
  await shop.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await shop.getByRole('button', { name: 'Sign in' }).click();
  await expect(shop.getByRole('alert')).toContainText('Email or password is incorrect');
  await shop.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await shop.getByRole('button', { name: 'Sign in' }).click();
  await expect(shop.getByRole('heading', { level: 1, name: 'Nusrat Jahan' })).toBeVisible();

  // Deleting the account needs the password and a typed word, and nothing can be used after it.
  await shop.goto(`/store/${SLUG}/account/security`);
  await shop.getByRole('button', { name: 'Delete account' }).click();
  await capture(shop, 'delete');
  await shop.getByLabel('Current password').last().fill(NEW_PASSWORD);
  await shop.getByLabel('Type DELETE to confirm').fill('DELETE');
  await shop.getByRole('button', { name: 'Delete my account' }).click();
  await expect(shop).toHaveURL(new RegExp(`/store/${SLUG}$`));
  await expect(shop.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(shop.getByRole('button', { name: 'Cart, 0 items' })).toBeVisible();
  await mailTo(email, /account was deleted/);
  await shop.goto(`/store/${SLUG}/account/sign-in`);
  await shop.getByLabel('Email').fill(email);
  await shop.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await shop.getByRole('button', { name: 'Sign in' }).click();
  await expect(shop.getByRole('alert')).toContainText('Email or password is incorrect');

  // The owner's dashboard session in its own browser is unaffected throughout.
  const owner = await page.request.get(`/api/v1/businesses/${business.id}`);
  expect(owner.status()).toBe(200);
  await page.goto(`/app/${business.id}/storefront`);
  await expect(page.getByRole('tab', { name: 'Store settings' })).toBeVisible();

  checkConsole();
  await context.close();
});
