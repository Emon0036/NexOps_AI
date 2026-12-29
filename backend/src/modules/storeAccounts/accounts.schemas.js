import { z } from 'zod';
import { newPasswordSchema, presentedPasswordSchema } from '../../shared/security/passwords.js';
import { emailSchema } from '../auth/auth.schemas.js';
import { CANCEL_REASONS, RETURN_REASONS } from '../operations/operations.schemas.js';
import { normalizePhone } from '../storefront/checkout.schemas.js';
import { SLUG_PATTERN } from '../storefront/storefront.schemas.js';

/** Most saved addresses one account may keep. */
export const MAX_ADDRESSES = 10;

// Plain text only; control characters are removed (same rule as checkout).
// eslint-disable-next-line no-control-regex -- removing control characters is the point
const clean = (value) => value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
const text = (min, max, label) =>
  z
    .string()
    .transform(clean)
    .pipe(z.string().min(min, `Enter ${label}.`).max(max, `Use at most ${max} characters.`));
const optionalText = (max) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => (value ? clean(value) : '') || null)
    .pipe(z.union([z.string().max(max, `Use at most ${max} characters.`), z.null()]));
const phone = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+?[0-9]{6,15}$/, 'Enter a valid phone number.'));
const optionalPhone = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => (value ? normalizePhone(value) : '') || null)
  .pipe(z.union([z.string().regex(/^\+?[0-9]{6,15}$/, 'Enter a valid phone number.'), z.null()]));

/** A single-use link token from an email: 32 random bytes, base64url. */
const linkToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is invalid or has expired.');

const idParam = z.string().regex(/^[1-9]\d{0,19}$/);
const publicSlug = z.string().max(48).regex(SLUG_PATTERN);

export const accountParams = z.strictObject({ slug: publicSlug });
export const orderParams = z.strictObject({
  slug: publicSlug,
  orderNumber: z.string().regex(/^NX-[0-9A-F]{16}$/),
});
export const ordersQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(10),
});
export const addressParams = z.strictObject({ slug: publicSlug, addressId: idParam });

export const MAX_CART_LINES = 30;
export const MAX_CART_QUANTITY = 10;
export const shoppingBody = z.strictObject({
  cart: z
    .array(
      z.strictObject({
        slug: z.string().max(160).regex(SLUG_PATTERN),
        qty: z.coerce.number().int().min(1).max(MAX_CART_QUANTITY),
      }),
    )
    .max(MAX_CART_LINES)
    .optional()
    .default([]),
  wishlist: z
    .array(z.string().max(160).regex(SLUG_PATTERN))
    .max(MAX_CART_LINES)
    .optional()
    .default([]),
});

export const registerBody = z.strictObject({
  name: text(2, 160, 'your name'),
  email: emailSchema,
  password: newPasswordSchema,
});

export const loginBody = z.strictObject({
  email: emailSchema,
  password: presentedPasswordSchema,
});

export const forgotBody = z.strictObject({ email: emailSchema });
export const resetBody = z.strictObject({ token: linkToken, password: newPasswordSchema });
export const verifyBody = z.strictObject({ token: linkToken });
export const emptyBody = z.strictObject({});

export const requestParams = orderParams.extend({ requestId: idParam });
const itemList = z
  .array(z.strictObject({ itemId: idParam, quantity: z.number().int().min(1).max(100000) }))
  .min(1, 'Choose what you want to return.')
  .max(100)
  .refine((list) => new Set(list.map((i) => i.itemId)).size === list.length, {
    message: 'Each item can appear once.',
  });
/** A customer asks to cancel an order or to return some of its items. The store decides. */
export const requestBody = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('cancel'),
    reason: z.enum(CANCEL_REASONS, 'Choose a reason.'),
    note: optionalText(500).optional(),
  }),
  z.strictObject({
    kind: z.literal('return'),
    reason: z.enum(
      RETURN_REASONS.filter((r) => r !== 'undeliverable'),
      'Choose a reason.',
    ),
    note: optionalText(500).optional(),
    items: itemList,
  }),
]);

export const notificationsBody = z.strictObject({
  orderUpdates: z.boolean(),
  requestUpdates: z.boolean(),
});

export const profileBody = z
  .strictObject({ name: text(2, 160, 'your name').optional(), phone: optionalPhone.optional() })
  .refine((body) => body.name !== undefined || body.phone !== undefined, {
    message: 'Nothing to change.',
  });

export const passwordBody = z.strictObject({
  currentPassword: presentedPasswordSchema,
  newPassword: newPasswordSchema,
});

/** The password is asked again, and the word typed, so a stray request cannot delete anything. */
export const deleteAccountBody = z.strictObject({
  currentPassword: presentedPasswordSchema,
  confirm: z.literal('DELETE'),
});

export const emailChangeBody = z.strictObject({
  email: emailSchema,
  currentPassword: presentedPasswordSchema,
});

const addressFields = {
  label: optionalText(40),
  recipientName: text(2, 160, 'the recipient’s name'),
  phone,
  line: text(5, 300, 'the address'),
  area: optionalText(120),
  city: text(2, 80, 'the city'),
};

export const addressBody = z.strictObject({
  ...addressFields,
  isDefault: z.boolean().optional(),
});

export const addressPatchBody = z
  .strictObject({
    label: addressFields.label.optional(),
    recipientName: addressFields.recipientName.optional(),
    phone: addressFields.phone.optional(),
    line: addressFields.line.optional(),
    area: addressFields.area.optional(),
    city: addressFields.city.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Nothing to change.',
  });
