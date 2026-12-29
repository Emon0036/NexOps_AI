import { z } from 'zod';
import { FULFILLMENT_FILTERS, ORDER_SCOPES } from './reportRange.js';

const ID_PATTERN = /^[1-9]\d{0,19}$/;
export const idSchema = z.string().regex(ID_PATTERN, 'Invalid ID.');
export const businessParams = z.strictObject({ businessId: idSchema });
export const resourceParams = z.strictObject({ businessId: idSchema, id: idSchema });

const text = (max, label) =>
  z.string().trim().min(1, `Enter ${label}.`).max(max, `Use at most ${max} characters.`);
const optionalText = (max) =>
  z.union([
    z
      .string()
      .trim()
      .max(max)
      .transform((value) => value || null),
    z.null(),
  ]);
const money = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/, 'Use a valid non-negative amount.'));
const integer = z.coerce.number().int('Use a whole number.');

export const productBody = z.strictObject({
  name: text(160, 'the product name'),
  sku: text(80, 'the SKU'),
  category: optionalText(80).optional(),
  description: optionalText(2000).optional(),
  price: money,
  cost: money.optional(),
  stockQty: integer.min(0).optional(),
  lowStockAt: integer.min(0).max(1000000).optional(),
  status: z.enum(['active', 'draft', 'archived']).optional(),
});

export const customerBody = z.strictObject({
  name: text(160, 'the customer name'),
  phone: optionalText(32).optional(),
  email: z
    .union([z.string().trim().email('Enter a valid email.'), z.literal(''), z.null()])
    .transform((v) => v || null)
    .optional(),
  city: optionalText(80).optional(),
  area: optionalText(120).optional(),
  notes: optionalText(2000).optional(),
  status: z.enum(['new', 'returning', 'vip', 'at-risk']).optional(),
});

export const adjustmentBody = z.strictObject({
  productId: idSchema,
  deltaQty: z
    .number()
    .int()
    .refine((value) => value !== 0, 'Enter a non-zero quantity.'),
  reason: text(160, 'a reason'),
});

export const orderItem = z.strictObject({
  productId: idSchema,
  quantity: z.number().int().min(1).max(100000),
});
export const orderBody = z.strictObject({
  customerId: idSchema,
  items: z.array(orderItem).min(1).max(100),
  discount: money.optional(),
  deliveryFee: money.optional(),
  paymentMethod: z.enum(['COD', 'bKash', 'Nagad']).optional(),
  requestKey: z.string().trim().min(1).max(80).optional(),
});

/** Why a customer asks to cancel. */
export const CANCEL_REASONS = [
  'changed_mind',
  'ordered_by_mistake',
  'too_slow',
  'found_elsewhere',
  'other',
];
export const RETURN_REASONS = [
  'damaged',
  'wrong_item',
  'size_or_fit',
  'not_as_described',
  'changed_mind',
  'undeliverable',
  'other',
];
export const statusBody = z.strictObject({
  status: z.enum([
    'pending',
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
    'returned',
  ]),
  // Only for returns: put the items back into stock (default true, the pre-E07 behaviour).
  restock: z.boolean().optional(),
  // Only used when the order is returned.
  returnReason: z.enum(RETURN_REASONS).optional(),
  note: optionalText(300).optional(),
});
export const PAYMENT_STATUSES = ['pending', 'paid', 'cod', 'void', 'refunded'];
export const paymentBody = z.strictObject({
  paymentStatus: z.enum(PAYMENT_STATUSES),
  note: optionalText(300).optional(),
});
/** `returnedQuantity` is the line's total returned so far, so a repeated request is harmless. */
export const returnsBody = z.strictObject({
  items: z
    .array(
      z.strictObject({ itemId: idSchema, returnedQuantity: z.number().int().min(0).max(100000) }),
    )
    .min(1)
    .max(100)
    .refine((list) => new Set(list.map((i) => i.itemId)).size === list.length, {
      message: 'Each line can appear once.',
    }),
  restock: z.boolean().optional(),
  returnReason: z.enum(RETURN_REASONS).optional(),
  note: optionalText(200).optional(),
});
/** `refundedTotal` is everything given back so far, so a repeated request is harmless. */
export const refundBody = z.strictObject({
  refundedTotal: money,
  note: optionalText(300).optional(),
});
export const requestParams = z.strictObject({
  businessId: idSchema,
  id: idSchema,
  requestId: idSchema,
});
/** The note is shown to the customer. */
export const decisionBody = z.strictObject({
  decision: z.enum(['approved', 'declined']),
  note: optionalText(300).optional(),
});
export const receiveBody = z.strictObject({
  restock: z.boolean(),
  note: optionalText(200).optional(),
});
export const fulfillmentQuery = z.strictObject({
  state: z.enum(['open', 'all']).optional().default('open'),
  storeId: idSchema.optional(),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});
export const packedBody = z.strictObject({ packed: z.boolean() });
export const deliveryBody = z.strictObject({
  courierName: optionalText(60),
  trackingCode: optionalText(80),
});
export const expenseBody = z.strictObject({
  amount: money,
  category: text(80, 'a category'),
  expenseDate: z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
  note: optionalText(2000).optional(),
});
export const ORDER_SOURCES = ['manual', 'storefront', 'external'];
export const listQuery = z.strictObject({
  search: z.string().trim().max(160).optional(),
  status: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export const reportDates = { from: z.iso.date().optional(), to: z.iso.date().optional() };
export const validDates = ({ from, to }) =>
  (!from && !to) ||
  Boolean(from && to && from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86400000);
export const movementQuery = listQuery
  .pick({ page: true, pageSize: true })
  .extend({ from: z.iso.date(), to: z.iso.date() })
  .refine(validDates, 'Select up to 366 days.');
export const expenseListQuery = listQuery
  .extend(reportDates)
  .refine(validDates, 'Select up to 366 days.');
export const orderListQuery = listQuery
  .extend({
    ...reportDates,
    source: z.enum(ORDER_SOURCES).optional(),
    scope: z.enum(ORDER_SCOPES).optional(),
    paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
    customerId: idSchema.optional(),
    // 'none' is an order without a Page link: direct, connected-store or manual.
    referral: z.union([z.literal('none'), idSchema]).optional(),
    promotionId: idSchema.optional(),
    productId: idSchema.optional(),
    returnReason: z.enum(RETURN_REASONS).optional(),
    category: z.string().trim().min(1).max(80).optional(),
    fulfillment: z.enum(FULFILLMENT_FILTERS).optional(),
    deliveryKind: z.enum(['standard', 'express', 'pickup']).optional(),
    request: z.literal('open').optional(),
  })
  .refine(validDates, 'Select up to 366 days.');
export const analyticsQuery = z
  .strictObject(reportDates)
  .refine(validDates, 'Select up to 366 days.');
export const auditQuery = z.strictObject({
  resourceType: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/)
    .optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});
// The owner retypes the word; the body has nothing else, so a stray request cannot erase.
export const eraseCustomerBody = z.strictObject({ confirm: z.literal('ERASE') });
