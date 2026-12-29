import { test as setup } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { AUTH_STATE, SHOP_STATE, SECOND_OWNER_STATE } from '../../playwright.config.js';
import { createBusinessViaApi, registerViaApi, uniqueEmail } from './helpers.js';

// Signs one test user in and saves the cookies, so the UI tests start signed in.
setup('create a signed-in session', async ({ page }) => {
  await registerViaApi(page.request, { name: 'E2E Owner', email: uniqueEmail('e2e.owner') });
  const shop = await createBusinessViaApi(page.request, 'Browser Test Shop');
  await page.context().storageState({ path: AUTH_STATE });
  await writeFile(SHOP_STATE, String(shop.id));
});

setup('create a second owner for the later store specs', async ({ page }) => {
  await registerViaApi(page.request, { name: 'Second Owner', email: uniqueEmail('e2e.second') });
  await page.context().storageState({ path: SECOND_OWNER_STATE });
});
