import { z } from 'zod';
import { publicStoreParams } from '../storefront/storefront.schemas.js';

const ID = z.string().regex(/^[1-9]\d{0,19}$/, 'Invalid ID.');
const SLUG = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Invalid product address.');
export const CHAT_TOKEN = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid chat.');
const UUID = z.uuid();

/** Plain text: trimmed, bounded, no control characters except newlines and tabs. */
const plainText = (max) =>
  z
    .string()
    .trim()
    .min(1, 'Type a message.')
    .max(max)
    .refine(
      (value) =>
        [...value].every((character) => {
          const code = character.charCodeAt(0);
          return code === 0x0a || code === 0x09 || (code >= 0x20 && code !== 0x7f);
        }),
      'Must not contain control characters.',
    );

export const MAX_CUSTOMER_TEXT = 1000;
export const MAX_STAFF_TEXT = 2000;

export const chatParams = publicStoreParams;

// A guest chat is named by its token; `account: true` means the signed-in shopper's own chat,
// which the server finds from the session cookie.
const chatRef = { token: CHAT_TOKEN.optional(), account: z.literal(true).optional() };
const atMostOne = (body) => !(body.token && body.account);
const exactlyOne = (body) => Boolean(body.token) !== Boolean(body.account);
const REF_MESSAGE = 'Name one chat.';

export const startBody = z.strictObject(chatRef).refine(atMostOne, REF_MESSAGE);
export const chatRefBody = z.strictObject(chatRef).refine(exactlyOne, REF_MESSAGE);
export const tokenBody = z.strictObject({ token: CHAT_TOKEN });

export const sendBody = z
  .strictObject({
    ...chatRef,
    clientMessageId: UUID,
    text: plainText(MAX_CUSTOMER_TEXT),
    page: z
      .strictObject({
        type: z.enum(['home', 'catalog', 'product', 'cart', 'checkout', 'other']),
        productSlug: SLUG.optional(),
      })
      .optional(),
    cart: z.array(SLUG).max(30).optional(),
  })
  .refine(atMostOne, REF_MESSAGE);

export const syncBody = z
  .strictObject({ ...chatRef, after: ID.optional() })
  .refine(exactlyOne, REF_MESSAGE);

// --- Staff ---
export const businessParams = z.strictObject({ businessId: ID });
export const staffChatParams = z.strictObject({ businessId: ID, chatId: ID });
export const staffListQuery = z.strictObject({
  filter: z.enum(['open', 'waiting', 'ai', 'closed', 'all']).default('open'),
});
export const staffReplyBody = z.strictObject({
  text: plainText(MAX_STAFF_TEXT),
  clientRequestId: UUID,
});
export const staffStatusBody = z.strictObject({ status: z.enum(['ai', 'human', 'closed']) });
