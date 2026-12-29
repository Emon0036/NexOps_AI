import { expect, test } from '@playwright/test';
import {
  createBusinessViaApi,
  E2E_PASSWORD,
  GUEST,
  guardConsole,
  registerViaApi,
  uniqueEmail,
} from './helpers.js';

// Real sign-up, sign-in, session restore and sign-out against the backend and the TEST database.
test.use({ storageState: GUEST });

let checkConsole;
test.beforeEach(({ page }) => {
  checkConsole = guardConsole(page);
});
test.afterEach(() => checkConsole());

test('a visitor registers through the form and stays signed in after a reload', async ({
  page,
}) => {
  const email = uniqueEmail('e2e.register');
  await page.goto('/register');
  await page.getByLabel('Full name').fill('Nusrat Jahan');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: /create account/i }).click();

  await expect(page).toHaveURL(/\/businesses$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Your businesses' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Your businesses' })).toBeVisible();

  // Tokens live only in HttpOnly cookies: nothing in web storage, nothing readable by scripts.
  const storage = await page.evaluate(() => ({
    local: globalThis.localStorage.length,
    session: globalThis.sessionStorage.length,
    cookies: globalThis.document.cookie,
  }));
  expect(storage).toEqual({ local: 0, session: 0, cookies: '' });
  const cookies = await page.context().cookies();
  for (const name of ['nexops_access', 'nexops_refresh', 'nexops_csrf']) {
    const cookie = cookies.find((c) => c.name === name);
    expect(cookie, name).toBeDefined();
    expect(cookie.httpOnly, name).toBe(true);
    expect(cookie.sameSite, name).toBe('Lax');
  }
  expect(cookies.find((c) => c.name === 'nexops_refresh').path).toBe('/api/v1/auth');
});

test('the session is restored with the refresh token when the access cookie is gone', async ({
  page,
}) => {
  const email = uniqueEmail('e2e.restore');
  await registerViaApi(page.request, { name: 'Restore Test', email });
  await page.context().clearCookies({ name: 'nexops_access' });

  await page.goto('/businesses');
  await expect(page.getByRole('heading', { level: 1, name: 'Your businesses' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name === 'nexops_access')).toBe(true);
});

test('signing out ends the session; signing in again returns to the requested page', async ({
  page,
}) => {
  const email = uniqueEmail('e2e.cycle');
  await registerViaApi(page.request, { name: 'Cycle Test', email });

  const { id } = await createBusinessViaApi(page.request, 'Cycle Shop');
  await page.goto(`/app/${id}/overview`);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goto(`/app/${id}/orders`);
  await expect(page).toHaveURL(`/login?next=%2Fapp%2F${id}%2Forders`);
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`/app/${id}/orders`);
  await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();
});

test('a wrong password gets the generic error and no session', async ({ page }) => {
  checkConsole = guardConsole(page, { allow401: ['/auth/login'] });
  const email = uniqueEmail('e2e.wrong');
  await registerViaApi(page.request, { name: 'Wrong Test', email });
  await page.context().clearCookies();

  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('not the right password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
  await expect(page).toHaveURL(/\/login$/);
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name === 'nexops_access')).toBe(false);
});

test('signed-out visitors are sent to sign in from every protected area', async ({ page }) => {
  for (const path of ['/businesses', '/onboarding', '/app/1/settings']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\?next=/);
  }
});
