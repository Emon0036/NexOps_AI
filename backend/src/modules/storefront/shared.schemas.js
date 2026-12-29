import { z } from 'zod';
import { idSchema } from '../operations/operations.schemas.js';
import {
  normalizeSlug,
  productSlug,
  productStorefrontFields,
  SLUG_PATTERN,
} from './storefront.schemas.js';

/** Commerce 2.2 admin inputs: Page links, collections, variant families and listing grants. */

export const MAX_BULK_ITEMS = 100;
export const MAX_FAMILY_OPTIONS = 3;
export const MAX_ASSIGNMENTS = 20;

const ids = (max, message) =>
  z
    .array(idSchema)
    .max(max, message)
    .refine((list) => new Set(list).size === list.length, {
      message: 'Each item can be used once.',
    });

const optionalText = (max) =>
  z
    .union([z.string().trim().max(max, `Use at most ${max} characters.`), z.null()])
    .transform((value) => value || null)
    .optional();

export const linkParams = z.strictObject({ businessId: idSchema, linkId: idSchema });
export const collectionParams = z.strictObject({ businessId: idSchema, collectionId: idSchema });
export const familyParams = z.strictObject({ businessId: idSchema, familyId: idSchema });
export const listingParams = z.strictObject({ businessId: idSchema, listingId: idSchema });
export const sourceParams = z.strictObject({ businessId: idSchema, sourceBusinessId: idSchema });

export const pageLinkBody = z.strictObject({
  channelId: idSchema,
  defaultCollectionId: z.union([idSchema, z.null()]).optional().default(null),
  // Preview runs every check, including the live Page check, and changes nothing.
  preview: z.boolean().optional().default(false),
});
export const pageLinkUpdateBody = z
  .strictObject({
    defaultCollectionId: z.union([idSchema, z.null()]).optional(),
    // The Page's Messenger AI may recommend the whole published store.
    aiWholeStore: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Provide at least one field.');

const collectionSlug = z
  .string()
  .max(200)
  .transform(normalizeSlug)
  .pipe(
    z
      .string()
      .min(1, 'Use at least 1 letter or number.')
      .max(80, 'Use at most 80 characters.')
      .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and hyphens.'),
  );

export const collectionBody = z.strictObject({
  name: z.string().trim().min(1, 'Enter a collection name.').max(120),
  slug: collectionSlug.optional(),
  description: optionalText(500),
  visible: z.boolean().optional(),
  position: z.number().int().min(0).max(10_000).optional(),
});
export const collectionUpdateBody = collectionBody
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

const optionName = z.string().trim().min(1, 'Enter an option name.').max(30);
export const familyBody = z.strictObject({
  name: z.string().trim().min(1, 'Enter a name.').max(160),
  optionNames: z
    .array(optionName)
    .min(1, 'Add at least one option, such as Size.')
    .max(MAX_FAMILY_OPTIONS, `Use at most ${MAX_FAMILY_OPTIONS} options.`)
    .refine((list) => new Set(list.map((n) => n.toLowerCase())).size === list.length, {
      message: 'Each option needs a different name.',
    }),
});
export const familyUpdateBody = familyBody
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

/** Variant assignment for one SKU: its family and one value for each of the family's options. */
export const variantInput = z.union([
  z.null(),
  z.strictObject({
    familyId: idSchema,
    options: z.record(optionName, z.string().trim().min(1, 'Enter a value.').max(40)),
  }),
]);

/** The 2.2 fields a store product form can change, on top of the 2.0 slug/visibility/images. */
export const productSharedFields = {
  brand: optionalText(80),
  category: optionalText(80),
  variant: variantInput.optional(),
  collectionIds: ids(MAX_ASSIGNMENTS, `Choose at most ${MAX_ASSIGNMENTS} collections.`).optional(),
  pageLinkIds: ids(MAX_ASSIGNMENTS, `Choose at most ${MAX_ASSIGNMENTS} Pages.`).optional(),
};

export const sourceProductsQuery = z.strictObject({
  search: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export const grantBody = z.strictObject({
  sourceBusinessId: idSchema,
  productIds: ids(MAX_BULK_ITEMS, `Choose at most ${MAX_BULK_ITEMS} items at a time.`).min(
    1,
    'Choose at least one item.',
  ),
  preview: z.boolean().optional().default(false),
});

export const listingsQuery = z.strictObject({
  search: z.string().trim().max(160).optional(),
  state: z.enum(['active', 'revoked']).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const listingUpdateBody = z
  .strictObject({
    published: z.boolean().optional(),
    slug: productSlug.optional(),
    collectionIds: productSharedFields.collectionIds,
    pageLinkIds: productSharedFields.pageLinkIds,
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

const bulkItem = z.union([
  z.strictObject({ productId: idSchema }),
  z.strictObject({ listingId: idSchema }),
]);
export const bulkBody = z
  .strictObject({
    items: z
      .array(bulkItem)
      .min(1, 'Choose at least one item.')
      .max(MAX_BULK_ITEMS, `Choose at most ${MAX_BULK_ITEMS} items at a time.`),
    action: z.enum(['assign', 'publish', 'unpublish']),
    collectionIds: ids(
      MAX_ASSIGNMENTS,
      `Choose at most ${MAX_ASSIGNMENTS} collections.`,
    ).optional(),
    pageLinkIds: ids(MAX_ASSIGNMENTS, `Choose at most ${MAX_ASSIGNMENTS} Pages.`).optional(),
    preview: z.boolean().optional().default(false),
  })
  .refine(
    (body) =>
      body.action !== 'assign' ||
      (body.collectionIds?.length ?? 0) + (body.pageLinkIds?.length ?? 0) > 0,
    { message: 'Choose a collection or a Page to add.', path: ['collectionIds'] },
  );

export const productStoreBody = z
  .strictObject({ ...productStorefrontFields, ...productSharedFields })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });
