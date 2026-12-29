#!/usr/bin/env node
/**
 * Store performance check (Commerce E08). Serves the production build from the API process
 * (WEB_DIST_DIR, the single-host mode) against the isolated TEST database, seeds the two demo
 * stores there, and measures public store pages in a throttled mobile browser:
 * TTFB, FCP, LCP, CLS, requests and transferred bytes, plus CSP violations and console errors.
 *
 *   npm run build && npm run db:migrate -w backend -- --target=test
 *   PLAYWRIGHT_CHANNEL=msedge node tests/perf/storeVitals.mjs
 *
 * Only TEST_DB_* is used (the same safety guard as the suites). Nothing is sent anywhere else.
 * Throttling approximates Lighthouse's mobile profile: 4x CPU slowdown, 150 ms RTT, 1.6 Mbps down.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

if (existsSync('backend/.env')) process.loadEnvFile('backend/.env');
if (!existsSync('frontend/dist/index.html')) {
  console.error('perf: run `npm run build` first');
  process.exit(1);
}
if (!/_test$/.test(process.env.TEST_DB_NAME ?? '')) {
  console.error('perf: TEST_DB_NAME must be configured and end with _test');
  process.exit(1);
}

const PORT = '4300';
const ORIGIN = `http://localhost:${PORT}`;
const env = {
  ...process.env,
  NODE_ENV: 'test',
  PORT,
  APP_ORIGIN: ORIGIN,
  META_OAUTH_REDIRECT_URI: '',
  LOG_LEVEL: 'warn',
  DB_HOST: process.env.TEST_DB_HOST,
  DB_PORT: process.env.TEST_DB_PORT ?? '3306',
  DB_NAME: process.env.TEST_DB_NAME,
  DB_USER: process.env.TEST_DB_USER,
  DB_PASSWORD: process.env.TEST_DB_PASSWORD,
  DB_SSL_MODE: process.env.TEST_DB_SSL_MODE ?? 'verify',
  JWT_ACCESS_SECRET: 'perf-only-jwt-access-key-0123456789-abcdefghijklmnop',
  CSRF_SECRET: 'perf-only-csrf-key-0123456789-abcdefghijklmnopqrstuvw',
  BCRYPT_COST: '4',
  AI_PROVIDER: '',
  COMMERCE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  WEB_DIST_DIR: fileURLToPath(new URL('../../frontend/dist', import.meta.url)),
  DEMO_PASSWORD: randomBytes(18).toString('base64url'),
};

const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args[0]} ${code}`))));
  });

await run(['backend/scripts/demoSeed.js']);
const server = spawn(process.execPath, ['backend/src/server.js'], {
  env,
  stdio: ['ignore', 'ignore', 'inherit'],
});
for (let i = 0; i < 60; i += 1) {
  try {
    if ((await fetch(`${ORIGIN}/api/v1/health/ready`)).ok) break;
  } catch {
    /* not up yet */
  }
  await delay(500);
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const catalog = await (await fetch(`${ORIGIN}/api/v1/storefronts/elora-demo/products`)).json();
const pages = [
  ['Elora home', '/store/elora-demo'],
  ['Elora catalog', '/store/elora-demo/products'],
  ['Elora product', `/store/elora-demo/products/${catalog.items[0].slug}`],
  ['Noksha home', '/store/noksha-demo'],
];

async function measure(path) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let bytes = 0;
  let requests = 0;
  cdp.on('Network.loadingFinished', (e) => {
    bytes += e.encodedDataLength;
    requests += 1;
  });
  await page.addInitScript(() => {
    globalThis.__vitals = { lcp: 0, cls: 0 };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) globalThis.__vitals.lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) globalThis.__vitals.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const response = await page.goto(`${ORIGIN}${path}`, { waitUntil: 'networkidle' });
  await delay(1000);
  const v = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const head = globalThis.document.head;
    return {
      ttfb: nav.responseStart,
      fcp: fcp?.startTime ?? null,
      lcp: globalThis.__vitals.lcp,
      cls: globalThis.__vitals.cls,
      ogTitle: head.querySelector('meta[property="og:title"]')?.content ?? null,
    };
  });
  const csp = response.headers()['content-security-policy'] ?? '';
  await context.close();
  return { ...v, bytes, requests, problems, csp };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
let failed = false;
try {
  console.log('page             TTFB   FCP    LCP    CLS    requests  KB    og:title');
  for (const [name, path] of pages) {
    const runs = [];
    for (let i = 0; i < 3; i += 1) runs.push(await measure(path));
    const m = (k) => median(runs.map((r) => r[k]));
    const problems = [...new Set(runs.flatMap((r) => r.problems))];
    console.log(
      `${name.padEnd(16)} ${String(Math.round(m('ttfb'))).padStart(4)}  ${String(Math.round(m('fcp'))).padStart(5)}  ${String(Math.round(m('lcp'))).padStart(5)}  ${m('cls').toFixed(3)}  ${String(m('requests')).padStart(8)}  ${String(Math.round(m('bytes') / 1024)).padStart(4)}  ${runs[0].ogTitle ?? '(none)'}`,
    );
    if (!runs[0].csp.includes("script-src 'self'")) {
      failed = true;
      console.error(`perf: ${name} has no document CSP`);
    }
    if (problems.length) {
      failed = true;
      console.error(`perf: ${name} console errors:\n  - ${problems.join('\n  - ')}`);
    }
  }
} finally {
  await browser.close();
  server.kill();
}
process.exitCode = failed ? 1 : 0;
