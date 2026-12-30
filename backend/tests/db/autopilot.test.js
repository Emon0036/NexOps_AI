import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAutopilot } from '../../src/modules/ai/ai.autopilot.js';
import { encryptPageToken } from '../../src/modules/messenger/messenger.crypto.js';
import { processMetaWebhookBatch } from '../../src/modules/webhooks/metaWebhook.worker.js';
import { STRONG_PASSWORD, browser, buildDbApp } from './authClient.js';
import {
  createTestPool,
  freshMigratedDatabase,
  resetTestDatabase,
  uniqueEmail,
} from './testDatabase.js';

const api = (path) => `/api/v1${path}`;
const APP_SECRET = 'meta-app-secret-for-autopilot-tests';
const PAGE_TOKEN = 'test-only-page-token-not-real-autopilot';
const TOKEN_KEY = Buffer.alloc(32, 7).toString('base64');
const ENV = {
  AI_PROVIDER: 'groq',
  AI_MODEL: 'qwen/test-model',
  GROQ_API_KEY: 'gsk_autopilot_test_only_key_0123456789',
  META_APP_SECRET: APP_SECRET,
  META_WEBHOOK_VERIFY_TOKEN: 'A'.repeat(43),
  TOKEN_ENCRYPTION_KEY: TOKEN_KEY,
};
const CONFIDENT = {
  reply: 'Cotton Panjabi er dam 1250 taka.',
  needsHuman: false,
  reason: 'Price from the product list.',
  sources: ['product:1'],
};

let pool;
let app;
let config;
const users = {};
const biz = {};

// --- Fake network: Groq answers from a queue; the Graph Send API accepts and records. ---
let calls;
let aiReplies;
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
function installFakeFetch() {
  calls = [];
  aiReplies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const call = { url: String(url), body: init?.body ? JSON.parse(init.body) : undefined };
      calls.push(call);
      if (call.url.includes('graph.facebook.com')) {
        return json({
          recipient_id: call.body?.recipient?.id,
          message_id: `m_auto_${calls.length}`,
        });
      }
      const next = aiReplies.shift() ?? CONFIDENT;
      if (typeof next === 'function') return next();
      return json({
        choices: [{ message: { content: JSON.stringify(next) }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 300, completion_tokens: 40 },
      });
    }),
  );
}
const aiCalls = () => calls.filter((call) => call.url.startsWith('https://api.groq.com/'));
const sendCalls = () => calls.filter((call) => call.url.includes('graph.facebook.com'));

function buildApp(overrides = {}) {
  ({ app, config } = buildDbApp(pool, { overrides: { ...ENV, ...overrides } }));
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
}

async function as(name) {
  const client = await browser(app);
  const response = await client.post(api('/auth/login'), {
    email: users[name].email,
    password: STRONG_PASSWORD,
  });
  expect(response.status).toBe(200);
  return client;
}

async function seedChannel(businessId, pageId) {
  const encrypted = encryptPageToken(PAGE_TOKEN, TOKEN_KEY);
  const [channel] = await pool.execute(
    `INSERT INTO channels
       (business_id,platform,external_account_id,display_name,token_ciphertext,token_nonce,token_auth_tag)
     VALUES (?,'facebook_messenger',?,'Page',?,?,?) RETURNING id`,
    [businessId, pageId, encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
  );
  return String(channel.insertId);
}

let seq = 0;
async function seedConversation(businessId, channelId) {
  seq += 1;
  const psid = `77000${seq}`;
  const [contact] = await pool.execute(
    `INSERT INTO channel_contacts (business_id,channel_id,external_user_id,display_name)
     VALUES (?,?,?,'Test Customer') RETURNING id`,
    [businessId, channelId, psid],
  );
  const [conversation] = await pool.execute(
    `INSERT INTO conversations (business_id,channel_id,contact_id,external_conversation_id,last_message_at)
     VALUES (?,?,?,?,clock_timestamp()) RETURNING id`,
    [businessId, channelId, contact.insertId, `t_auto_${seq}`],
  );
  return String(conversation.insertId);
}

/** Stores a message the way the webhook worker would; returns its id. */
async function addMessage(businessId, conversationId, direction, text, ageSeconds = 0) {
  seq += 1;
  const [result] = await pool.execute(
    `INSERT INTO messages
       (business_id,conversation_id,external_message_id,direction,message_text,sender_name,sent_at,delivery_status)
     VALUES (?,?,?,?,?,?,clock_timestamp() - make_interval(secs => ?),?) RETURNING id`,
    [
      businessId,
      conversationId,
      `mid_auto_${seq}`,
      direction,
      text,
      direction === 'inbound' ? 'Test Customer' : 'Agent',
      String(ageSeconds),
      direction === 'inbound' ? 'received' : 'accepted',
    ],
  );
  return String(result.insertId);
}

async function setSettings(businessId, { enabled, autopilot }) {
  await pool.execute(
    `INSERT INTO ai_settings (business_id, enabled, autopilot_enabled, disclosure_accepted_at)
     VALUES (?, ?, ?, clock_timestamp())
     ON CONFLICT (business_id) DO UPDATE SET enabled=EXCLUDED.enabled,
       autopilot_enabled=EXCLUDED.autopilot_enabled,
       disclosure_accepted_at=COALESCE(ai_settings.disclosure_accepted_at, EXCLUDED.disclosure_accepted_at)`,
    [businessId, enabled, autopilot],
  );
}

async function runs(businessId, conversationId) {
  const [rows] = await pool.execute(
    `SELECT outcome, reason, reply_message_id FROM ai_autopilot_runs
      WHERE business_id=? AND conversation_id=? ORDER BY id`,
    [businessId, conversationId],
  );
  return rows;
}

function run(businessId, conversationId, triggerMessageId, extra = {}) {
  return runAutopilot({ db: pool, config, businessId, conversationId, triggerMessageId, ...extra });
}

/** A fresh conversation with one new customer question in business A. */
async function freshQuestion(text = 'Cotton Panjabi price?') {
  const conversationId = await seedConversation(biz.a, biz.channelA);
  const messageId = await addMessage(biz.a, conversationId, 'inbound', text);
  return { conversationId, messageId };
}

beforeAll(async () => {
  pool = createTestPool();
  await freshMigratedDatabase(pool);
  installFakeFetch();
  buildApp();
  for (const name of ['apOwnerA', 'apOwnerB', 'apManager']) await register(name);
  const ownerA = await as('apOwnerA');
  const ownerB = await as('apOwnerB');
  biz.a = (await ownerA.post(api('/businesses'), { name: 'Panjabi House' })).body.business.id;
  biz.b = (await ownerB.post(api('/businesses'), { name: 'Saree Ghor' })).body.business.id;
  await pool.execute(
    `INSERT INTO business_members (business_id,user_id,role,status) VALUES (?,?,'manager','active')`,
    [biz.a, users.apManager.id],
  );
  const [product] = await pool.execute(
    `INSERT INTO products (business_id,name,sku,category,price,cost,stock_qty,low_stock_at)
     VALUES (?,'Cotton Panjabi','PJ-1','Clothing','1250.00','400.00',4,5) RETURNING id`,
    [biz.a],
  );
  CONFIDENT.sources = [`product:${product.insertId}`];
  biz.channelA = await seedChannel(biz.a, '910000001');
  biz.channelB = await seedChannel(biz.b, '920000001');
}, 60_000);

beforeEach(async () => {
  installFakeFetch();
  buildApp();
  await setSettings(biz.a, { enabled: true, autopilot: true });
  await setSettings(biz.b, { enabled: true, autopilot: false });
});

afterEach(() => vi.unstubAllGlobals());

afterAll(async () => {
  if (!pool) return;
  await resetTestDatabase(pool);
  await pool.end();
});

describe('AI auto-pilot settings', () => {
  it('is owner-only, off by default, needs suggestions on, and is audited', async () => {
    const path = api(`/businesses/${biz.b}/ai/settings`);
    await pool.execute('DELETE FROM ai_settings WHERE business_id=?', [biz.b]);
    const ownerB = await as('apOwnerB');
    expect((await ownerB.get(path)).body.settings.autopilot).toBe(false);

    const refused = await ownerB.patch(path, { autopilot: true });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('AI_AUTOPILOT_REQUIRES_SUGGESTIONS');
    expect((await ownerB.patch(path, { autopilot: 'yes' })).status).toBe(400);

    const on = await ownerB.patch(path, { enabled: true, autopilot: true, acceptDisclosure: true });
    expect(on.status).toBe(200);
    expect(on.body.settings).toMatchObject({ enabled: true, autopilot: true });
    const [[audit]] = await pool.execute(
      `SELECT safe_metadata FROM audit_logs WHERE action='ai.settings_updated' AND business_id=?
        ORDER BY id DESC LIMIT 1`,
      [biz.b],
    );
    expect(audit.safe_metadata).toMatchObject({ autopilot: true });
    // A later save that keeps suggestions on (the owner's usual "turn auto-pilot on" path).
    expect((await ownerB.patch(path, { autopilot: false })).body.settings.autopilot).toBe(false);
    expect((await ownerB.patch(path, { enabled: true, autopilot: true })).status).toBe(200);

    // Turning suggestions off always turns the auto-pilot off.
    const off = await ownerB.patch(path, { enabled: false });
    expect(off.body.settings).toMatchObject({ enabled: false, autopilot: false });

    const manager = await as('apManager');
    expect(
      (await manager.patch(api(`/businesses/${biz.a}/ai/settings`), { autopilot: false })).status,
    ).toBe(403);
    expect(
      (await ownerB.patch(api(`/businesses/${biz.a}/ai/settings`), { autopilot: false })).status,
    ).toBe(404);

    // The database refuses the auto-pilot without suggestions too.
    await expect(
      pool.execute(
        'UPDATE ai_settings SET enabled=FALSE, autopilot_enabled=TRUE WHERE business_id=?',
        [biz.b],
      ),
    ).rejects.toThrow(/ck_ai_settings_autopilot_needs_suggestions/);
  });
});

describe('AI auto-pilot runs', () => {
  it('sends one labelled, audited reply through the Send API and never twice for one message', async () => {
    const { conversationId, messageId } = await freshQuestion();
    const [first, second] = await Promise.all([
      run(biz.a, conversationId, messageId),
      run(biz.a, conversationId, messageId),
    ]);
    expect([first, second].filter(Boolean)).toEqual([{ outcome: 'sent' }]);
    expect(await run(biz.a, conversationId, messageId)).toBeNull(); // replayed webhook
    expect(aiCalls()).toHaveLength(1);
    expect(sendCalls()).toHaveLength(1);
    expect(sendCalls()[0].url).toContain('messaging_type=RESPONSE');
    expect(sendCalls()[0].body).toMatchObject({ message: { text: CONFIDENT.reply } });

    const [rows] = await pool.execute(
      `SELECT author_kind, sender_name, delivery_status FROM messages
        WHERE business_id=? AND conversation_id=? AND direction='outbound'`,
      [biz.a, conversationId],
    );
    expect(rows).toEqual([
      { author_kind: 'ai_autopilot', sender_name: 'AI auto-pilot', delivery_status: 'accepted' },
    ]);
    expect(await runs(biz.a, conversationId)).toMatchObject([{ outcome: 'sent', reason: null }]);
    const [[audit]] = await pool.execute(
      `SELECT actor_user_id, safe_metadata FROM audit_logs
        WHERE action='ai.autopilot_sent' AND business_id=? AND resource_id=?`,
      [biz.a, conversationId],
    );
    expect(audit).toMatchObject({ actor_user_id: null, safe_metadata: { outcome: 'sent' } });
    const [[usage]] = await pool.execute(
      `SELECT COUNT(*) AS count FROM ai_usage WHERE business_id=? AND kind='autopilot'`,
      [biz.a],
    );
    expect(Number(usage.count)).toBeGreaterThan(0);

    const owner = await as('apOwnerA');
    const messages = await owner.get(
      api(`/businesses/${biz.a}/conversations/${conversationId}/messages`),
    );
    expect(messages.body.messages.map((message) => message.sentBy)).toEqual([null, 'ai']);
    const usageToday = await owner.get(api(`/businesses/${biz.a}/ai/usage`));
    expect(usageToday.body.usage).toMatchObject({ autopilotLimit: 100 });
    expect(usageToday.body.usage.autopilotSent).toBeGreaterThan(0);
  });

  it('hands unsure or unsourced answers to a person and flags the conversation', async () => {
    const unsure = await freshQuestion('Can you give me a discount?');
    aiReplies.push({
      reply: 'Let me check.',
      needsHuman: true,
      reason: 'No discount data.',
      sources: [],
    });
    expect(await run(biz.a, unsure.conversationId, unsure.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'not_confident',
    });

    const unsourced = await freshQuestion('When do you open?');
    aiReplies.push({ reply: 'We open at 10.', needsHuman: false, reason: 'Guess.', sources: [] });
    expect(await run(biz.a, unsourced.conversationId, unsourced.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'no_source',
    });

    // A source the model invents (not in the business's data) is dropped, so it counts as none.
    const invented = await freshQuestion('Price?');
    aiReplies.push({ ...CONFIDENT, sources: ['product:999999'] });
    expect(await run(biz.a, invented.conversationId, invented.messageId)).toMatchObject({
      reason: 'no_source',
    });

    const broken = await freshQuestion('Price?');
    aiReplies.push(() => json({ error: { message: 'busy' } }, 429));
    expect(await run(biz.a, broken.conversationId, broken.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'ai_error',
    });
    expect(sendCalls()).toHaveLength(0);

    const owner = await as('apOwnerA');
    const list = await owner.get(api(`/businesses/${biz.a}/conversations`));
    const flagged = list.body.conversations.find((row) => row.id === unsure.conversationId);
    expect(flagged.autopilotHandoff).toBe('not_confident');

    // Once a person replies, the conversation no longer needs a reply.
    await addMessage(biz.a, unsure.conversationId, 'outbound', 'Sorry, no discount now.');
    const after = await owner.get(api(`/businesses/${biz.a}/conversations`));
    expect(
      after.body.conversations.find((row) => row.id === unsure.conversationId).autopilotHandoff,
    ).toBeNull();
  });

  it('does nothing when off, for an older message, or for another business’s conversation', async () => {
    const { conversationId, messageId } = await freshQuestion();
    await setSettings(biz.a, { enabled: true, autopilot: false });
    expect(await run(biz.a, conversationId, messageId)).toBeNull();
    await setSettings(biz.a, { enabled: true, autopilot: true });

    const newer = await addMessage(biz.a, conversationId, 'inbound', 'Also, size L?');
    expect(await run(biz.a, conversationId, messageId)).toBeNull(); // superseded before claiming

    const conversationB = await seedConversation(biz.b, biz.channelB);
    const messageB = await addMessage(biz.b, conversationB, 'inbound', 'Price?');
    expect(await run(biz.b, conversationB, messageB)).toBeNull(); // B has it off
    expect(await run(biz.a, conversationB, messageB)).toBeNull(); // cross-tenant IDs
    expect(aiCalls()).toHaveLength(0);
    expect(await runs(biz.b, conversationB)).toEqual([]);

    expect(await run(biz.a, conversationId, newer)).toEqual({ outcome: 'sent' });
  });

  it('stops if it is turned off or a person replies while the answer is being prepared', async () => {
    const paused = await freshQuestion();
    aiReplies.push(async () => {
      await pool.execute('UPDATE ai_settings SET autopilot_enabled=FALSE WHERE business_id=?', [
        biz.a,
      ]);
      return json({
        choices: [{ message: { content: JSON.stringify(CONFIDENT) }, finish_reason: 'stop' }],
        usage: {},
      });
    });
    expect(await run(biz.a, paused.conversationId, paused.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'turned_off',
    });

    await setSettings(biz.a, { enabled: true, autopilot: true });
    const answered = await freshQuestion();
    aiReplies.push(async () => {
      await addMessage(biz.a, answered.conversationId, 'outbound', 'A person answered first.');
      return json({
        choices: [{ message: { content: JSON.stringify(CONFIDENT) }, finish_reason: 'stop' }],
        usage: {},
      });
    });
    expect(await run(biz.a, answered.conversationId, answered.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'superseded',
    });
    expect(sendCalls()).toHaveLength(0);
  });

  it('enforces the per-conversation and daily caps and the 24-hour window', async () => {
    buildApp({ AI_AUTOPILOT_CONVERSATION_HOURLY_LIMIT: '1' });
    const { conversationId, messageId } = await freshQuestion();
    expect(await run(biz.a, conversationId, messageId)).toEqual({ outcome: 'sent' });
    const again = await addMessage(biz.a, conversationId, 'inbound', 'And size L?');
    expect(await run(biz.a, conversationId, again)).toEqual({
      outcome: 'handed_over',
      reason: 'conversation_limit',
    });

    const [[sent]] = await pool.execute(
      `SELECT COUNT(*) AS count FROM ai_autopilot_runs WHERE business_id=? AND outcome='sent'`,
      [biz.a],
    );
    buildApp({ AI_AUTOPILOT_DAILY_LIMIT: String(Number(sent.count)) });
    const capped = await freshQuestion();
    expect(await run(biz.a, capped.conversationId, capped.messageId)).toEqual({
      outcome: 'handed_over',
      reason: 'daily_limit',
    });
    expect(aiCalls()).toHaveLength(1);

    buildApp();
    const old = await seedConversation(biz.a, biz.channelA);
    const oldMessage = await addMessage(biz.a, old, 'inbound', 'Price?', 25 * 60 * 60);
    expect(await run(biz.a, old, oldMessage)).toEqual({
      outcome: 'handed_over',
      reason: 'window_closed',
    });
    expect(sendCalls()).toHaveLength(1);
  });

  it('records an unconfirmed Meta send as failed without retrying it', async () => {
    const { conversationId, messageId } = await freshQuestion();
    const realFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) =>
        String(url).includes('graph.facebook.com')
          ? json({ error: { message: 'unavailable', code: 2 } }, 503)
          : realFetch(url, init),
      ),
    );
    expect(await run(biz.a, conversationId, messageId)).toEqual({
      outcome: 'failed',
      reason: 'delivery_unknown',
    });
    expect(await run(biz.a, conversationId, messageId)).toBeNull();
  });
});

describe('AI auto-pilot from the webhook worker', () => {
  it('answers a signed customer message and pushes the update to the inbox', async () => {
    const payload = {
      object: 'page',
      entry: [
        {
          id: '910000001',
          time: Date.now(),
          messaging: [
            {
              sender: { id: '7799001' },
              recipient: { id: '910000001' },
              timestamp: Date.now(),
              message: { mid: 'mid.autopilot.worker.1', text: 'Cotton Panjabi price?' },
            },
          ],
        },
      ],
    };
    const raw = Buffer.from(JSON.stringify(payload));
    const response = await request(app)
      .post(api('/webhooks/meta'))
      .set('Content-Type', 'application/json')
      .set(
        'X-Hub-Signature-256',
        `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`,
      )
      .send(raw.toString('utf8'));
    expect(response.status).toBe(200);

    const emitted = [];
    const io = { to: (room) => ({ emit: (event, body) => emitted.push({ room, event, body }) }) };
    const inbound = [];
    await processMetaWebhookBatch({ db: pool, io, onInbound: (update) => inbound.push(update) });
    expect(inbound).toHaveLength(1);
    const { conversationId, messageId } = inbound[0];
    expect(
      await runAutopilot({ db: pool, config, io, ...inbound[0], triggerMessageId: messageId }),
    ).toEqual({
      outcome: 'sent',
    });
    expect(sendCalls()).toHaveLength(1);
    expect(sendCalls()[0].body.recipient).toEqual({ id: '7799001' });
    expect(emitted.at(-1)).toMatchObject({
      room: `inbox:${biz.a}`,
      event: 'inbox:updated',
      body: { businessId: biz.a, conversationId },
    });
    expect(Object.keys(emitted.at(-1).body).sort()).toEqual([
      'businessId',
      'conversationId',
      'messageId',
    ]);
  });
});
