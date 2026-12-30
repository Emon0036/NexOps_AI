import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { io as createSocketClient } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/shared/logger.js';
import { attachRealtimeServer } from '../../src/realtime/socket.js';
import { processMetaWebhookBatch } from '../../src/modules/webhooks/metaWebhook.worker.js';
import { encryptPageToken } from '../../src/modules/messenger/messenger.crypto.js';
import { MetaApiError } from '../../src/modules/messenger/meta.client.js';
import { STRONG_PASSWORD, browser, buildDbApp, setCookie } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

const APP_SECRET = 'test-meta-app-secret';
const VERIFY_TOKEN = 'webhook-verify-token-0123456789-abcdefghijk';
const TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
const api = (path) => `/api/v1${path}`;

let pool;
let app;
let config;
let businessA;
let businessB;
let pageA;
let pageB;
const users = {};

function dbApp() {
  const result = buildDbApp(pool, {
    overrides: {
      META_APP_SECRET: APP_SECRET,
      META_WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN,
      TOKEN_ENCRYPTION_KEY: TOKEN_KEY,
    },
  });
  app = result.app;
  config = result.config;
}

async function register(name) {
  const client = await browser(app);
  const email = uniqueEmail(name);
  const response = await client.post(api('/auth/register'), {
    name,
    email,
    password: STRONG_PASSWORD,
  });
  expect(response.status).toBe(201);
  users[name] = { email, id: response.body.user.id };
  return client;
}

async function signIn(name) {
  const client = await browser(app);
  const response = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(response.status).toBe(200);
  return { client, response };
}

async function seedChannel(businessId, pageId) {
  const encrypted = encryptPageToken('test-page-token', TOKEN_KEY);
  const [result] = await pool.execute(
    `INSERT INTO channels
       (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
     VALUES (?,'facebook_messenger',?,?,?,?,?) RETURNING id`,
    [businessId, pageId, 'Test Page', encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
  );
  return { id: String(result.insertId), pageId };
}

function makePayload(pageId, senderId, messageId, text, { echo = false } = {}) {
  return {
    object: 'page',
    entry: [
      {
        id: pageId,
        messaging: [
          {
            sender: { id: echo ? pageId : senderId },
            recipient: { id: echo ? senderId : pageId },
            timestamp: Date.now(),
            message: { mid: messageId, text, ...(echo ? { is_echo: true } : {}) },
          },
        ],
      },
    ],
  };
}

function signedPost(targetApp, payload) {
  const raw = Buffer.from(JSON.stringify(payload));
  const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
  return request(targetApp)
    .post(api('/webhooks/meta'))
    .set('Content-Type', 'application/json')
    .set('X-Hub-Signature-256', signature)
    .send(raw.toString('utf8'));
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function openSocket(url, cookie, origin = 'http://localhost:5173') {
  return new Promise((resolve, reject) => {
    const socket = createSocketClient(url, {
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { Origin: origin, Cookie: cookie },
    });
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error('Socket.IO connection timed out.'));
    }, 3000);
    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

async function joined(socket, businessId) {
  return new Promise((resolve) => {
    socket.emit('business:join', { businessId }, resolve);
  });
}

async function waitFor(check, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Socket authorization state did not update in time.');
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  dbApp();
  const ownerA = await register('webhookOwnerA');
  const ownerB = await register('webhookOwnerB');
  const businessAResponse = await ownerA.post(api('/businesses'), { name: 'Webhook Shop A' });
  const businessBResponse = await ownerB.post(api('/businesses'), { name: 'Webhook Shop B' });
  businessA = businessAResponse.body.business.id;
  businessB = businessBResponse.body.business.id;
  pageA = await seedChannel(businessA, '610000001');
  pageB = await seedChannel(businessB, '610000002');
  await register('webhookViewer');
  await register('webhookAgent');
  await pool.execute(
    `INSERT INTO business_members (business_id,user_id,role,status)
     VALUES (?,?,'viewer','active'), (?,?,'agent','active')`,
    [businessA, users.webhookViewer.id, businessA, users.webhookAgent.id],
  );
}, 60_000);

beforeEach(() => dbApp());

afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Meta webhook intake and durable worker', () => {
  it('deduplicates retries and persists messages only under the verified Page tenant', async () => {
    const payload = {
      object: 'page',
      entry: [
        ...makePayload(pageA.pageId, '710000001', 'mid-a-1', 'Message for A').entry,
        ...makePayload(pageB.pageId, '720000001', 'mid-b-1', 'Message for B').entry,
        ...makePayload('619999999', '730000001', 'mid-unknown', 'Unknown Page').entry,
      ],
    };
    expect((await signedPost(app, payload)).status).toBe(200);
    expect((await signedPost(app, payload)).status).toBe(200);

    const [queued] = await pool.execute(
      'SELECT business_id, channel_id, provider_message_id, status FROM meta_webhook_events ORDER BY id',
    );
    expect(queued).toEqual([
      {
        business_id: businessA,
        channel_id: pageA.id,
        provider_message_id: 'mid-a-1',
        status: 'pending',
      },
      {
        business_id: businessB,
        channel_id: pageB.id,
        provider_message_id: 'mid-b-1',
        status: 'pending',
      },
    ]);

    expect(await processMetaWebhookBatch({ db: pool })).toMatchObject({
      claimed: 2,
      processed: 2,
      ignored: 0,
    });
    const [messages] = await pool.execute(
      `SELECT m.business_id, m.direction, m.message_text
         FROM messages m ORDER BY m.business_id`,
    );
    expect(messages).toEqual([
      { business_id: businessA, direction: 'inbound', message_text: 'Message for A' },
      { business_id: businessB, direction: 'inbound', message_text: 'Message for B' },
    ]);
  });

  it('deduplicates echoes and does not create inbox rows for disconnected Pages', async () => {
    const echo = makePayload(pageA.pageId, '710000002', 'mid-echo', 'A Page reply', { echo: true });
    expect((await signedPost(app, echo)).status).toBe(200);
    expect((await signedPost(app, echo)).status).toBe(200);
    expect(await processMetaWebhookBatch({ db: pool })).toMatchObject({ processed: 1 });
    const [echoRows] = await pool.execute(
      `SELECT direction, delivery_status FROM messages WHERE external_message_id='mid-echo'`,
    );
    expect(echoRows).toEqual([{ direction: 'outbound', delivery_status: 'accepted' }]);

    const disconnected = await seedChannel(businessA, '610000003');
    await pool.execute(
      `UPDATE channels SET status='disconnected', token_ciphertext=NULL, token_nonce=NULL,
         token_auth_tag=NULL WHERE id=?`,
      [disconnected.id],
    );
    const payload = makePayload(disconnected.pageId, '710000003', 'mid-disconnected', 'Ignored');
    expect((await signedPost(app, payload)).status).toBe(200);
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM meta_webhook_events WHERE provider_message_id=?',
      ['mid-disconnected'],
    );
    expect(Number(count)).toBe(0);
  });

  it('reclaims an expired worker lease after restart and ignores a Page disconnected after intake', async () => {
    const payload = makePayload(pageA.pageId, '710000004', 'mid-restart', 'Restart-safe');
    expect((await signedPost(app, payload)).status).toBe(200);
    await pool.execute(
      `UPDATE meta_webhook_events
          SET status='processing', lease_expires_at=clock_timestamp() - INTERVAL '1 second'
        WHERE provider_message_id='mid-restart'`,
    );
    expect(await processMetaWebhookBatch({ db: pool })).toMatchObject({ processed: 1 });

    const queued = makePayload(pageA.pageId, '710000005', 'mid-disconnect-race', 'Must not import');
    expect((await signedPost(app, queued)).status).toBe(200);
    await pool.execute(
      `UPDATE channels SET status='disconnected', token_ciphertext=NULL, token_nonce=NULL,
         token_auth_tag=NULL WHERE id=?`,
      [pageA.id],
    );
    expect(await processMetaWebhookBatch({ db: pool })).toMatchObject({ ignored: 1 });
    const [[{ count }]] = await pool.execute(
      'SELECT COUNT(*) AS count FROM messages WHERE external_message_id=?',
      ['mid-disconnect-race'],
    );
    expect(Number(count)).toBe(0);
  });
});

describe('Socket.IO authorization', () => {
  it('requires an allowed origin and active session, limits joins to inbox members, and revokes sessions', async () => {
    const { response: loginResponse } = await signIn('webhookOwnerA');
    const access = setCookie(loginResponse, 'nexops_access')?.value;
    expect(access).toBeTruthy();

    const server = createServer(app);
    const logger = createLogger(config);
    const realtime = attachRealtimeServer(server, {
      config,
      db: pool,
      logger,
      revalidateIntervalMs: 25,
    });
    const url = await listen(server);
    let socket;
    try {
      await expect(openSocket(url, '')).rejects.toBeDefined();
      await expect(
        openSocket(url, `nexops_access=${access}`, 'https://not-allowed.example'),
      ).rejects.toBeDefined();
      socket = await openSocket(url, `nexops_access=${access}`);
      expect(await joined(socket, businessA)).toEqual({ ok: true });
      expect(await joined(socket, businessB)).toEqual({ ok: false, code: 'NOT_FOUND' });

      const viewerLogin = await signIn('webhookViewer');
      const viewerCookie = setCookie(viewerLogin.response, 'nexops_access')?.value;
      const viewer = await openSocket(url, `nexops_access=${viewerCookie}`);
      try {
        expect(await joined(viewer, businessA)).toEqual({ ok: false, code: 'FORBIDDEN' });
      } finally {
        viewer.close();
      }

      const agentLogin = await signIn('webhookAgent');
      const agentCookie = setCookie(agentLogin.response, 'nexops_access')?.value;
      const agent = await openSocket(url, `nexops_access=${agentCookie}`);
      try {
        expect(await joined(agent, businessA)).toEqual({ ok: true });
        await pool.execute(
          `UPDATE business_members SET status='revoked' WHERE business_id=? AND user_id=?`,
          [businessA, users.webhookAgent.id],
        );
        await waitFor(() => {
          const serverSocket = realtime.io.sockets.sockets.get(agent.id);
          return serverSocket && !serverSocket.rooms.has(`inbox:${businessA}`);
        });
      } finally {
        agent.close();
      }

      await pool.execute(
        `UPDATE sessions SET revoked_at=clock_timestamp(), revoked_reason='logout'
          WHERE user_id=? AND revoked_at IS NULL`,
        [users.webhookOwnerA.id],
      );
      await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Revoked session remained connected.')),
          2000,
        );
        socket.once('disconnect', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } finally {
      socket?.close();
      await new Promise((resolve) => realtime.close(resolve));
    }
  });

  it('pushes a processed webhook only to the owning business inbox, without message content', async () => {
    const ownerA = await signIn('webhookOwnerA');
    const ownerB = await signIn('webhookOwnerB');
    const cookieA = setCookie(ownerA.response, 'nexops_access')?.value;
    const cookieB = setCookie(ownerB.response, 'nexops_access')?.value;
    const server = createServer(app);
    const realtime = attachRealtimeServer(server, {
      config,
      db: pool,
      logger: createLogger(config),
    });
    const url = await listen(server);
    const socketA = await openSocket(url, `nexops_access=${cookieA}`);
    const socketB = await openSocket(url, `nexops_access=${cookieB}`);
    try {
      expect(await joined(socketA, businessA)).toEqual({ ok: true });
      expect(await joined(socketB, businessB)).toEqual({ ok: true });
      const livePage = await seedChannel(businessA, '610000011');
      const receivedA = [];
      const receivedB = [];
      socketA.on('inbox:updated', (event) => receivedA.push(event));
      socketB.on('inbox:updated', (event) => receivedB.push(event));

      const payload = makePayload(livePage.pageId, '710000090', 'mid-realtime-1', 'Live for A');
      expect((await signedPost(app, payload)).status).toBe(200);
      expect(await processMetaWebhookBatch({ db: pool, io: realtime.io })).toMatchObject({
        processed: 1,
      });

      await waitFor(() => receivedA.length === 1);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(receivedB).toEqual([]);
      const [[message]] = await pool.execute(
        "SELECT id, conversation_id FROM messages WHERE external_message_id='mid-realtime-1'",
      );
      expect(receivedA[0]).toEqual({
        businessId: businessA,
        conversationId: String(message.conversation_id),
        messageId: String(message.id),
      });
      expect(JSON.stringify(receivedA[0])).not.toContain('Live for A');
    } finally {
      socketA.close();
      socketB.close();
      await new Promise((resolve) => realtime.close(resolve));
    }
  });
});

describe('Messenger contact names from the Meta User Profile API', () => {
  let profilePage;
  beforeAll(async () => {
    profilePage = await seedChannel(businessA, '610000012');
  });

  async function contact(senderId) {
    const [[row]] = await pool.execute(
      `SELECT display_name, profile_checked_at FROM channel_contacts
        WHERE business_id=? AND external_user_id=?`,
      [businessA, senderId],
    );
    return row;
  }

  async function deliver(senderId, mid, metaClient) {
    const payload = makePayload(profilePage.pageId, senderId, mid, 'Hello');
    expect((await signedPost(app, payload)).status).toBe(200);
    return processMetaWebhookBatch({ db: pool, config, metaClient });
  }

  it('stores the name once, with the Page token, and does not ask again for every message', async () => {
    const getUserName = vi.fn(async () => 'Ada Lovelace');
    expect(await deliver('710000100', 'mid-profile-1', { getUserName })).toMatchObject({
      processed: 1,
    });
    expect(getUserName).toHaveBeenCalledWith('710000100', 'test-page-token');
    expect(await contact('710000100')).toMatchObject({ display_name: 'Ada Lovelace' });

    await deliver('710000100', 'mid-profile-2', { getUserName });
    expect(getUserName).toHaveBeenCalledTimes(1);
  });

  it('keeps the fallback name when Meta refuses, and retries later only after a transient error', async () => {
    const refused = vi.fn(async () => {
      throw new MetaApiError(400, '100');
    });
    expect(await deliver('710000101', 'mid-profile-3', { getUserName: refused })).toMatchObject({
      processed: 1,
      retried: 0,
    });
    const afterRefusal = await contact('710000101');
    expect(afterRefusal.display_name).toBe('Messenger user');
    expect(afterRefusal.profile_checked_at).not.toBeNull();

    const transient = vi.fn(async () => {
      throw new MetaApiError(0, 'META_UNAVAILABLE', true);
    });
    expect(await deliver('710000102', 'mid-profile-4', { getUserName: transient })).toMatchObject({
      processed: 1,
      retried: 0,
    });
    expect(await contact('710000102')).toMatchObject({
      display_name: 'Messenger user',
      profile_checked_at: null,
    });
    const [[event]] = await pool.execute(
      "SELECT status FROM meta_webhook_events WHERE status IN ('pending','processing','failed') LIMIT 1",
    );
    expect(event).toBeUndefined();
  });

  it('does not look up names for echoes of Page replies', async () => {
    const getUserName = vi.fn(async () => 'Should not be used');
    const echo = makePayload(profilePage.pageId, '710000103', 'mid-profile-echo', 'Reply', {
      echo: true,
    });
    expect((await signedPost(app, echo)).status).toBe(200);
    await processMetaWebhookBatch({ db: pool, config, metaClient: { getUserName } });
    expect(getUserName).not.toHaveBeenCalled();
  });
});

describe('Messenger delivery and read receipts', () => {
  const customer = '790000001';
  let receiptPageA;
  let receiptPageB;

  beforeAll(async () => {
    receiptPageA = await seedChannel(businessA, '610000201');
    receiptPageB = await seedChannel(businessB, '610000202');
  });

  function receiptPayload(pageId, senderId, kind, watermark, recipientId = pageId) {
    return {
      object: 'page',
      entry: [
        {
          id: pageId,
          time: Date.now(),
          messaging: [
            {
              sender: { id: senderId },
              recipient: { id: recipientId },
              ...(kind === 'read' ? { timestamp: watermark } : {}),
              [kind]: { watermark, ...(kind === 'delivery' ? { mids: ['mid-any'] } : {}) },
            },
          ],
        },
      ],
    };
  }

  async function conversationFor(page, businessId, mid) {
    expect((await signedPost(app, makePayload(page.pageId, customer, mid, 'Hi'))).status).toBe(200);
    await processMetaWebhookBatch({ db: pool });
    const [[row]] = await pool.execute(
      `SELECT c.id FROM conversations c
         JOIN channel_contacts cc ON cc.business_id=c.business_id AND cc.id=c.contact_id
        WHERE c.business_id=? AND c.channel_id=? AND cc.external_user_id=?`,
      [businessId, page.id, customer],
    );
    return String(row.id);
  }

  async function reply(businessId, conversationId, label, status, sentAt) {
    const [result] = await pool.execute(
      `INSERT INTO messages
         (business_id,conversation_id,external_message_id,direction,message_text,sent_at,delivery_status)
       VALUES (?,?,?,'outbound',?,?,?) RETURNING id`,
      [businessId, conversationId, `mid-${label}`, label, sentAt, status],
    );
    return String(result.insertId);
  }

  async function statusOf(id) {
    const [[row]] = await pool.execute('SELECT delivery_status FROM messages WHERE id=?', [id]);
    return row.delivery_status;
  }

  it('moves replies forward to delivered then seen, only in the receiving business', async () => {
    const conversationA = await conversationFor(receiptPageA, businessA, 'mid-receipt-in-a');
    const conversationB = await conversationFor(receiptPageB, businessB, 'mid-receipt-in-b');
    const base = Date.now() - 60_000;
    const before = new Date(base);
    const after = new Date(base + 30_000);
    const accepted = await reply(businessA, conversationA, 'r-accepted', 'accepted', before);
    const later = await reply(businessA, conversationA, 'r-later', 'accepted', after);
    const pending = await reply(businessA, conversationA, 'r-pending', 'pending', before);
    const failed = await reply(businessA, conversationA, 'r-failed', 'failed', before);
    const unknown = await reply(businessA, conversationA, 'r-unknown', 'unknown', before);
    const otherTenant = await reply(businessB, conversationB, 'r-other', 'accepted', before);
    const watermark = base + 10_000;

    const emit = vi.fn();
    const io = { to: vi.fn(() => ({ emit })) };
    const delivery = receiptPayload(receiptPageA.pageId, customer, 'delivery', watermark);
    expect((await signedPost(app, delivery)).status).toBe(200);
    expect((await signedPost(app, delivery)).status).toBe(200);
    expect(await processMetaWebhookBatch({ db: pool, io })).toMatchObject({
      claimed: 1,
      processed: 1,
    });
    expect(await statusOf(accepted)).toBe('delivered');
    expect(await statusOf(later)).toBe('accepted');
    expect(await statusOf(pending)).toBe('pending');
    expect(await statusOf(failed)).toBe('failed');
    expect(await statusOf(unknown)).toBe('unknown');
    expect(await statusOf(otherTenant)).toBe('accepted');
    expect(io.to).toHaveBeenCalledWith(`inbox:${businessA}`);
    expect(emit).toHaveBeenCalledWith('inbox:updated', {
      businessId: businessA,
      conversationId: conversationA,
    });

    const read = receiptPayload(receiptPageA.pageId, customer, 'read', base + 40_000);
    expect((await signedPost(app, read)).status).toBe(200);
    await processMetaWebhookBatch({ db: pool });
    expect(await statusOf(accepted)).toBe('read');
    expect(await statusOf(later)).toBe('read');
    expect(await statusOf(pending)).toBe('pending');
    expect(await statusOf(otherTenant)).toBe('accepted');

    // A late delivery receipt or Page echo never moves a seen reply back.
    const lateDelivery = receiptPayload(receiptPageA.pageId, customer, 'delivery', base + 41_000);
    expect((await signedPost(app, lateDelivery)).status).toBe(200);
    const echo = makePayload(receiptPageA.pageId, customer, 'mid-r-accepted', 'r-accepted', {
      echo: true,
    });
    expect((await signedPost(app, echo)).status).toBe(200);
    await processMetaWebhookBatch({ db: pool });
    expect(await statusOf(accepted)).toBe('read');

    const [[queue]] = await pool.execute(
      `SELECT COUNT(*) AS open_events FROM meta_webhook_events
        WHERE status IN ('pending','processing','failed')`,
    );
    expect(Number(queue.open_events)).toBe(0);
  });

  it('does not queue receipts for unknown Pages, wrong recipients or malformed watermarks', async () => {
    const [[{ total: start }]] = await pool.execute(
      'SELECT COUNT(*) AS total FROM meta_webhook_events',
    );
    const ignored = [
      receiptPayload('619999999', customer, 'delivery', Date.now()),
      receiptPayload(receiptPageA.pageId, customer, 'read', Date.now(), receiptPageB.pageId),
      receiptPayload(receiptPageA.pageId, receiptPageA.pageId, 'read', Date.now()),
      receiptPayload(receiptPageA.pageId, customer, 'delivery', 'soon'),
      receiptPayload(receiptPageA.pageId, customer, 'read', -5),
    ];
    for (const payload of ignored) expect((await signedPost(app, payload)).status).toBe(200);
    const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM meta_webhook_events');
    expect(Number(total)).toBe(Number(start));

    const unsigned = receiptPayload(receiptPageA.pageId, customer, 'read', Date.now());
    const response = await request(app)
      .post(api('/webhooks/meta'))
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${'0'.repeat(64)}`)
      .send(JSON.stringify(unsigned));
    expect(response.status).toBe(401);
  });

  it('finishes a receipt with nothing to update without touching other conversations', async () => {
    const stranger = receiptPayload(receiptPageA.pageId, '799999999', 'read', Date.now());
    expect((await signedPost(app, stranger)).status).toBe(200);
    const emit = vi.fn();
    expect(await processMetaWebhookBatch({ db: pool, io: { to: () => ({ emit }) } })).toMatchObject(
      { processed: 1, retried: 0 },
    );
    expect(emit).not.toHaveBeenCalled();
  });
});
