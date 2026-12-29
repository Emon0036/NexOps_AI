import { cents } from '../operations/orderPlacement.js';
import { grantIsEffective } from './listingRules.js';
import { parseJson } from './publicShapes.js';

/**
 * A shopper's basket resolved against what the selling store may sell right now: its own visible
 * SKUs plus the published listings it was granted by other businesses of the same owner. The
 * quote, the order and the staff promotion test all read it from here, so they cannot disagree.
 */

const COLUMNS = `p.id, p.business_id AS source_id, p.name, p.category, p.price, p.stock_qty,
  p.variant_options,
  (SELECT m.storage_key FROM product_images pi
     JOIN media_assets m ON m.business_id = pi.business_id AND m.id = pi.media_id
    WHERE pi.business_id = p.business_id AND pi.product_id = p.id
    ORDER BY pi.position LIMIT 1) AS storage_key`;

/**
 * @param {string} businessId The selling store's business.
 * @param {{ slug: string, quantity: number }[]} items
 * @returns {Promise<{ slug: string, quantity: number, product: null | {
 *   id: string, sourceBusinessId: string, own: boolean, listingId: string|null, name: string,
 *   category: string|null, unitCents: bigint, stock: number, options: object|null,
 *   storageKey: string|null, collectionIds: string[] } }[]>} in the order asked for; `product` is
 *   null when the store does not sell that slug now.
 */
export async function loadBasket(db, businessId, items) {
  const slugs = items.map((i) => i.slug);
  if (!slugs.length) return [];
  const [own] = await db.query(
    `SELECT ${COLUMNS}, p.slug, ol.id AS listing_id
       FROM products p
       LEFT JOIN store_listings ol ON ol.store_business_id = p.business_id
             AND ol.source_business_id = p.business_id AND ol.product_id = p.id
      WHERE p.business_id = ? AND p.storefront_visible = TRUE AND p.status = 'active'
        AND p.slug IN (?)`,
    [businessId, slugs],
  );
  // One settlement currency per store: a source priced in another currency is not sold.
  const [granted] = await db.query(
    `SELECT ${COLUMNS}, l.slug, l.id AS listing_id
       FROM store_listings l
       JOIN products p ON p.business_id = l.source_business_id AND p.id = l.product_id
       JOIN businesses sb ON sb.id = l.source_business_id
       JOIN businesses b ON b.id = l.store_business_id AND b.currency = sb.currency
      WHERE l.store_business_id = ? AND l.published = TRUE AND p.status = 'active'
        AND l.slug IN (?) AND ${grantIsEffective('l')}`,
    [businessId, slugs],
  );
  // The store's own product wins if both ever had the same address, as in the catalog.
  const bySlug = new Map([...granted, ...own].map((row) => [row.slug, row]));
  const collections = await collectionsOf(
    db,
    businessId,
    [...bySlug.values()].map((row) => row.listing_id).filter(Boolean),
  );
  return items.map(({ slug, quantity }) => {
    const row = bySlug.get(slug);
    if (!row) return { slug, quantity, product: null };
    const listingId = row.listing_id === null ? null : String(row.listing_id);
    return {
      slug,
      quantity,
      product: {
        id: String(row.id),
        sourceBusinessId: String(row.source_id),
        own: String(row.source_id) === String(businessId),
        listingId,
        name: row.name,
        category: row.category,
        unitCents: cents(row.price),
        stock: Number(row.stock_qty),
        options: parseJson(row.variant_options),
        storageKey: row.storage_key,
        collectionIds: collections.get(listingId) ?? [],
      },
    };
  });
}

async function collectionsOf(db, businessId, listingIds) {
  const map = new Map();
  if (!listingIds.length) return map;
  const [rows] = await db.query(
    `SELECT listing_id, collection_id FROM collection_listings
      WHERE business_id = ? AND listing_id IN (?)`,
    [businessId, listingIds],
  );
  for (const row of rows) {
    const id = String(row.listing_id);
    map.set(id, [...(map.get(id) ?? []), String(row.collection_id)]);
  }
  return map;
}

/** Basket lines as the promotion engine reads them (lines the store does not sell left out). */
export const pricingLines = (basket) =>
  basket
    .filter((line) => line.product)
    .map(({ slug, quantity, product }) => ({
      key: slug,
      name: product.name,
      productId: product.own ? product.id : null,
      listingId: product.listingId,
      category: product.category,
      collectionIds: product.collectionIds,
      unitCents: product.unitCents,
      quantity,
    }));

/**
 * The fee of a delivery option before promotions. The store's free-delivery threshold is an offer
 * on standard delivery; express and pickup always cost what the owner set.
 */
export function optionFee(option, freeDeliveryMin, subtotal) {
  const free =
    option.kind === 'standard' && freeDeliveryMin !== null && subtotal >= cents(freeDeliveryMin);
  return free ? 0n : cents(option.fee);
}
