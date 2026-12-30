import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUIRED_PERMISSIONS } from '../../src/modules/metaOAuth/metaOAuth.service.js';
import { TEST_ORIGIN } from '../helpers.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

const KEY = Buffer.alloc(32, 11).toString('base64');
const APP_SECRET = 'test-only-meta-app-secret';
const REDIRECT = `${TEST_ORIGIN}/oauth/meta/callback`;
const SHORT_TOKEN = 'short-lived-user-token-fixture';
const LONG_TOKEN = 'long-lived-user-token-fixture';
const pageToken = (pageId) => `page-token-fixture-${pageId}`;
const api = (path) => `/api/v1${path}`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const oauthConfig = {
  META_APP_ID: '1234567890',
  META_APP_SECRET: APP_SECRET,
  TOKEN_ENCRYPTION_KEY: KEY,
  META_OAUTH_REDIRECT_URI: REDIRECT,
};

let pool;
let app;
let pageSequence = 700000;
const users = {};
const businesses = {};

/**
 * A fake Graph API for one login: the pages the person manages, the permissions they granted,
 * and optional failures. Records every call (with tokens) so tests can inspect them.
 */
function fakeMeta({ pages, granted = REQUIRED_PERMISSIONS, exchangeStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, init) => {
    const target = new URL(url);
    const auth = init?.headers?.Authorization ?? null;
    calls.push({ method: init.method, path: target.pathname, params: target.searchParams, auth });
    expect(target.origin).toBe('https://graph.facebook.com');
    const path = target.pathname.replace(/^\/v\d+\.\d+\//, '');
    if (path === 'oauth/access_token') {
      if (exchangeStatus !== 200) {
        return json({ error: { code: 100, message: 'code already used' } }, exchangeStatus);
      }
      if (target.searchParams.get('grant_type') === 'fb_exchange_token') {
        expect(target.searchParams.get('fb_exchange_token')).toBe(SHORT_TOKEN);
        return json({ access_token: LONG_TOKEN, token_type: 'bearer', expires_in: 5_183_944 });
      }
      expect(target.searchParams.get('redirect_uri')).toBe(REDIRECT);
      expect(target.searchParams.get('client_secret')).toBe(APP_SECRET);
      return json({ access_token: SHORT_TOKEN, token_type: 'bearer', expires_in: 3600 });
    }
    if (path === 'me/permissions') {
      expect(auth).toBe(`Bearer ${LONG_TOKEN}`);
      return json({
        data: REQUIRED_PERMISSIONS.map((permission) => ({
          permission,
          status: granted.includes(permission) ? 'granted' : 'declined',
        })),
      });
    }
    if (path === 'me/accounts') {
      expect(auth).toBe(`Bearer ${LONG_TOKEN}`);
      return json({
        data: pages.map((page) => ({
          id: page.id,
          name: page.name ?? `Page ${page.id}`,
          access_token: pageToken(page.id),
          tasks: page.tasks ?? ['MANAGE', 'MESSAGING', 'MODERATE'],
        })),
      });
    }
    if (/^\d+\/subscribed_apps$/.test(path)) return json({ success: true });
    throw new Error(`Unexpected Meta call: ${init.method} ${path}`);
  });
  vi.stubGlobal('fetch', fetchImpl);
  return { calls, fetchImpl };
}

async function register(name) {
  const client = await browser(app);
  const email = uniqueEmail(name);
  const res = await client.post(api('/auth/register'), { name, email, password: STRONG_PASSWORD });
  expect(res.status).toBe(201);
  users[name] = { email, id: res.body.user.id };
}

async function signIn(name) {
  const client = await browser(app);
  const res = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(res.status).toBe(200);
  return client;
}

async function createBusiness(client, name) {
  const res = await client.post(api('/businesses'), { name });
  expect(res.status).toBe(201);
  return res.body.business.id;
}

async function start(client, businessId = businesses.shop) {
  const res = await client.post(api(`/businesses/${businessId}/channels/meta/oauth`), {});
  expect(res.status).toBe(201);
  const url = new URL(res.body.authorizationUrl);
  return { res, url, state: url.searchParams.get('state') };
}

const newPage = () => ({ id: String(pageSequence++) });

async function authorize(client, pages, businessId = businesses.shop) {
  const { state } = await start(client, businessId);
  fakeMeta({ pages });
  const res = await client.post(api('/oauth/meta/callback'), { state, code: 'auth-code' });
  expect(res.status).toBe(200);
  expect(res.body.outcome).toBe('authorized');
  return res.body;
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = buildDbApp(pool, { overrides: oauthConfig }));
  for (const name of ['oauthOwner', 'oauthOther', 'oauthManager', 'oauthDemoted']) {
    await register(name);
  }
  businesses.shop = await createBusiness(await signIn('oauthOwner'), 'OAuth Shop');
  businesses.other = await createBusiness(await signIn('oauthOther'), 'Other OAuth Shop');
  businesses.demoted = await createBusiness(await signIn('oauthDemoted'), 'Demoted Shop');
  await pool.execute(
    "INSERT INTO business_members (business_id,user_id,role,status) VALUES (?,?,'manager','active')",
    [businesses.shop, users.oauthManager.id],
  );
}, 60_000);

beforeEach(() => {
  // A fresh app per test, so per-user rate limits do not carry over between tests.
  ({ app } = buildDbApp(pool, { overrides: oauthConfig }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Meta OAuth start', () => {
  it('returns a dialog URL with a one-time state and only the minimum permissions', async () => {
    const owner = await signIn('oauthOwner');
    const { url, state, res } = await start(owner);
    expect(url.origin).toBe('https://www.facebook.com');
    expect(url.pathname).toBe('/v27.0/dialog/oauth');
    expect(url.searchParams.get('client_id')).toBe('1234567890');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe(REQUIRED_PERMISSIONS.join(','));
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(res.body.expiresAt).valueOf()).toBeGreaterThan(Date.now());

    const [rows] = await pool.execute(
      `SELECT state_hash, status, business_id, user_id FROM meta_oauth_flows ORDER BY id DESC LIMIT 1`,
    );
    expect(rows[0]).toMatchObject({ status: 'pending' });
    expect(String(rows[0].business_id)).toBe(businesses.shop);
    expect(rows[0].state_hash.toString('base64url')).not.toBe(state);
  });

  it('uses the Facebook Login for Business configuration instead of scope when set', async () => {
    ({ app } = buildDbApp(pool, { overrides: { ...oauthConfig, META_LOGIN_CONFIG_ID: '987654' } }));
    try {
      const { url } = await start(await signIn('oauthOwner'));
      expect(url.searchParams.get('config_id')).toBe('987654');
      expect(url.searchParams.has('scope')).toBe(false);
    } finally {
      ({ app } = buildDbApp(pool, { overrides: oauthConfig }));
    }
  });

  it('is owner-only, tenant-scoped, authenticated and CSRF protected', async () => {
    const path = api(`/businesses/${businesses.shop}/channels/meta/oauth`);
    const manager = await signIn('oauthManager');
    expect((await manager.post(path, {})).status).toBe(403);
    const other = await signIn('oauthOther');
    expect((await other.post(path, {})).status).toBe(404);
    expect(
      (await request(app).post(path).set('Origin', TEST_ORIGIN).send({})).status,
    ).toBeGreaterThanOrEqual(401);
    const owner = await signIn('oauthOwner');
    const noCsrf = await owner.agent.post(path).set('Origin', TEST_ORIGIN).send({});
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');
    expect((await owner.post(path, { businessId: businesses.other })).status).toBe(400);
  });

  it('rate-limits starts per user', async () => {
    const owner = await signIn('oauthOwner');
    const path = api(`/businesses/${businesses.shop}/channels/meta/oauth`);
    for (let index = 0; index < 10; index += 1)
      expect((await owner.post(path, {})).status).toBe(201);
    const limited = await owner.post(path, {});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('answers 503 when Facebook login is not configured', async () => {
    ({ app } = buildDbApp(pool, { overrides: { TOKEN_ENCRYPTION_KEY: KEY } }));
    try {
      const owner = await signIn('oauthOwner');
      const res = await owner.post(api(`/businesses/${businesses.shop}/channels/meta/oauth`), {});
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('META_OAUTH_NOT_CONFIGURED');
      const channels = await owner.get(api(`/businesses/${businesses.shop}/channels`));
      expect(channels.body.oauthAvailable).toBe(false);
    } finally {
      ({ app } = buildDbApp(pool, { overrides: oauthConfig }));
    }
  });
});

describe('Meta OAuth callback', () => {
  it('rejects unknown, malformed and unauthenticated callbacks without calling Meta', async () => {
    const { fetchImpl } = fakeMeta({ pages: [] });
    const owner = await signIn('oauthOwner');
    const unknown = await owner.post(api('/oauth/meta/callback'), {
      state: 'A'.repeat(43),
      code: 'x',
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('OAUTH_STATE_INVALID');
    expect(
      (await owner.post(api('/oauth/meta/callback'), { state: 'short', code: 'x' })).status,
    ).toBe(400);
    expect((await owner.post(api('/oauth/meta/callback'), { state: 'A'.repeat(43) })).status).toBe(
      400,
    );
    const anonymous = await browser(app);
    expect(
      (await anonymous.post(api('/oauth/meta/callback'), { state: 'A'.repeat(43), code: 'x' }))
        .status,
    ).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('refuses a state started by another user or in another session', async () => {
    const { fetchImpl } = fakeMeta({ pages: [] });
    const owner = await signIn('oauthOwner');
    const { state } = await start(owner);
    const otherUser = await signIn('oauthOther');
    const otherSession = await signIn('oauthOwner');
    for (const client of [otherUser, otherSession]) {
      const res = await client.post(api('/oauth/meta/callback'), { state, code: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('OAUTH_STATE_INVALID');
      expect(res.body).not.toHaveProperty('businessId');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    // Still usable by the session that started it.
    fakeMeta({ pages: [newPage()] });
    expect((await owner.post(api('/oauth/meta/callback'), { state, code: 'x' })).status).toBe(200);
  });

  it('refuses an expired state and a replayed state', async () => {
    const owner = await signIn('oauthOwner');
    const expired = await start(owner);
    await pool.execute(
      `UPDATE meta_oauth_flows SET expires_at=clock_timestamp() - INTERVAL '1 second'
        WHERE status='pending' AND user_id=?`,
      [users.oauthOwner.id],
    );
    const { fetchImpl } = fakeMeta({ pages: [newPage()] });
    const late = await owner.post(api('/oauth/meta/callback'), { state: expired.state, code: 'x' });
    expect(late.status).toBe(400);
    expect(late.body.error.code).toBe('OAUTH_STATE_EXPIRED');
    expect(fetchImpl).not.toHaveBeenCalled();

    const { state } = await start(owner);
    fakeMeta({ pages: [newPage()] });
    expect((await owner.post(api('/oauth/meta/callback'), { state, code: 'x' })).status).toBe(200);
    const replay = await owner.post(api('/oauth/meta/callback'), { state, code: 'x' });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('OAUTH_STATE_INVALID');
  });

  it('accepts a single winner when the same state is replayed concurrently', async () => {
    const owner = await signIn('oauthOwner');
    const { state } = await start(owner);
    fakeMeta({ pages: [newPage()] });
    const results = await Promise.all([
      owner.post(api('/oauth/meta/callback'), { state, code: 'x' }),
      owner.post(api('/oauth/meta/callback'), { state, code: 'x' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('handles declined consent and missing permissions gracefully', async () => {
    const owner = await signIn('oauthOwner');
    const denied = await start(owner);
    const { fetchImpl } = fakeMeta({ pages: [] });
    const res = await owner.post(api('/oauth/meta/callback'), {
      state: denied.state,
      error: 'access_denied',
      errorReason: 'user_denied',
      errorDescription: 'Permissions error',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ outcome: 'declined', businessId: businesses.shop });
    expect(fetchImpl).not.toHaveBeenCalled();

    const partial = await start(owner);
    fakeMeta({ pages: [newPage()], granted: ['pages_show_list'] });
    const missing = await owner.post(api('/oauth/meta/callback'), {
      state: partial.state,
      code: 'x',
    });
    expect(missing.status).toBe(200);
    expect(missing.body.outcome).toBe('permissions_missing');
    expect(missing.body.missingPermissions).toEqual([
      'pages_messaging',
      'pages_manage_metadata',
      'pages_read_engagement',
    ]);
    const [rows] = await pool.execute(
      `SELECT status, pages_ciphertext FROM meta_oauth_flows ORDER BY id DESC LIMIT 1`,
    );
    expect(rows[0]).toEqual({ status: 'declined', pages_ciphertext: null });
  });

  it('reports no eligible Pages and provider failures without storing tokens', async () => {
    const owner = await signIn('oauthOwner');
    const none = await start(owner);
    fakeMeta({ pages: [{ ...newPage(), tasks: ['ANALYZE'] }] });
    const res = await owner.post(api('/oauth/meta/callback'), { state: none.state, code: 'x' });
    expect(res.body).toEqual({ outcome: 'no_pages', businessId: businesses.shop });

    const failed = await start(owner);
    fakeMeta({ pages: [], exchangeStatus: 400 });
    const rejected = await owner.post(api('/oauth/meta/callback'), {
      state: failed.state,
      code: 'used-code',
    });
    expect(rejected.status).toBe(502);
    expect(rejected.body.error.code).toBe('META_OAUTH_FAILED');
    expect(JSON.stringify(rejected.body)).not.toContain(APP_SECRET);
  });

  it('rechecks ownership when Meta redirects back (role revoked mid-flow)', async () => {
    const demoted = await signIn('oauthDemoted');
    const { state } = await start(demoted, businesses.demoted);
    await pool.execute(
      `UPDATE business_members SET role='manager' WHERE business_id=? AND user_id=?`,
      [businesses.demoted, users.oauthDemoted.id],
    );
    try {
      const { fetchImpl } = fakeMeta({ pages: [newPage()] });
      const res = await demoted.post(api('/oauth/meta/callback'), { state, code: 'x' });
      expect(res.status).toBe(403);
      expect(fetchImpl).not.toHaveBeenCalled();
      const [rows] = await pool.execute(
        `SELECT status FROM meta_oauth_flows WHERE business_id=? ORDER BY id DESC LIMIT 1`,
        [businesses.demoted],
      );
      expect(rows[0].status).toBe('failed');
    } finally {
      await pool.execute(
        `UPDATE business_members SET role='owner' WHERE business_id=? AND user_id=?`,
        [businesses.demoted, users.oauthDemoted.id],
      );
    }
  });

  it('never returns or stores tokens in plaintext', async () => {
    const owner = await signIn('oauthOwner');
    const page = newPage();
    const body = await authorize(owner, [page]);
    const text = JSON.stringify(body);
    for (const secret of [SHORT_TOKEN, LONG_TOKEN, pageToken(page.id), APP_SECRET]) {
      expect(text).not.toContain(secret);
    }
    expect(body.pages).toEqual([{ id: page.id, name: `Page ${page.id}`, connection: 'available' }]);
    const [rows] = await pool.execute(`SELECT pages_ciphertext FROM meta_oauth_flows WHERE id=?`, [
      body.flowId,
    ]);
    expect(rows[0].pages_ciphertext.toString('utf8')).not.toContain(pageToken(page.id));
    const [audit] = await pool.execute(
      `SELECT safe_metadata::text AS metadata FROM audit_logs WHERE business_id=?`,
      [businesses.shop],
    );
    expect(JSON.stringify(audit)).not.toContain('token-fixture');
  });
});

describe('Meta OAuth Page selection', () => {
  it('connects only a Page from the verified result, encrypts it and subscribes webhooks', async () => {
    const owner = await signIn('oauthOwner');
    const page = newPage();
    const body = await authorize(owner, [page]);
    const path = api(`/businesses/${businesses.shop}/channels/meta/oauth/${body.flowId}/pages`);

    const { calls } = fakeMeta({ pages: [] });
    const forged = await owner.post(path, { pageId: '999999999999' });
    expect(forged.status).toBe(400);
    expect(forged.body.error.code).toBe('PAGE_NOT_AUTHORIZED');
    expect((await owner.post(path, { pageId: 'abc' })).status).toBe(400);
    expect((await owner.post(path, { pageId: page.id, businessId: '1' })).status).toBe(400);

    const res = await owner.post(path, { pageId: page.id });
    expect(res.status).toBe(201);
    expect(res.body.channel).toMatchObject({
      pageId: page.id,
      status: 'connected',
      webhookSubscribed: true,
    });
    expect(JSON.stringify(res.body)).not.toContain('token-fixture');
    const subscribe = calls.find((call) => call.path.endsWith('/subscribed_apps'));
    expect(subscribe.method).toBe('POST');
    expect(subscribe.auth).toBe(`Bearer ${pageToken(page.id)}`);
    expect(subscribe.params.get('subscribed_fields')).toBe(
      'messages,message_echoes,message_deliveries,message_reads',
    );

    const [channels] = await pool.execute(
      `SELECT token_ciphertext, webhook_subscribed_at FROM channels WHERE business_id=? AND external_account_id=?`,
      [businesses.shop, page.id],
    );
    expect(channels[0].token_ciphertext.toString('utf8')).not.toContain('token-fixture');
    expect(channels[0].webhook_subscribed_at).not.toBeNull();
    const [flows] = await pool.execute(
      `SELECT status, pages_ciphertext FROM meta_oauth_flows WHERE id=?`,
      [body.flowId],
    );
    expect(flows[0]).toEqual({ status: 'completed', pages_ciphertext: null });

    const again = await owner.post(path, { pageId: page.id });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('OAUTH_FLOW_CLOSED');

    const listed = await owner.get(api(`/businesses/${businesses.shop}/channels`));
    expect(listed.body.oauthAvailable).toBe(true);
    expect(listed.body.channels.find((c) => c.pageId === page.id).webhookSubscribed).toBe(true);
  });

  it('scopes the flow to its business, user, session and role', async () => {
    const owner = await signIn('oauthOwner');
    const body = await authorize(owner, [newPage()]);
    const pageId = body.pages[0].id;
    const shopPath = api(`/businesses/${businesses.shop}/channels/meta/oauth/${body.flowId}/pages`);

    const other = await signIn('oauthOther');
    const crossTenant = api(
      `/businesses/${businesses.other}/channels/meta/oauth/${body.flowId}/pages`,
    );
    expect((await other.post(crossTenant, { pageId })).status).toBe(404);
    expect((await other.post(shopPath, { pageId })).status).toBe(404);
    expect((await (await signIn('oauthManager')).post(shopPath, { pageId })).status).toBe(403);
    expect((await (await signIn('oauthOwner')).post(shopPath, { pageId })).status).toBe(404);

    fakeMeta({ pages: [] });
    expect((await owner.post(shopPath, { pageId })).status).toBe(201);
  });

  it('refuses a Page already connected to another business (no channel hijack)', async () => {
    const page = newPage();
    const otherOwner = await signIn('oauthOther');
    const first = await authorize(otherOwner, [page], businesses.other);
    fakeMeta({ pages: [] });
    expect(
      (
        await otherOwner.post(
          api(`/businesses/${businesses.other}/channels/meta/oauth/${first.flowId}/pages`),
          { pageId: page.id },
        )
      ).status,
    ).toBe(201);

    const owner = await signIn('oauthOwner');
    const second = await authorize(owner, [page]);
    expect(second.pages[0].connection).toBe('other');
    fakeMeta({ pages: [] });
    const res = await owner.post(
      api(`/businesses/${businesses.shop}/channels/meta/oauth/${second.flowId}/pages`),
      { pageId: page.id },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAGE_ALREADY_CONNECTED');
    const [rows] = await pool.execute(
      `SELECT business_id FROM channels WHERE external_account_id=? AND status<>'disconnected'`,
      [page.id],
    );
    expect(rows.map((row) => String(row.business_id))).toEqual([businesses.other]);
  });

  it('lets only one of two concurrent connections of the same Page win', async () => {
    const page = newPage();
    const owner = await signIn('oauthOwner');
    const otherOwner = await signIn('oauthOther');
    const mine = await authorize(owner, [page]);
    const theirs = await authorize(otherOwner, [page], businesses.other);
    fakeMeta({ pages: [] });
    const results = await Promise.all([
      owner.post(api(`/businesses/${businesses.shop}/channels/meta/oauth/${mine.flowId}/pages`), {
        pageId: page.id,
      }),
      otherOwner.post(
        api(`/businesses/${businesses.other}/channels/meta/oauth/${theirs.flowId}/pages`),
        { pageId: page.id },
      ),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const [rows] = await pool.execute(
      `SELECT COUNT(*) AS count FROM channels WHERE external_account_id=? AND status<>'disconnected'`,
      [page.id],
    );
    expect(Number(rows[0].count)).toBe(1);
  });

  it('refuses an expired selection and scrubs the stored Pages', async () => {
    const owner = await signIn('oauthOwner');
    const body = await authorize(owner, [newPage()]);
    await pool.execute(
      `UPDATE meta_oauth_flows SET expires_at=clock_timestamp() - INTERVAL '1 second' WHERE id=?`,
      [body.flowId],
    );
    const res = await owner.post(
      api(`/businesses/${businesses.shop}/channels/meta/oauth/${body.flowId}/pages`),
      { pageId: body.pages[0].id },
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OAUTH_STATE_EXPIRED');
    const [rows] = await pool.execute(
      `SELECT status, pages_ciphertext FROM meta_oauth_flows WHERE id=?`,
      [body.flowId],
    );
    expect(rows[0]).toEqual({ status: 'expired', pages_ciphertext: null });
  });

  it('stops working when the session is revoked mid-flow', async () => {
    const owner = await signIn('oauthOwner');
    const body = await authorize(owner, [newPage()]);
    expect((await owner.post(api('/auth/logout'), {})).status).toBe(204);
    const res = await owner.post(
      api(`/businesses/${businesses.shop}/channels/meta/oauth/${body.flowId}/pages`),
      { pageId: body.pages[0].id },
    );
    expect(res.status).toBe(401);
  });

  it('cleans expired flows when a new one starts', async () => {
    await pool.execute(
      `UPDATE meta_oauth_flows SET expires_at=clock_timestamp() - INTERVAL '2 days'
        WHERE status IN ('completed','declined','failed','expired')`,
    );
    await start(await signIn('oauthOwner'));
    const [[{ old }]] = await pool.execute(
      `SELECT COUNT(*) AS old FROM meta_oauth_flows WHERE expires_at <= clock_timestamp() - INTERVAL '1 day'`,
    );
    expect(Number(old)).toBe(0);
  });
});

describe('disconnecting an OAuth-connected Page', () => {
  it('removes the webhook subscription and erases credentials', async () => {
    const owner = await signIn('oauthOwner');
    const page = newPage();
    const body = await authorize(owner, [page]);
    fakeMeta({ pages: [] });
    const connected = await owner.post(
      api(`/businesses/${businesses.shop}/channels/meta/oauth/${body.flowId}/pages`),
      { pageId: page.id },
    );
    const { calls } = fakeMeta({ pages: [] });
    const res = await owner.delete(
      api(`/businesses/${businesses.shop}/channels/${connected.body.channel.id}`),
    );
    expect(res.status).toBe(204);
    const unsubscribe = calls.find((call) => call.method === 'DELETE');
    expect(unsubscribe.path).toMatch(new RegExp(`/${page.id}/subscribed_apps$`));
    expect(unsubscribe.auth).toBe(`Bearer ${pageToken(page.id)}`);
    const [rows] = await pool.execute(
      `SELECT status, token_ciphertext, webhook_subscribed_at FROM channels WHERE id=?`,
      [connected.body.channel.id],
    );
    expect(rows[0]).toEqual({
      status: 'disconnected',
      token_ciphertext: null,
      webhook_subscribed_at: null,
    });
  });
});
