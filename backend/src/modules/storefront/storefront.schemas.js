import { z } from 'zod';
import { idSchema } from '../operations/operations.schemas.js';

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_DELIVERY_OPTIONS = 6;
export const MAX_PRODUCT_IMAGES = 8;
export const MAX_POLICY_LENGTH = 5000;
/** Tenant-chosen presentation: heading typeface, paper tone and grid density (E02). */
export const STORE_LOOKS = ['modern', 'editorial'];
export const MAX_CART_LOOKUP = 30;

/** Store slugs that would collide with app paths or read as official. */
export const RESERVED_STORE_SLUGS = new Set([
  'account',
  'admin',
  'api',
  'app',
  'apps',
  'assets',
  'businesses',
  'cart',
  'checkout',
  'help',
  'login',
  'media',
  'new',
  'nexops',
  'null',
  'oauth',
  'onboarding',
  'register',
  'settings',
  'static',
  'store',
  'stores',
  'support',
  'undefined',
  'www',
]);

/**
 * Normalizes free text to a URL slug: lowercase ASCII letters and digits joined by single
 * hyphens. Non-Latin text (e.g. Bangla) yields an empty string, so callers need a fallback.
 * @param {string} value
 */
export function normalizeSlug(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const slugInput = (min, max) =>
  z
    .string()
    .max(200)
    .transform(normalizeSlug)
    .pipe(
      z
        .string()
        .min(min, `Use at least ${min} letters or numbers.`)
        .max(max, `Use at most ${max} characters.`)
        .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and hyphens.'),
    );

export const storeSlug = slugInput(3, 48).refine((slug) => !RESERVED_STORE_SLUGS.has(slug), {
  message: 'This address is reserved. Choose another.',
});
export const productSlug = slugInput(1, 160);

const optionalText = (max) =>
  z
    .union([z.string().trim().max(max, `Use at most ${max} characters.`), z.null()])
    .transform((value) => value || null)
    .optional()
    .default(null);

const money = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/, 'Use a valid non-negative amount.'));

const optionalId = z.union([idSchema, z.null()]).optional().default(null);

export const businessParams = z.strictObject({ businessId: idSchema });
export const productParams = z.strictObject({ businessId: idSchema, productId: idSchema });

export const settingsBody = z.strictObject({
  slug: storeSlug,
  displayName: optionalText(120),
  tagline: optionalText(160),
  heroTitle: optionalText(120),
  heroBody: optionalText(300),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #2b4c7e.')
    .transform((value) => value.toLowerCase()),
  look: z.enum(STORE_LOOKS).optional().default('modern'),
  logoMediaId: optionalId,
  heroMediaId: optionalId,
  contactEmail: z
    .union([z.email('Enter a valid email address.').max(254), z.literal(''), z.null()])
    .transform((value) => value || null)
    .optional()
    .default(null),
  contactPhone: z
    .union([
      z
        .string()
        .trim()
        .regex(/^$|^\+?[0-9 ()-]{5,32}$/, 'Enter a valid phone number.'),
      z.null(),
    ])
    .transform((value) => value || null)
    .optional()
    .default(null),
  contactAddress: optionalText(300),
  shippingPolicy: optionalText(MAX_POLICY_LENGTH),
  returnsPolicy: optionalText(MAX_POLICY_LENGTH),
  privacyPolicy: optionalText(MAX_POLICY_LENGTH),
  freeDeliveryMin: z
    .union([money, z.literal(''), z.null()])
    .transform((v) => v || null)
    .optional()
    .default(null),
  deliveryOptions: z
    .array(
      z.strictObject({
        kind: z.enum(['standard', 'express', 'pickup']).optional().default('standard'),
        label: z.string().trim().min(1, 'Enter a delivery label.').max(60),
        fee: money,
        eta: optionalText(60),
      }),
    )
    .max(MAX_DELIVERY_OPTIONS, `Add at most ${MAX_DELIVERY_OPTIONS} delivery options.`),
  aiChatEnabled: z.boolean(),
  // Cash on delivery is the only payment method until an approved gateway is connected.
  codEnabled: z.boolean().optional().default(true),
  codNote: optionalText(200),
  guestCheckout: z.boolean().optional().default(true),
  // Days after delivery in which a signed-in customer may ask to return items; 0 turns it off.
  returnWindowDays: z.number().int().min(0).max(90).optional().default(7),
});

export const statusBody = z.strictObject({ status: z.enum(['draft', 'published']) });

export const adminProductsQuery = z.strictObject({
  search: z.string().trim().max(160).optional(),
  visibility: z.enum(['visible', 'hidden']).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

/** 2.0 store fields of a product; the 2.2 fields are added in shared.schemas.js. */
export const productStorefrontFields = {
  visible: z.boolean().optional(),
  slug: productSlug.optional(),
  images: z
    .array(
      z.strictObject({
        mediaId: idSchema,
        alt: optionalText(160),
      }),
    )
    .max(MAX_PRODUCT_IMAGES, `Add at most ${MAX_PRODUCT_IMAGES} images.`)
    .refine((items) => new Set(items.map((i) => i.mediaId)).size === items.length, {
      message: 'Each image can be used once.',
    })
    .optional(),
};

// Public routes accept already-normalized slugs only; anything else is simply not found.
const publicSlug = z.string().max(48).regex(SLUG_PATTERN);
export const publicStoreParams = z.strictObject({ slug: publicSlug });
export const publicProductParams = z.strictObject({
  slug: publicSlug,
  productSlug: z.string().max(160).regex(SLUG_PATTERN),
});

/** Store document query. Not strict: Facebook and ad links append their own parameters; a bad
 * ref is ignored rather than refused. */
export const publicStoreQuery = z.object({
  ref: z.string().max(48).regex(SLUG_PATTERN).optional().catch(undefined),
});

export const PUBLIC_SORTS = ['newest', 'price_asc', 'price_desc', 'name'];
export const publicCatalogQuery = z.strictObject({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  brand: z.string().trim().max(80).optional(),
  maxPrice: z.coerce.number().nonnegative().max(100000000).optional(),
  inStock: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  sort: z.enum(PUBLIC_SORTS).optional().default('newest'),
  page: z.coerce.number().int().min(1).max(200).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(48).optional().default(24),
  // Commerce 2.2: a collection, or the items a linked Page promotes (its public ref).
  collection: z.string().max(80).regex(SLUG_PATTERN).optional(),
  ref: z.string().max(48).regex(SLUG_PATTERN).optional(),
  // Cart refresh: up to MAX_CART_LOOKUP product slugs, comma-separated.
  slugs: z
    .string()
    .max(MAX_CART_LOOKUP * 161)
    .transform((value) => [...new Set(value.split(',').filter(Boolean))])
    .pipe(z.array(z.string().max(160).regex(SLUG_PATTERN)).min(1).max(MAX_CART_LOOKUP))
    .optional(),
});
