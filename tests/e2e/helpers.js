import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';

export const E2E_PASSWORD = 'e2e correct horse battery';
export const GUEST = { cookies: [], origins: [] };
const APP_ORIGIN = `http://localhost:${process.env.E2E_WEB_PORT ?? '5174'}`;

let sequence = 0;
/** A unique email per test run and call. */
export function uniqueEmail(label) {
  sequence += 1;
  return `${label}.${Date.now()}.${process.pid}.${sequence}@example.test`;
}

/**
 * Collects browser console errors and page errors; the test fails if any remain at the end.
 * The only allowed errors are the browser's own "Failed to load resource" lines for expected 401
 * answers: GET /auth/me and POST /auth/refresh while signed out, plus any paths a test names
 * (e.g. '/auth/login' for a deliberate wrong password).
 */
export function guardConsole(page, { allow401 = [] } = {}) {
  const allowed = ['/auth/me', '/auth/refresh', ...allow401].map((p) => `/api/v1${p}`);
  const errors = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location().url ?? '';
    const expected401 =
      message.text().includes('status of 401') && allowed.some((p) => url.endsWith(p));
    if (!expected401) errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return () => expect(errors).toEqual([]);
}

/** Registers an account through the API with Origin and CSRF, as the browser app does. */
export async function registerViaApi(request, { name, email, password = E2E_PASSWORD }) {
  const csrf = await request.get('/api/v1/auth/csrf');
  const { csrfToken } = await csrf.json();
  const res = await request.post('/api/v1/auth/register', {
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data: { name, email, password },
  });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

export async function createBusinessViaApi(request, name) {
  const csrf = await request.get('/api/v1/auth/csrf');
  const { csrfToken } = await csrf.json();
  const response = await request.post('/api/v1/businesses', {
    headers: { Origin: APP_ORIGIN, 'X-CSRF-Token': csrfToken },
    data: { name },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()).business;
}

// All local browser contexts share one server-side IP budget. Leave enough requests for
// a full workspace flow, and wait for the advertised reset before starting another case.
export async function waitForApiBudget({ request }, testInfo) {
  const response = await request.get('/api/v1/health');
  expect(response.status()).toBe(200);
  const budget = /r=(\d+); t=(\d+)/.exec(response.headers().ratelimit ?? '');
  expect(budget, 'API rate-limit budget').not.toBeNull();
  if (Number(budget[1]) < 100) {
    const waitMs = (Number(budget[2]) + 1) * 1000;
    testInfo.setTimeout(testInfo.timeout + waitMs);
    await delay(waitMs);
  }
}
