import { apiRequest } from '../../lib/apiClient.js';

const path = (slug) => `/storefronts/${encodeURIComponent(slug)}`;

export const getStore = (slug, signal, { ref } = {}) =>
  apiRequest(`${path(slug)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, { signal });

export const PAGE_SIZE = 24;
export const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name', label: 'Name' },
];

export function listProducts(
  slug,
  { search, category, collection, ref, sort, page, pageSize, brand, maxPrice, inStock } = {},
  signal,
) {
  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (category) query.set('category', category);
  if (collection) query.set('collection', collection);
  if (ref) query.set('ref', ref);
  if (brand) query.set('brand', brand);
  if (maxPrice) query.set('maxPrice', String(maxPrice));
  if (inStock) query.set('inStock', 'true');
  if (sort && sort !== 'newest') query.set('sort', sort);
  if (page > 1) query.set('page', String(page));
  if (pageSize) query.set('pageSize', String(pageSize));
  const suffix = query.size ? `?${query}` : '';
  return apiRequest(`${path(slug)}/products${suffix}`, { signal });
}

/** What the filter panel offers: categories (with a photo), brands and the highest price. */
export const getFacets = (slug, signal) => apiRequest(`${path(slug)}/facets`, { signal });

/** Current price and stock for the products in a cart (unknown or hidden ones are left out). */
export const lookupProducts = (slug, slugs, signal) =>
  apiRequest(`${path(slug)}/products?slugs=${slugs.map(encodeURIComponent).join(',')}`, {
    signal,
  });

export const getProduct = (slug, productSlug, signal) =>
  apiRequest(`${path(slug)}/products/${encodeURIComponent(productSlug)}`, { signal });

/** The API answers 404 for unknown or unpublished stores and 400 for malformed slugs. */
export const isMissing = (error) => error?.status === 404 || error?.status === 400;

export const POLICIES = {
  shipping: 'Shipping policy',
  returns: 'Returns policy',
  privacy: 'Privacy policy',
};

/** Server-side prices, stock and delivery for the cart (nothing is trusted from the browser). */
export const quoteCart = (slug, body, signal) =>
  apiRequest(`${path(slug)}/checkout/quote`, { method: 'POST', body, signal });

/** Places a cash-on-delivery order; a retry with the same requestKey returns the same order. */
export const placeOrder = (slug, body) =>
  apiRequest(`${path(slug)}/orders`, { method: 'POST', body, timeoutMs: 30_000 });

export const trackOrder = (slug, token, signal) =>
  apiRequest(`${path(slug)}/orders/track`, { method: 'POST', body: { token }, signal });
