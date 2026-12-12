import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import {
  META_WEBHOOK_BODY_LIMIT,
  verifyMetaSignature,
} from '../src/modules/webhooks/metaWebhook.routes.js';
import { createLogger } from '../src/shared/logger.js';
import { buildTestApp, testConfig } from './helpers.js';

const APP_SECRET = 'test-meta-app-secret';
const VERIFY_TOKEN = 'webhook-verify-token-0123456789-abcdefghijk';

function signature(body) {
  return `sha256=${createHmac('sha256', APP_SECRET).update(body).digest('hex')}`;
}

function webhookApp() {
  const config = testConfig({
    META_APP_SECRET: APP_SECRET,
    META_WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN,
  });
  const db = { execute: vi.fn(async () => [[], []]) };
  return {
    app: createApp({ config, logger: createLogger(config), db }),
    db,
  };
}

describe('Meta webhook signature verification', () => {
  it('compares the HMAC against exact raw bytes', () => {
    const raw = Buffer.from('{"message":"caf\\u00e9"}', 'utf8');
    const valid = signature(raw);

    expect(verifyMetaSignature(raw, valid, APP_SECRET)).toBe(true);
    expect(verifyMetaSignature(Buffer.from('{"message":"café"}', 'utf8'), valid, APP_SECRET)).toBe(
      false,
    );
    expect(verifyMetaSignature(raw, valid.toUpperCase(), APP_SECRET)).toBe(false);
    expect(verifyMetaSignature(raw, `sha1=${'a'.repeat(64)}`, APP_SECRET)).toBe(false);
  });
});

describe('Meta webhook endpoints', () => {
  it('returns the challenge only for the configured subscribe token', async () => {
    const { app } = webhookApp();
    const valid = await request(app).get('/api/v1/webhooks/meta').query({
      'hub.mode': 'subscribe',
      'hub.verify_token': VERIFY_TOKEN,
      'hub.challenge': '7654321',
    });
    expect(valid.status).toBe(200);
    expect(valid.text).toBe('7654321');

    const invalid = await request(app)
      .get('/api/v1/webhooks/meta')
      .query({
        'hub.mode': 'subscribe',
        'hub.verify_token': `${VERIFY_TOKEN}wrong`,
        'hub.challenge': '7654321',
      });
    expect(invalid.status).toBe(403);
  });

  it('accepts a signed raw JSON event without browser Origin or CSRF headers', async () => {
    const { app, db } = webhookApp();
    const raw = Buffer.from(
      JSON.stringify({
        object: 'page',
        entry: [
          {
            id: '123456789',
            messaging: [
              {
                sender: { id: '99887766' },
                recipient: { id: '123456789' },
                timestamp: Date.now(),
                message: { mid: 'meta-mid-1', text: 'হ্যালো' },
              },
            ],
          },
        ],
      }),
    );
    const response = await request(app)
      .post('/api/v1/webhooks/meta')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature(raw))
      .send(raw.toString('utf8'));

    expect(response.status).toBe(200);
    expect(response.text).toBe('EVENT_RECEIVED');
    expect(db.execute).toHaveBeenCalledOnce();
  });

  it('rejects invalid signatures before touching the database', async () => {
    const { app, db } = webhookApp();
    const response = await request(app)
      .post('/api/v1/webhooks/meta')
      .set('Content-Type', 'application/json')
      .send('{"object":"page","entry":[]}');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('enforces the dedicated raw-body size limit', async () => {
    expect(META_WEBHOOK_BODY_LIMIT).toBe('1mb');
    const response = await request(buildTestApp())
      .post('/api/v1/webhooks/meta')
      .set('Content-Type', 'application/json')
      .send(`{"body":"${'a'.repeat(1024 * 1024)}"}`);

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
