import { z } from 'zod';
import { emailSchema } from '../auth/auth.schemas.js';
import { idSchema } from '../operations/operations.schemas.js';
import { publicProductParams, SLUG_PATTERN } from '../storefront/storefront.schemas.js';

export { publicProductParams };

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is incomplete.');

// Plain text only. Line breaks are kept where a field is multi-line; other controls are removed.
/* eslint-disable no-control-regex -- removing control characters is the point */
const oneLine = (value) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const lines = (value) =>
  value
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .trim();
/* eslint-enable no-control-regex */

const text = (min, max, label, clean = oneLine) =>
  z
    .string()
    .max(max * 2)
    .transform(clean)
    .pipe(z.string().min(min, `Enter ${label}.`).max(max, `Use at most ${max} characters.`));

/** Anonymous posts may not carry links: the usual purpose of spam. */
const noLinks = (schema) =>
  schema.refine((v) => !/(https?:\/\/|www\.)/i.test(v), 'Remove the web link.');

export const questionBody = z.strictObject({
  name: noLinks(text(2, 60, 'your name')),
  question: noLinks(text(5, 500, 'your question', lines)),
  // Honeypot: people never see this field.
  website: z.string().max(200).optional(),
});

export const reviewItemsBody = z.strictObject({ token });
export const reviewBody = z.strictObject({
  token,
  itemId: idSchema,
  rating: z.number().int().min(1).max(5),
  name: noLinks(text(2, 60, 'your name')),
  body: noLinks(text(5, 2000, 'your review', lines)),
});

export const contactBody = z.strictObject({
  name: text(2, 80, 'your name'),
  email: emailSchema,
  message: text(10, 2000, 'your message', lines),
  website: z.string().max(200).optional(),
});

export const newsletterBody = z.strictObject({
  email: emailSchema,
  website: z.string().max(200).optional(),
});
export const newsletterTokenBody = z.strictObject({ token });

const entrySlug = z
  .string()
  .max(80)
  .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and hyphens.');
export const publicEntryParams = z.strictObject({
  slug: publicProductParams.shape.slug,
  entrySlug,
});

export const contentBody = z
  .strictObject({
    kind: z.enum(['about', 'faq', 'journal']),
    title: text(2, 160, 'a title'),
    slug: entrySlug.optional(),
    body: text(1, 20_000, 'the text', lines),
    position: z.number().int().min(0).max(999).default(0),
  })
  .refine((v) => v.kind !== 'journal' || v.slug, {
    path: ['slug'],
    message: 'A journal post needs a web address.',
  });
export const contentStatusBody = z.strictObject({ status: z.enum(['draft', 'published']) });

export const reviewUpdateBody = z
  .strictObject({
    status: z.enum(['pending', 'published', 'hidden']).optional(),
    response: z.union([text(1, 1000, 'a response', lines), z.null()]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change.');
export const questionUpdateBody = z
  .strictObject({
    status: z.enum(['pending', 'published', 'hidden']).optional(),
    answer: z.union([text(1, 1000, 'an answer', lines), z.null()]).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change.');
export const messageUpdateBody = z.strictObject({ status: z.enum(['new', 'done']) });

export const statusQuery = z.strictObject({
  status: z.enum(['pending', 'published', 'hidden', 'new', 'done']).optional(),
});

export const entryParams = z.strictObject({ businessId: idSchema, entryId: idSchema });
export const reviewParams = z.strictObject({ businessId: idSchema, reviewId: idSchema });
export const questionParams = z.strictObject({ businessId: idSchema, questionId: idSchema });
export const messageParams = z.strictObject({ businessId: idSchema, messageId: idSchema });
