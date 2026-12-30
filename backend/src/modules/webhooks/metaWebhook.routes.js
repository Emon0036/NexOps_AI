import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import * as repo from './metaWebhook.repository.js';

export const META_WEBHOOK_BODY_LIMIT = '1mb';
const MAX_ENTRIES = 1000;
const MAX_EVENTS = 1000;
const MAX_MESSAGE_LENGTH = 2000;
const PAGE_ID_PATTERN = /^\d{1,100}$/;

const invalidPayload = () =>
  new AppError(400, 'WEBHOOK_INVALID_PAYLOAD', 'Webhook payload is invalid.');

export function verifyMetaSignature(rawBody, signature, appSecret) {
  if (
    !Buffer.isBuffer(rawBody) ||
    typeof signature !== 'string' ||
    !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    typeof appSecret !== 'string' ||
    appSecret.length === 0
  ) {
    return false;
  }
  const supplied = Buffer.from(signature.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function boundedId(value, maxLength) {
  const containsControl =
    typeof value === 'string'
      ? [...value].some((character) => {
          const code = character.charCodeAt(0);
          return code < 0x20 || code === 0x7f;
        })
      : true;
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLength && !containsControl
  );
}

/**
 * A delivery or read receipt from the customer: Meta's watermark says every Page message sent at
 * or before that time reached them (delivery) or was seen (read). Returns null for anything else.
 */
function readReceipt(item, pageId) {
  const kind = item?.delivery ? 'delivery' : item?.read ? 'read' : null;
  if (!kind || item.message) return null;
  const watermark = item[kind]?.watermark;
  const contactId = item.sender?.id;
  if (
    !Number.isSafeInteger(watermark) ||
    watermark <= 0 ||
    !boundedId(contactId, 255) ||
    item.recipient?.id !== pageId ||
    contactId === pageId
  ) {
    return null;
  }
  const occurredAt = new Date(watermark);
  if (Number.isNaN(occurredAt.valueOf())) return null;
  return {
    kind,
    pageId,
    contactId,
    messageId: null,
    text: null,
    occurredAt,
    isEcho: false,
    eventKey: createHash('sha256')
      .update(`${kind}\0${pageId}\0${contactId}\0${watermark}`, 'utf8')
      .digest(),
  };
}

function readMessageEvents(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    payload.object !== 'page'
  ) {
    throw invalidPayload();
  }
  if (!Array.isArray(payload.entry) || payload.entry.length > MAX_ENTRIES) throw invalidPayload();
  const events = [];
  let total = 0;

  for (const entry of payload.entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw invalidPayload();
    if (entry.messaging === undefined) continue;
    if (!Array.isArray(entry.messaging)) throw invalidPayload();
    total += entry.messaging.length;
    if (total > MAX_EVENTS) throw invalidPayload();
    if (!PAGE_ID_PATTERN.test(String(entry.id ?? ''))) continue;

    for (const item of entry.messaging) {
      const receipt = readReceipt(item, String(entry.id));
      if (receipt) {
        events.push(receipt);
        continue;
      }
      const message = item?.message;
      if (!message || typeof message !== 'object' || !boundedId(message.mid, 255)) continue;
      if (typeof message.text !== 'string' || message.text.length > MAX_MESSAGE_LENGTH) continue;
      if (!Number.isSafeInteger(item.timestamp) || item.timestamp <= 0) continue;
      const occurredAt = new Date(item.timestamp);
      if (Number.isNaN(occurredAt.valueOf())) continue;

      const isEcho = message.is_echo === true;
      const senderId = item.sender?.id;
      const recipientId = item.recipient?.id;
      const pageId = String(entry.id);
      const contactId = isEcho ? recipientId : senderId;
      if (
        !boundedId(senderId, 255) ||
        !boundedId(recipientId, 255) ||
        !boundedId(contactId, 255) ||
        (isEcho ? senderId !== pageId : recipientId !== pageId)
      ) {
        continue;
      }

      events.push({
        kind: 'message',
        pageId,
        contactId,
        messageId: message.mid,
        text: message.text,
        occurredAt,
        isEcho,
        eventKey: createHash('sha256').update(`${pageId}\0${message.mid}`, 'utf8').digest(),
      });
    }
  }
  return events;
}

/**
 * The callback is intentionally public only for Meta's challenge and signed event requests.
 * @param {{ db: import('../../db/pool.js').PgPool, config: import('../../config/env.js').AppConfig }} deps
 * @returns {import('../../routing/registerRoutes.js').RouteDefinition[]}
 */
export function metaWebhookRoutes({ db, config }) {
  return [
    {
      method: 'get',
      path: '/webhooks/meta',
      access: 'public',
      handler(req, res) {
        const mode = req.query['hub.mode'];
        const token = req.query['hub.verify_token'];
        const challenge = req.query['hub.challenge'];
        const expected = config.messenger.webhookVerifyToken;
        if (!expected) {
          throw new AppError(
            503,
            'WEBHOOK_NOT_CONFIGURED',
            'Meta webhook verification is not configured.',
          );
        }
        if (
          mode !== 'subscribe' ||
          typeof token !== 'string' ||
          typeof challenge !== 'string' ||
          challenge.length === 0 ||
          challenge.length > 512 ||
          !/^\d+$/.test(challenge) ||
          !safeEqual(token, expected)
        ) {
          throw new AppError(403, 'WEBHOOK_VERIFICATION_FAILED', 'Webhook verification failed.');
        }
        res.type('text/plain').send(challenge);
      },
    },
    {
      method: 'post',
      path: '/webhooks/meta',
      access: 'public',
      async handler(req, res) {
        const appSecret = config.messenger.appSecret;
        if (!appSecret) {
          throw new AppError(
            503,
            'WEBHOOK_NOT_CONFIGURED',
            'Meta webhook signing is not configured.',
          );
        }
        if (!verifyMetaSignature(req.body, req.get('X-Hub-Signature-256'), appSecret)) {
          throw new AppError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Webhook signature is invalid.');
        }
        let payload;
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(req.body);
          payload = JSON.parse(text);
        } catch {
          throw invalidPayload();
        }
        const parsedEvents = readMessageEvents(payload);
        const pages = await repo.findConnectedPages(db, [
          ...new Set(parsedEvents.map((event) => event.pageId)),
        ]);
        const scopedEvents = parsedEvents.flatMap((event) => {
          const channel = pages.get(event.pageId);
          return channel
            ? [
                {
                  ...event,
                  businessId: String(channel.business_id),
                  channelId: String(channel.id),
                },
              ]
            : [];
        });
        await repo.enqueueWebhookEvents(db, scopedEvents);
        res.status(200).type('text/plain').send('EVENT_RECEIVED');
      },
    },
  ];
}

function safeEqual(a, b) {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}
