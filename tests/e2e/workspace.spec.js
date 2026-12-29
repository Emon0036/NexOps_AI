import { expect, test } from '@playwright/test';
import { GUEST, registerViaApi, uniqueEmail, waitForApiBudget } from './helpers.js';

test.beforeEach(waitForApiBudget);

test.use({ storageState: GUEST });

async function createShop(page, name) {
  await page.goto('/businesses');
  await page.getByRole('button', { name: 'Create business', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Business name').fill(name);
  await dialog.getByRole('button', { name: 'Create business' }).click();
  await expect(page).toHaveURL(/\/app\/\d+\/overview$/);
  await expect(page.getByText(`Here’s what’s happening across ${name}.`)).toBeVisible();
  return new URL(page.url()).pathname;
}

test('created businesses persist independently after switching and reloading', async ({ page }) => {
  await registerViaApi(page.request, { name: 'Workspace Owner', email: uniqueEmail('switch') });
  const first = await createShop(page, 'River Shop');
  const second = await createShop(page, 'Hill Shop');
  expect(second).not.toEqual(first);
  await page.getByRole('button', { name: /current business: hill shop/i }).click();
  await page.getByRole('menuitem', { name: /River Shop/ }).click();
  await expect(page).toHaveURL(first);
  await page.reload();
  await expect(page.getByText('Here’s what’s happening across River Shop.')).toBeVisible();
  await expect(page.getByText('Active team members')).toBeVisible();
});

test('an outsider joins by invitation as a viewer and loses access on removal', async ({
  page,
  browser,
}) => {
  await registerViaApi(page.request, { name: 'Team Owner', email: uniqueEmail('team.owner') });
  const overview = await createShop(page, 'Team Shop');
  const team = overview.replace('/overview', '/team');
  const member = await browser.newPage({ storageState: GUEST });
  try {
    const email = uniqueEmail('team.member');
    await registerViaApi(member.request, { name: 'Invited Viewer', email });
    await member.goto(overview);
    const denied = member.getByRole('heading', { name: 'Business not found' });
    await expect(denied).toBeVisible();

    await page.goto(team);
    await page.getByRole('button', { name: 'Invite member' }).click();
    const invite = page.getByRole('dialog');
    await invite.getByLabel('Email').fill(email);
    await invite.getByLabel('Role').selectOption('viewer');
    await invite.getByRole('button', { name: 'Send invitation' }).click();
    await expect(page.getByText(email)).toBeVisible();

    await member.goto('/businesses');
    await member.getByRole('button', { name: 'Accept the invitation to Team Shop' }).click();
    await expect(member).toHaveURL(overview);
    await expect(member.getByText('Active team members')).toBeVisible();
    await member.goto(overview.replace('/overview', '/inbox'));
    await expect(
      member.getByRole('heading', { name: "You don't have access to this page" }),
    ).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'Remove Invited Viewer' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByText(email)).toHaveCount(0);
    const response = await member.request.get(
      '/api/v1/businesses/' + overview.split('/')[2] + '/overview',
    );
    expect(response.status()).toBe(404);
    await member.goto(overview);
    await expect(denied).toBeVisible();
  } finally {
    await member.close();
  }
});
