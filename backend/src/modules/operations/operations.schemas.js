import { z } from 'zod';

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
});
export const paymentBody = z.strictObject({
  paymentStatus: z.enum(['pending', 'paid', 'cod', 'void', 'refunded']),
});
export const expenseBody = z.strictObject({
  amount: money,
  category: text(80, 'a category'),
  expenseDate: z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
  note: optionalText(2000).optional(),
});
export const listQuery = z.strictObject({
  search: z.string().trim().max(160).optional(),
  status: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
