import { z } from 'zod';

const ID = z.string().regex(/^[1-9]\d{0,19}$/, 'Invalid ID.');

export const businessParams = z.strictObject({ businessId: ID });
export const flowParams = z.strictObject({ businessId: ID, flowId: ID });

const state = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid state.');
const providerText = z.string().max(500);

/**
 * What the callback page relays from Meta's redirect: either an authorization code, or the
 * error Meta sends when the person cancels or declines.
 */
export const callbackBody = z.union([
  z.strictObject({ state, code: z.string().min(1).max(2048) }),
  z.strictObject({
    state,
    error: z.string().min(1).max(100),
    errorReason: providerText.optional(),
    errorDescription: providerText.optional(),
  }),
]);

export const selectPageBody = z.strictObject({
  pageId: z.string().regex(/^\d{1,100}$/, 'Invalid Page ID.'),
});
