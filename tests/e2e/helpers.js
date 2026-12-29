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
 * (e.g. '/auth/login' for a deliberate wrong password), and `allow` entries for other
 * deliberate failures, e.g. { status: 400, path: '/storefronts/x/orders' }.
 */
export function guardConsole(page, { allow401 = [], allow = [] } = {}) {
  const expected = [
    ...['/auth/me', '/auth/refresh', ...allow401].map((path) => ({ status: 401, path })),
    ...allow,
  ].map(({ status, path }) => ({ status, path: `/api/v1${path}` }));
  const errors = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location().url ?? '';
    const isExpected = expected.some(
      ({ status, path }) => message.text().includes(`status of ${status}`) && url.endsWith(path),
    );
    if (!isExpected) errors.push(message.text());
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
  // The longest flow (release-demo) makes about 120 requests.
  if (Number(budget[1]) < 160) {
    const waitMs = (Number(budget[2]) + 1) * 1000;
    testInfo.setTimeout(testInfo.timeout + waitMs);
    await delay(waitMs);
  }
}

/** Fills the shipping step of the store checkout. */
export async function fillShipping(shop, { name, phone, line, city = 'Dhaka' }) {
  await shop.getByLabel('Full name').fill(name);
  await shop.getByLabel('Phone').fill(phone);
  await shop.getByRole('textbox', { name: 'Address' }).fill(line);
  await shop.getByLabel('City').fill(city);
}

/** From the shipping step to the review step, keeping the chosen delivery method. */
export async function continueToReview(shop) {
  await shop.getByRole('button', { name: 'Continue to delivery' }).click();
  await shop.getByRole('button', { name: 'Continue to payment' }).click();
  await shop.getByRole('button', { name: 'Review order' }).click();
  await expect(shop.getByRole('heading', { name: 'Review your order' })).toBeVisible();
}

/** The whole guest checkout from the shipping step, cash on delivery. */
export async function checkOut(shop, shipping) {
  await fillShipping(shop, shipping);
  await continueToReview(shop);
  await shop.getByRole('button', { name: /^Place order/ }).click();
}

/**
 * DOM accessibility audit (no extra tooling is installed): page language, one or more h1,
 * image alternatives, names for every visible control, link and button, unique ids, no horizontal
 * overflow, and text contrast (WCAG AA) where the text sits on a plain colour. Problems fail the
 * test but do not stop it, so one run lists them all.
 */
export async function audit(page, name) {
  const problems = await page.evaluate(() => {
    const doc = globalThis.document;
    const out = [];
    const visible = (el) => {
      const box = el.getBoundingClientRect();
      const style = globalThis.getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden';
    };
    // Hidden from assistive technology and out of the tab order: another control does the job.
    const exposed = (el) => visible(el) && !(el.closest('[aria-hidden=true]') && el.tabIndex < 0);
    const named = (el) =>
      Boolean(
        el.getAttribute('aria-label')?.trim() ||
        el.getAttribute('aria-labelledby') ||
        el.getAttribute('title')?.trim() ||
        el.labels?.length ||
        el.textContent?.trim() ||
        el.querySelector('img[alt]:not([alt=""]), svg[aria-label]'),
      );
    if (!doc.documentElement.lang) out.push('html has no lang');
    if (!doc.querySelector('h1')) out.push('no h1');
    for (const img of doc.querySelectorAll('img'))
      if (!img.hasAttribute('alt')) out.push(`img without alt: ${img.src.slice(-40)}`);
    for (const el of doc.querySelectorAll('input:not([type=hidden]), select, textarea'))
      if (exposed(el) && !named(el)) out.push(`unnamed field: ${el.outerHTML.slice(0, 80)}`);
    for (const el of doc.querySelectorAll('button, a[href], [role=button]'))
      if (exposed(el) && !named(el)) out.push(`unnamed control: ${el.outerHTML.slice(0, 80)}`);
    const ids = [...doc.querySelectorAll('[id]')].map((el) => el.id);
    for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i)))
      out.push(`duplicate id: ${id}`);
    const root = doc.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push('horizontal overflow');
    const canvas = doc.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const paint = canvas.getContext('2d', { willReadFrequently: true });
    const rgba = (color) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = color;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3]));
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** The plain colour behind an element, or null when it is a picture, faded or disabled. */
    const backdrop = (el) => {
      const layers = [];
      for (let node = el; node; node = node.parentElement) {
        const style = globalThis.getComputedStyle(node);
        if (style.backgroundImage !== 'none' || Number(style.opacity) < 1) return null;
        if (['absolute', 'fixed', 'sticky'].includes(style.position) && !layers.length) {
          if (rgba(style.backgroundColor)[3] < 1) return null;
        }
        const color = rgba(style.backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] === 1) break;
      }
      return layers.reduceRight((base, layer) => over(layer, base), [255, 255, 255]);
    };
    const seen = new Set();
    for (const el of doc.body.querySelectorAll('*')) {
      const text = [...el.childNodes]
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.trim())
        .join(' ')
        .trim();
      if (
        !text ||
        !visible(el) ||
        el.closest('[aria-hidden=true], :disabled, [aria-disabled=true]')
      )
        continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue; // Screen-reader-only text.
      const behind = backdrop(el);
      if (!behind) continue;
      const style = globalThis.getComputedStyle(el);
      const [light, dark] = [luminance(over(rgba(style.color), behind)), luminance(behind)].sort(
        (x, y) => y - x,
      );
      const ratio = (light + 0.05) / (dark + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio >= (large ? 3 : 4.5) - 0.01) continue;
      const line = `contrast ${ratio.toFixed(2)}: "${text.slice(0, 40)}" ${style.color} ${size}px`;
      if (!seen.has(line) && seen.size < 6) out.push(line);
      seen.add(line);
    }
    return out;
  });
  expect.soft(problems, `accessibility audit: ${name}`).toEqual([]);
}
