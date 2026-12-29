import { z } from 'zod';
import { idSchema } from '../operations/operations.schemas.js';
import { MAX_LINE_QTY } from '../storefront/checkout.schemas.js';
import { MAX_CART_LOOKUP, SLUG_PATTERN } from '../storefront/storefront.schemas.js';
import { isTimeZone } from './engine.js';

export const promotionParams = z.strictObject({ businessId: idSchema, promotionId: idSchema });

const money = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/, 'Enter an amount such as 100 or 99.50.');
const positiveMoney = money.refine((v) => Number(v) > 0, 'Enter an amount above zero.');
const percent = z
  .string()
  .regex(/^\d{1,3}(?:\.\d{1,2})?$/, 'Enter a percentage such as 10 or 12.5.')
  .refine((v) => Number(v) > 0 && Number(v) <= 100, 'Enter a percentage from 0.01 to 100.');
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Enter a date and time.');
const count = z.number().int().min(1).max(1_000_000);
const optional = (schema) => z.union([schema, z.null()]).optional().default(null);

const target = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('product'), key: idSchema }),
  z.strictObject({ type: z.literal('listing'), key: idSchema }),
  z.strictObject({ type: z.literal('collection'), key: idSchema }),
  z.strictObject({ type: z.literal('category'), key: z.string().trim().min(1).max(80) }),
]);

/** The whole promotion is sent on create and on edit, so fields cannot drift out of step. */
export const promotionBody = z
  .strictObject({
    name: z.string().trim().min(2, 'Enter a name.').max(80),
    code: optional(
      z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9-]{3,32}$/, 'Use 3 to 32 letters, numbers or hyphens.'),
    ),
    kind: z.enum(['fixed', 'percent', 'free_delivery']),
    amount: optional(positiveMoney),
    percent: optional(percent),
    maxDiscount: optional(positiveMoney),
    minSpend: optional(positiveMoney),
    scope: z.enum(['store', 'selected']),
    targets: z.array(target).max(100).optional().default([]),
    startsAt: optional(localTime),
    endsAt: optional(localTime),
    timeZone: z
      .string()
      .max(64)
      .refine(isTimeZone, 'Choose a valid time zone.')
      .default('Asia/Dhaka'),
    usageLimit: optional(count),
    perCustomerLimit: optional(count),
    stackable: z.boolean().default(false),
    priority: z.number().int().min(1).max(999).default(100),
  })
  .superRefine((value, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (value.kind === 'fixed' && !value.amount) issue('amount', 'Enter the amount to take off.');
    if (value.kind !== 'fixed' && value.amount) issue('amount', 'Only a fixed saving has this.');
    if (value.kind === 'percent' && !value.percent) issue('percent', 'Enter the percentage.');
    if (value.kind !== 'percent' && value.percent)
      issue('percent', 'Only a percentage saving has this.');
    if (value.kind !== 'percent' && value.maxDiscount)
      issue('maxDiscount', 'Only a percentage saving can be capped.');
    if (value.scope === 'selected' && !value.targets.length)
      issue('targets', 'Choose at least one product, category or collection.');
    if (value.scope === 'store' && value.targets.length)
      issue('targets', 'A store-wide promotion has no selection.');
    if (value.startsAt && value.endsAt && value.endsAt <= value.startsAt)
      issue('endsAt', 'End after the start.');
  });

export const promotionStatusBody = z.strictObject({
  status: z.enum(['draft', 'active', 'paused', 'archived']),
});

export const previewBody = z.strictObject({
  items: z
    .array(
      z.strictObject({
        slug: z.string().max(160).regex(SLUG_PATTERN, 'Invalid product.'),
        quantity: z.number().int().min(1).max(MAX_LINE_QTY),
      }),
    )
    .min(1)
    .max(MAX_CART_LOOKUP)
    .refine((list) => new Set(list.map((i) => i.slug)).size === list.length, {
      message: 'Each product can appear once.',
    }),
  code: z.string().trim().max(32).optional(),
  deliveryOptionId: idSchema.optional(),
  // Preview the rules as they will be at another moment (local time of the store's zone).
  at: localTime.optional(),
  timeZone: z
    .string()
    .max(64)
    .refine(isTimeZone, 'Choose a valid time zone.')
    .default('Asia/Dhaka'),
});
