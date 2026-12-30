import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptPageToken } from '../../src/modules/messenger/messenger.crypto.js';
import { syncChannel } from '../../src/modules/messenger/messenger.service.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

const KEY = Buffer.alloc(32, 9).toString('base64');
const TEST_PAGE_TOKEN = 'fixed-test-page-token';
const api = (path) => `/api/v1${path}`;
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let pool;
let app;
let pageSequence = 100000;
let conversationSequence = 200000;
const users = {};
const businesses = {};
const pageConfig = {
  TOKEN_ENCRYPTION_KEY: KEY,
  META_TEST_PAGE_ID: '123456789',
  META_TEST_PAGE_ACCESS_TOKEN: TEST_PAGE_TOKEN,
};

function dbApp() {
  return buildDbApp(pool, { overrides: pageConfig });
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

async function seedChannel(businessId = businesses.owner) {
  const pageId = String(pageSequence++);
  const encrypted = encryptPageToken(TEST_PAGE_TOKEN, KEY);
  const [result] = await pool.execute(
    `INSERT INTO channels
       (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
     VALUES (?,'facebook_messenger',?,?,?,?,?) RETURNING id`,
    [businessId, pageId, 'Test Page', encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
  );
  return { id: String(result.insertId), pageId };
}

async function seedConversation(channel, { inboundAt = new Date() } = {}) {
  const externalConversationId = `remote-${conversationSequence++}`;
  const [contact] = await pool.execute(
    `INSERT INTO channel_contacts (business_id,channel_id,external_user_id,display_name)
     VALUES (?,?,?,?) RETURNING id`,
    [businesses.owner, channel.id, `person-${conversationSequence}`, 'Test Customer'],
  );
  const [conversation] = await pool.execute(
    `INSERT INTO conversations (business_id,channel_id,contact_id,external_conversation_id,last_message_at)
     VALUES (?,?,?,?,?) RETURNING id`,
    [businesses.owner, channel.id, contact.insertId, externalConversationId, inboundAt],
  );
  await pool.execute(
    `INSERT INTO messages
       (business_id,conversation_id,external_message_id,direction,message_text,sender_name,sent_at,delivery_status)
     VALUES (?, ?, ?, 'inbound', 'Hello from the customer', 'Test Customer', ?, 'received')`,
    [businesses.owner, conversation.insertId, `inbound-${conversationSequence}`, inboundAt],
  );
  return String(conversation.insertId);
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  ({ app } = dbApp());
  for (const name of ['messengerOwner', 'messengerOutside', 'messengerAgent', 'messengerViewer']) {
    await register(name);
  }
  businesses.owner = await createBusiness(await signIn('messengerOwner'), 'Messenger Shop');
  businesses.outside = await createBusiness(
    await signIn('messengerOutside'),
    'Other Messenger Shop',
  );
  for (const [name, role] of [
    ['messengerAgent', 'agent'],
    ['messengerViewer', 'viewer'],
  ]) {
    await pool.execute(
      "INSERT INTO business_members (business_id,user_id,role,status) VALUES (?,?,?,'active')",
      [businesses.owner, users[name].id, role],
    );
  }
}, 60_000);

beforeEach(() => {
  ({ app } = dbApp());
});

afterAll(async () => {
  vi.unstubAllGlobals();
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('Messenger inbox API against Postgres', () => {
  it('keeps Page credentials private and enforces business and role scope', async () => {
    const channel = await seedChannel();
    const owner = await signIn('messengerOwner');
    const listed = await owner.get(api(`/businesses/${businesses.owner}/channels`));
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({
      setupAvailable: true,
      channels: [{ id: channel.id, pageId: channel.pageId, status: 'connected' }],
    });
    expect(JSON.stringify(listed.body)).not.toContain(TEST_PAGE_TOKEN);
    expect((await owner.get(api(`/businesses/${businesses.outside}/channels`))).status).toBe(404);
    expect(
      (await (await signIn('messengerViewer')).get(api(`/businesses/${businesses.owner}/channels`)))
        .status,
    ).toBe(403);
  });

  it('refuses Page reuse across tenants using the database uniqueness constraint', async () => {
    const channel = await seedChannel();
    const encrypted = encryptPageToken(TEST_PAGE_TOKEN, KEY);
    await expect(
      pool.execute(
        `INSERT INTO channels
           (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
         VALUES (?,'facebook_messenger',?,?,?,?,?)`,
        [
          businesses.outside,
          channel.pageId,
          'Duplicate Page',
          encrypted.ciphertext,
          encrypted.nonce,
          encrypted.authTag,
        ],
      ),
    ).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
  });

  it('marks inbound messages read, updates status, and hides conversations from other tenants', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel);
    const owner = await signIn('messengerOwner');
    const agent = await signIn('messengerAgent');
    const path = api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`);

    expect((await owner.get(api(`/businesses/${businesses.outside}/conversations`))).status).toBe(
      404,
    );
    expect((await agent.get(path)).status).toBe(200);
    const [unread] = await pool.execute(
      `SELECT read_at FROM messages WHERE business_id=? AND conversation_id=?`,
      [businesses.owner, conversationId],
    );
    expect(unread[0].read_at).not.toBeNull();

    const status = await owner.patch(
      api(`/businesses/${businesses.owner}/conversations/${conversationId}/status`),
      { status: 'resolved' },
    );
    expect(status.status).toBe(200);
    expect(status.body.conversation.status).toBe('resolved');
    expect(
      (
        await owner.get(
          api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`),
        )
      ).status,
    ).toBe(200);
  });

  it('blocks replies outside the 24-hour window before contacting Meta', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel, {
      inboundAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    });
    const fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);
    const owner = await signIn('messengerOwner');
    const res = await owner.post(
      api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`),
      { text: 'Late reply', clientRequestId: '51e16b63-7d68-438c-a183-44c99ae03a35' },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MESSAGING_WINDOW_CLOSED');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('accepts a reply when Meta stamped the customer message slightly ahead of this clock', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel, {
      inboundAt: new Date(Date.now() + 2000),
    });
    const fetchImpl = vi.fn(async () => json({ message_id: 'meta-message-skew' }));
    vi.stubGlobal('fetch', fetchImpl);
    const owner = await signIn('messengerOwner');
    const res = await owner.post(
      api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`),
      { text: 'Quick reply', clientRequestId: '7a0c6f2e-3b1d-4c8e-9f5a-2d4b6e8c0a13' },
    );
    expect(res.status).toBe(201);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refuses a customer message time far in the future before contacting Meta', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel, {
      inboundAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    const fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);
    const owner = await signIn('messengerOwner');
    const res = await owner.post(
      api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`),
      { text: 'Future reply', clientRequestId: '0d9e8f7a-6b5c-4d3e-8f1a-9b8c7d6e5f40' },
    );
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MESSAGING_WINDOW_CLOSED');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('submits a human reply once and returns the original on an idempotent retry', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel);
    const fetchImpl = vi.fn(async () => json({ message_id: 'meta-message-1' }));
    vi.stubGlobal('fetch', fetchImpl);
    const owner = await signIn('messengerOwner');
    const path = api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`);
    const body = {
      text: 'Thanks for your message',
      clientRequestId: 'be4d0750-c5de-4482-b31d-c0c975e4e63e',
    };

    const sent = await owner.post(path, body);
    expect(sent.status).toBe(201);
    expect(sent.body.message.deliveryStatus).toBe('accepted');
    expect(sent.body.deliveryNote).toMatch(/delivery to the recipient is not confirmed/i);
    const retry = await owner.post(path, body);
    expect(retry.status).toBe(201);
    expect(retry.body.duplicateRequest).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${TEST_PAGE_TOKEN}`);
  });

  it('records an ambiguous send and does not resend it on retry', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel);
    const fetchImpl = vi.fn(async () => {
      throw new Error('test timeout');
    });
    vi.stubGlobal('fetch', fetchImpl);
    const owner = await signIn('messengerOwner');
    const path = api(`/businesses/${businesses.owner}/conversations/${conversationId}/messages`);
    const body = {
      text: 'Potentially delivered',
      clientRequestId: 'a7d584f5-634c-4160-983c-3a4f38ad08c8',
    };

    const failed = await owner.post(path, body);
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe('MESSAGE_DELIVERY_UNKNOWN');
    expect((await owner.post(path, body)).body.message.deliveryStatus).toBe('unknown');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const inbox = await owner.get(api(`/businesses/${businesses.owner}/conversations`));
    const mine = inbox.body.conversations.find((item) => item.id === conversationId);
    expect(mine.hasUnknownDelivery).toBe(true);
  });

  it('syncs conversations and messages idempotently and marks rejected tokens invalid', async () => {
    const channel = await seedChannel();
    const owner = await signIn('messengerOwner');
    const updatedAt = new Date().toISOString();
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes('/conversations?')) {
        return json({
          data: [
            {
              id: 'remote-conversation-1',
              updated_time: updatedAt,
              participants: {
                data: [
                  { id: channel.pageId, name: 'Test Page' },
                  { id: 'person-1', name: 'Remote Customer' },
                ],
              },
            },
          ],
        });
      }
      return json({
        data: [
          {
            id: 'remote-message-1',
            message: 'Customer question',
            from: { id: 'person-1', name: 'Remote Customer' },
            created_time: updatedAt,
          },
          {
            id: 'remote-message-2',
            message: 'Page response',
            from: { id: channel.pageId, name: 'Test Page' },
            created_time: updatedAt,
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchImpl);
    const path = api(`/businesses/${businesses.owner}/channels/${channel.id}/sync`);
    // The Page reply is the newest message, so nothing is handed to the auto-pilot; the
    // second sync imports nothing new.
    expect((await owner.post(path)).body).toEqual({
      conversations: 1,
      messages: 2,
      newMessages: 2,
      autopilotTriggered: 0,
    });
    expect((await owner.post(path)).body).toEqual({
      conversations: 1,
      messages: 2,
      newMessages: 0,
      autopilotTriggered: 0,
    });
    const [conversations] = await pool.execute(
      'SELECT id FROM conversations WHERE business_id=? AND external_conversation_id=?',
      [businesses.owner, 'remote-conversation-1'],
    );
    const [messages] = await pool.execute(
      'SELECT id FROM messages WHERE business_id=? AND conversation_id=?',
      [businesses.owner, conversations[0].id],
    );
    expect(messages).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(4);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: { code: 190, message: 'Invalid token' } }, 400)),
    );
    const rejected = await owner.post(path);
    expect(rejected.status).toBe(502);
    expect(rejected.body.error.code).toBe('META_AUTH_FAILED');
    const [rows] = await pool.execute('SELECT status FROM channels WHERE id=?', [channel.id]);
    expect(rows[0].status).toBe('invalid');
  });

  it('starts the auto-pilot when Meta stamps the conversation with its newest message time', async () => {
    const channel = await seedChannel();
    // Real Meta data: updated_time equals the newest message's created_time, to the second.
    const sentAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    const metaClient = (messages) => ({
      listConversations: async () => [
        {
          id: `remote-stamp-${channel.id}`,
          updatedAt: sentAt.toISOString(),
          participants: [
            { id: channel.pageId, name: 'Test Page' },
            { id: 'person-stamp', name: 'Customer' },
          ],
        },
      ],
      listMessages: async () => messages,
    });
    const inbound = {
      id: `stamp-in-${channel.id}`,
      text: 'Is this in stock?',
      senderId: 'person-stamp',
      senderName: 'Customer',
      sentAt: sentAt.toISOString(),
    };
    const older = {
      ...inbound,
      id: `stamp-old-${channel.id}`,
      text: 'Hello',
      sentAt: new Date(sentAt.valueOf() - 5000).toISOString(),
    };
    const config = { messenger: { tokenEncryptionKey: KEY, graphApiVersion: 'v27.0' } };
    const onNewInbound = vi.fn();
    const sync = () =>
      syncChannel(pool, config, { businessId: businesses.owner }, channel.id, {
        metaClient: metaClient([inbound, older]), // Meta lists the newest message first.
        onNewInbound,
      });
    expect(await sync()).toMatchObject({ newMessages: 2, autopilotTriggered: 1 });
    const [[row]] = await pool.execute('SELECT id FROM messages WHERE external_message_id=?', [
      inbound.id,
    ]);
    expect(onNewInbound).toHaveBeenCalledWith(
      expect.objectContaining({ messageId: String(row.id) }),
    );
    // Seen before: the next scan must not answer it again, nor rewrite unchanged history.
    let writes = 0;
    const getConnection = pool.getConnection.bind(pool);
    const spy = vi.spyOn(pool, 'getConnection').mockImplementation(async () => {
      const conn = await getConnection();
      return new Proxy(conn, {
        get(target, key) {
          const value = target[key];
          if (typeof value !== 'function') return value;
          return (...args) => {
            if (key === 'execute' && /INSERT INTO messages/.test(args[0])) writes += 1;
            return value.apply(target, args);
          };
        },
      });
    });
    expect(await sync()).toMatchObject({ messages: 2, newMessages: 0, autopilotTriggered: 0 });
    expect(writes).toBe(0);
    // An edited copy is still picked up.
    inbound.text = 'Is this in stock today?';
    expect(await sync()).toMatchObject({ newMessages: 0, autopilotTriggered: 0 });
    const [texts] = await pool.execute(
      'SELECT message_text FROM messages WHERE external_message_id IN (?,?) ORDER BY sent_at',
      [older.id, inbound.id],
    );
    expect(texts.map((message) => message.message_text)).toEqual(['Hello', inbound.text]);
    expect(writes).toBe(1);
    spy.mockRestore();
  });

  it('defaults Pages to auto scan and lets managers switch to manual and back', async () => {
    const channel = await seedChannel();
    const owner = await signIn('messengerOwner');
    const agent = await signIn('messengerAgent');
    const listed = await owner.get(api(`/businesses/${businesses.owner}/channels`));
    const mine = listed.body.channels.find((item) => item.id === channel.id);
    expect(mine.scanMode).toBe('auto');

    const path = api(`/businesses/${businesses.owner}/channels/${channel.id}/scan-mode`);
    // Agents can reply but cannot change how the Page is scanned.
    expect((await agent.patch(path, { scanMode: 'manual' })).status).toBe(403);
    const manual = await owner.patch(path, { scanMode: 'manual' });
    expect(manual.status).toBe(200);
    expect(manual.body).toEqual({ channel: { id: channel.id, scanMode: 'manual' } });
    // Stamp an attempt, then switch back: auto must be due immediately.
    await pool.execute('UPDATE channels SET last_scan_attempt_at=clock_timestamp() WHERE id=?', [
      channel.id,
    ]);
    expect((await owner.patch(path, { scanMode: 'auto' })).status).toBe(200);
    const [rows] = await pool.execute(
      'SELECT scan_mode, last_scan_attempt_at FROM channels WHERE id=?',
      [channel.id],
    );
    expect(rows[0].scan_mode).toBe('auto');
    expect(rows[0].last_scan_attempt_at).toBeNull();
    // Another business cannot see or change this Page.
    const outside = await signIn('messengerOutside');
    expect(
      (
        await outside.patch(
          api(`/businesses/${businesses.outside}/channels/${channel.id}/scan-mode`),
          { scanMode: 'manual' },
        )
      ).status,
    ).toBe(404);
    expect((await owner.patch(path, { scanMode: 'sometimes' })).status).toBe(400);
  });

  it('persists unknown-delivery review and reconciles the copy Meta actually sent', async () => {
    const channel = await seedChannel();
    const conversationId = await seedConversation(channel);
    const owner = await signIn('messengerOwner');
    const agent = await signIn('messengerAgent');
    const insertUnknown = (text) =>
      pool.execute(
        `INSERT INTO messages
           (business_id,conversation_id,direction,message_text,sender_name,sent_at,delivery_status)
         VALUES (?,?,'outbound',?,'Owner',clock_timestamp(),'unknown')`,
        [businesses.owner, conversationId, text],
      );
    await insertUnknown('Check me in Meta');

    const listed = await owner.get(api(`/businesses/${businesses.owner}/conversations`));
    const row = listed.body.conversations.find((item) => item.id === conversationId);
    expect(row.hasUnknownDelivery).toBe(true);
    expect(row.unknownDeliveryText).toBe('Check me in Meta');
    expect(row.unknownDeliveryAt).toBeTruthy();

    const ackPath = api(
      `/businesses/${businesses.owner}/conversations/${conversationId}/unknown-delivery/acknowledge`,
    );
    expect((await agent.post(ackPath)).status).toBe(403);
    const outside = await signIn('messengerOutside');
    expect(
      (
        await outside.post(
          api(
            `/businesses/${businesses.outside}/conversations/${conversationId}/unknown-delivery/acknowledge`,
          ),
        )
      ).status,
    ).toBe(404);
    expect((await owner.post(ackPath)).body).toEqual({
      acknowledged: 1,
      hasUnknownDelivery: false,
    });
    // Idempotent, and the warning stays gone.
    expect((await owner.post(ackPath)).body).toEqual({
      acknowledged: 0,
      hasUnknownDelivery: false,
    });
    const after = await owner.get(api(`/businesses/${businesses.owner}/conversations`));
    expect(
      after.body.conversations.find((item) => item.id === conversationId).hasUnknownDelivery,
    ).toBe(false);

    // A later unconfirmed reply warns again, then sync reconciles Meta's actual copy into it
    // instead of inserting a duplicate. It lives in the conversation sync will import into.
    const [contact] = await pool.execute(
      `INSERT INTO channel_contacts (business_id,channel_id,external_user_id,display_name)
       VALUES (?,?, 'person-reconcile', 'Remote Customer') RETURNING id`,
      [businesses.owner, channel.id],
    );
    const [reconcileConversation] = await pool.execute(
      `INSERT INTO conversations (business_id,channel_id,contact_id,external_conversation_id)
       VALUES (?,?,?,'remote-conversation-reconcile') RETURNING id`,
      [businesses.owner, channel.id, contact.insertId],
    );
    await pool.execute(
      `INSERT INTO messages
         (business_id,conversation_id,direction,message_text,sender_name,sent_at,delivery_status)
       VALUES (?,?,'outbound','Sync reconcile me','Owner',clock_timestamp(),'unknown')`,
      [businesses.owner, reconcileConversation.insertId],
    );
    const updatedAt = new Date().toISOString();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/conversations?')) {
          return json({
            data: [
              {
                id: 'remote-conversation-reconcile',
                updated_time: updatedAt,
                participants: {
                  data: [
                    { id: channel.pageId, name: 'Test Page' },
                    { id: 'person-reconcile', name: 'Remote Customer' },
                  ],
                },
              },
            ],
          });
        }
        return json({
          data: [
            {
              id: 'meta-reconciled-1',
              message: 'Sync reconcile me',
              from: { id: channel.pageId, name: 'Test Page' },
              created_time: updatedAt,
            },
            {
              id: 'meta-different-1',
              message: 'A different Page reply',
              from: { id: channel.pageId, name: 'Test Page' },
              created_time: updatedAt,
            },
          ],
        });
      }),
    );
    const synced = await owner.post(
      api(`/businesses/${businesses.owner}/channels/${channel.id}/sync`),
    );
    expect(synced.body.newMessages).toBe(1); // only the different reply is new
    const [rows] = await pool.execute(
      `SELECT external_message_id, delivery_status FROM messages
        WHERE business_id=? AND message_text='Sync reconcile me'`,
      [businesses.owner],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      external_message_id: 'meta-reconciled-1',
      delivery_status: 'accepted',
    });
  });
});
