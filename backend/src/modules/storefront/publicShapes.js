import { publicMediaUrl } from '../media/media.service.js';

/** Strict public DTO pieces shared by the catalog, the store document and the editor preview. */

export const parseJson = (value) =>
  typeof value === 'string' ? JSON.parse(value) : (value ?? null);

export const publicImage = (r) =>
  r && r.storage_key
    ? {
        url: publicMediaUrl(r.storage_key),
        alt: r.alt_text ?? null,
        width: Number(r.width),
        height: Number(r.height),
      }
    : null;

/** One catalog card. Never cost, exact stock or internal IDs. */
export function catalogItem(r, currency, image = publicImage) {
  return {
    slug: r.slug,
    name: r.name,
    category: r.category,
    brand: r.brand,
    price: r.price,
    currency,
    inStock: Number(r.stock_qty) > 0,
    // Published reviews from verified buyers of this store, or null while there are none.
    rating: Number(r.rating_count)
      ? { average: Math.round(Number(r.rating_average) * 10) / 10, count: Number(r.rating_count) }
      : null,
    variant: r.family_id ? { family: r.family_name, options: parseJson(r.variant_options) } : null,
    image: image(r),
  };
}
