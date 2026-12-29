import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// End-to-end tests. Starts both dev servers (reusing ones already running locally) against the
// isolated MySQL TEST database, which tests/e2e/global-setup.js resets and migrates first.
// Browsers must be installed once with: npx playwright install chromium

// Locally TEST_DB_* comes from the ignored backend/.env; CI sets environment variables.
if (existsSync('backend/.env')) process.loadEnvFile('backend/.env');

export const SHOP_STATE = 'test-results/.auth/business-id.txt';
export const AUTH_STATE = 'test-results/.auth/user.json';
/** A second owner: the first one is at the hourly business-creation limit. */
export const SECOND_OWNER_STATE = 'test-results/.auth/second-owner.json';
/** Account emails written by the e2e backend (MAIL_TRANSPORT=outbox). */
export const E2E_MAIL_DIR = resolve('test-results/e2e-mail');

// PLAYWRIGHT_CHANNEL=msedge (or chrome) runs against an installed, signed browser instead of
// the downloaded Chromium, for machines whose application-control policy blocks the download.
const browser = {
  ...devices['Desktop Chrome'],
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
};
// Own ports, never the development servers' 4000/5173: reusing those would run the suite
// against the development backend and write test accounts into the development database.
const apiPort = process.env.E2E_API_PORT ?? '4100';
const frontendPort = process.env.E2E_WEB_PORT ?? '5174';
if (['4000', '5173'].includes(apiPort) || ['4000', '5173'].includes(frontendPort)) {
  throw new Error('E2E must not use the development ports 4000/5173.');
}
const appOrigin = `http://localhost:${frontendPort}`;

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.js',
  // Browser contexts share the loopback IP request budget.
  workers: 1,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: appOrigin,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.js/, use: browser },
    {
      name: 'chromium',
      dependencies: ['setup'],
      testIgnore: /auth\.setup\.js/,
      use: { ...browser, storageState: AUTH_STATE },
    },
  ],
  webServer: [
    {
      command: 'npm run start -w backend',
      url: `http://localhost:${apiPort}/api/v1/health`,
      // Always start fresh servers, so the suite can only ever reach the TEST database.
      reuseExistingServer: false,
      // These values win over backend/.env: the e2e backend uses the TEST database and fixed,
      // public test-only secrets, never the development database or real keys.
      env: {
        NODE_ENV: 'test',
        PORT: apiPort,
        APP_ORIGIN: appOrigin,
        // Must track APP_ORIGIN exactly, or config validation (correctly) refuses to start.
        // The app id/secret/key are fixed public test-only values: without them CI (which has
        // no backend/.env) fails validation and the e2e backend never starts.
        META_OAUTH_REDIRECT_URI: `${appOrigin}/oauth/meta/callback`,
        META_APP_ID: '123456789',
        META_APP_SECRET: 'e2e-test-only-meta-app-secret',
        CHANNEL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
        LOG_LEVEL: 'warn',
        DB_HOST: process.env.TEST_DB_HOST ?? '',
        DB_PORT: process.env.TEST_DB_PORT ?? '3306',
        DB_NAME: process.env.TEST_DB_NAME ?? '',
        DB_USER: process.env.TEST_DB_USER ?? '',
        DB_PASSWORD: process.env.TEST_DB_PASSWORD ?? '',
        DB_SSL_MODE: process.env.TEST_DB_SSL_MODE ?? 'verify',
        JWT_ACCESS_SECRET: 'e2e-only-jwt-access-key-0123456789-abcdefghijklmnop',
        CSRF_SECRET: 'e2e-only-csrf-key-0123456789-abcdefghijklmnopqrstuvw',
        BCRYPT_COST: '4',
        REGISTRATION_MODE: 'open',
        // Never reach a real AI provider from the browser suite, even if backend/.env has a key.
        AI_PROVIDER: '',
        COMMERCE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        WOO_ALLOWED_ORIGINS: '',
        // Account email goes to a local outbox the specs read (no provider, synthetic accounts).
        MAIL_TRANSPORT: 'outbox',
        MAIL_OUTBOX_DIR: E2E_MAIL_DIR,
      },
    },
    {
      command: `npm run dev -w frontend -- --port ${frontendPort} --bypass-lock`,
      url: `http://localhost:${frontendPort}`,
      // Always start fresh servers, so the suite can only ever reach the TEST database.
      reuseExistingServer: false,
      env: {
        API_PROXY_TARGET: `http://localhost:${apiPort}`,
      },
    },
  ],
});
