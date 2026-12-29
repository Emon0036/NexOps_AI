import { readFile } from 'node:fs/promises';
import { SHOP_STATE } from '../../playwright.config.js';
import { expect, test } from '@playwright/test';
import { GUEST, guardConsole, waitForApiBudget } from './helpers.js';

test.beforeEach(waitForApiBudget);

// UI checks: every route renders, layouts do not overflow horizontally, and no page shows sample
// data. Tests run signed in (saved session from
// auth.setup.js) except the sign-in pages. Screenshots go to screenshots/phase-04/ (git-ignored)
// for manual comparison with the design reference.

const SECTIONS = [
  ['overview', /good (morning|afternoon|evening)/i],
  ['inbox', 'Unified Inbox'],
  ['ai', 'AI Assistant'],
  ['customers', 'Customers'],
  ['orders', 'Orders'],
  ['products', 'Products'],
  ['storefront', 'Storefront'],
  ['inventory', 'Inventory'],
  ['finance', 'Finance'],
  ['analytics', 'Analytics'],
  ['team', 'Team'],
  ['integrations', 'Integrations'],
  ['settings', 'Settings'],
];
const GUEST_PAGES = [
  ['login', 'Welcome back'],
  ['register', 'Create your account'],
  ['forgot-password', 'Reset your password'],
];
const SIGNED_IN_PAGES = [
  ['onboarding', 'Tell us about your business'],
  ['businesses', 'Your businesses'],
];
const VIEWPORTS = [
  ['desktop', 1440, 900],
  ['laptop', 1024, 768],
  ['tablet', 768, 1024],
  ['mobile', 390, 844],
];

// Any browser console error or uncaught exception fails the test (see guardConsole).
let checkConsole;
test.beforeEach(({ page }) => {
  checkConsole = guardConsole(page);
});
test.afterEach(() => checkConsole());

async function openSection(page, section) {
  const id = await readFile(SHOP_STATE, 'utf8');
  await page.goto(`/app/${id}/${section}`);
}

async function pageCheck(page, label, path, heading) {
  await page.goto(`/${path}`);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: `screenshots/phase-04/${label}/${path}.png`, fullPage: true });
}

async function expectNoHorizontalOverflow(page) {
  // Runs in the browser page, so it reads the page's document.
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const [label, width, height] of VIEWPORTS) {
  test.describe(`${label} ${width}px`, () => {
    test.use({ viewport: { width, height } });

    test.describe('signed out', () => {
      test.use({ storageState: GUEST });
      for (const [path, heading] of GUEST_PAGES) {
        test(`/${path}`, ({ page }) => pageCheck(page, label, path, heading));
      }
    });

    for (const [path, heading] of SIGNED_IN_PAGES) {
      test(`/${path}`, ({ page }) => pageCheck(page, label, path, heading));
    }

    for (const [section, heading] of SECTIONS) {
      test(`business section /${section}`, async ({ page }) => {
        await openSection(page, section);
        const h1 = page.getByRole('heading', { level: 1, name: heading });
        // The inbox heading is visually hidden; every other page shows its title.
        if (section === 'inbox') await expect(h1).toBeAttached();
        else await expect(h1).toBeVisible();
        // Since Phase 08 no section shows sample data (the AI page uses real settings).
        await expect(page.getByText('Sample data.', { exact: true })).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
        await page.screenshot({
          path: `screenshots/phase-04/${label}/${section}.png`,
          fullPage: section !== 'inbox',
        });
      });
    }
  });
}

test('mobile navigation opens as a drawer and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSection(page, 'overview');
  await page.getByRole('button', { name: /open navigation/i }).click();
  const drawer = page.getByRole('dialog', { name: 'Navigation' });
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
});

test('no integration is presented as connected', async ({ page }) => {
  await openSection(page, 'integrations');
  await expect(page.getByRole('heading', { level: 1, name: 'Integrations' })).toBeVisible();
  await expect(page.getByText(/^connected$/i)).toHaveCount(0);
});

test('the inbox shows a real unconnected state when no Page is provisioned', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSection(page, 'inbox');
  await expect(page.getByRole('heading', { name: 'Connect a Facebook Page' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Conversations' })).toHaveCount(0);
  await expect(page.getByText('Sample data.', { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});

test('the connected inbox sends a human reply and resolves a conversation', async ({ page }) => {
  const businessId = await readFile(SHOP_STATE, 'utf8');
  const conversationId = 'e2e-conversation-1';
  const channelId = 'e2e-channel-1';
  let conversationStatus = 'open';
  const messages = [
    {
      id: 'incoming-1',
      direction: 'inbound',
      text: 'Can you help me?',
      senderName: 'Test Customer',
      sentAt: new Date().toISOString(),
      deliveryStatus: 'received',
    },
  ];
  await page.route(`**/api/v1/businesses/${businessId}/channels`, (route) =>
    route.fulfill({
      json: {
        setupAvailable: true,
        channels: [{ id: channelId, pageId: '12345', pageName: 'Test Page', status: 'connected' }],
      },
    }),
  );
  await page.route(`**/api/v1/businesses/${businessId}/channels/${channelId}/sync`, (route) =>
    route.fulfill({ json: { conversations: 1, messages: 1 } }),
  );
  await page.route(
    new RegExp(`/api/v1/businesses/${businessId}/conversations(?:\\?.*)?$`),
    (route) =>
      route.fulfill({
        json: {
          conversations: [
            {
              id: conversationId,
              status: conversationStatus,
              contactName: 'Test Customer',
              unreadCount: 0,
              lastMessageAt: new Date().toISOString(),
              latestText: 'Can you help me?',
              latestDirection: 'inbound',
              pageName: 'Test Page',
            },
          ],
        },
      }),
  );
  await page.route(
    `**/api/v1/businesses/${businessId}/conversations/${conversationId}/messages`,
    (route) => {
      if (route.request().method() === 'POST') {
        messages.push({
          id: 'outgoing-1',
          direction: 'outbound',
          text: 'Thanks for contacting us.',
          senderName: 'Test Owner',
          sentAt: new Date().toISOString(),
          deliveryStatus: 'accepted',
        });
        return route.fulfill({
          status: 201,
          json: {
            message: messages[messages.length - 1],
            deliveryNote: 'Meta accepted the API request; delivery is not confirmed.',
          },
        });
      }
      return route.fulfill({ json: { messages } });
    },
  );
  await page.route(
    `**/api/v1/businesses/${businessId}/conversations/${conversationId}/status`,
    (route) => {
      conversationStatus = JSON.parse(route.request().postData()).status;
      return route.fulfill({
        json: { conversation: { id: conversationId, status: conversationStatus } },
      });
    },
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await openSection(page, 'inbox');
  await expect(page.getByRole('list', { name: 'Messages' })).toBeVisible();
  await page
    .getByRole('textbox', { name: 'Reply to Test Customer' })
    .fill('Thanks for contacting us.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Thanks for contacting us.').last()).toBeVisible();
  await page.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expectNoHorizontalOverflow(page);
});
