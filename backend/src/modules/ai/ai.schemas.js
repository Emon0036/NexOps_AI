import { reportDates, validDates } from '../operations/operations.schemas.js';
import { z } from 'zod';

const ID = z.string().regex(/^[1-9]\d{0,19}$/, 'Invalid ID.');

/** Plain text: trimmed, bounded, no control characters except newlines and tabs. */
const plainText = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        [...value].every((character) => {
          const code = character.charCodeAt(0);
          return code === 0x0a || code === 0x09 || (code >= 0x20 && code !== 0x7f);
        }),
      'Must not contain control characters.',
    );

export const businessParams = z.strictObject({ businessId: ID });
export const knowledgeParams = z.strictObject({ businessId: ID, knowledgeId: ID });
export const conversationParams = z.strictObject({ businessId: ID, conversationId: ID });

export const settingsBody = z
  .strictObject({
    enabled: z.boolean().optional(),
    autopilot: z.boolean().optional(),
    tone: z.enum(['friendly', 'formal']).optional(),
    replyLanguage: z.enum(['match', 'bn', 'en']).optional(),
    acceptDisclosure: z.literal(true).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one setting.');

export const knowledgeBody = z.strictObject({
  kind: z.enum(['faq', 'policy']),
  title: plainText(160),
  body: plainText(2000),
  active: z.boolean().optional(),
  // One Page's conversations only; null (the default) is every Page and the website.
  channelId: z.union([ID, z.null()]).optional(),
});

export const knowledgePatchBody = knowledgeBody
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field.');

export const testBody = z.strictObject({ message: plainText(1000) });
export const askBody = z.strictObject({ question: plainText(500) });

export const copilotBody = askBody.extend(reportDates).refine(validDates, 'Select up to 366 days.');
