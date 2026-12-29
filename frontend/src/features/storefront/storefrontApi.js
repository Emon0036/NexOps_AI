import { apiRequest } from '../../lib/apiClient.js';

const base = (businessId) => `/businesses/${businessId}`;

export const getStorefront = (businessId, signal) =>
  apiRequest(`${base(businessId)}/storefront`, { signal });
export const saveStorefront = (businessId, body) =>
  apiRequest(`${base(businessId)}/storefront`, { method: 'PUT', body });
export const setStorefrontStatus = (businessId, status) =>
  apiRequest(`${base(businessId)}/storefront/status`, { method: 'PATCH', body: { status } });

export function listStoreProducts(businessId, { search, visibility, page }, signal) {
  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (visibility) query.set('visibility', visibility);
  if (page > 1) query.set('page', String(page));
  const suffix = query.size ? `?${query}` : '';
  return apiRequest(`${base(businessId)}/storefront/products${suffix}`, { signal });
}
export const updateStoreProduct = (businessId, productId, body) =>
  apiRequest(`${base(businessId)}/storefront/products/${productId}`, { method: 'PATCH', body });

// Commerce 2.2: Page links, collections, variant groups, listing grants and bulk actions.
const store = (businessId) => `${base(businessId)}/storefront`;
const qs = (params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && !(key === 'page' && value <= 1)) {
      query.set(key, String(value));
    }
  }
  return query.size ? `?${query}` : '';
};

export const listPageLinks = (businessId, signal) =>
  apiRequest(`${store(businessId)}/pages`, { signal });
export const linkPage = (businessId, body) =>
  apiRequest(`${store(businessId)}/pages`, { method: 'POST', body });
export const updatePageLink = (businessId, linkId, body) =>
  apiRequest(`${store(businessId)}/pages/${linkId}`, { method: 'PATCH', body });
export const reverifyPageLink = (businessId, linkId) =>
  apiRequest(`${store(businessId)}/pages/${linkId}/verify`, { method: 'POST' });
export const unlinkPage = (businessId, linkId) =>
  apiRequest(`${store(businessId)}/pages/${linkId}`, { method: 'DELETE' });

export const listCollections = (businessId, signal) =>
  apiRequest(`${store(businessId)}/collections`, { signal });
export const createCollection = (businessId, body) =>
  apiRequest(`${store(businessId)}/collections`, { method: 'POST', body });
export const updateCollection = (businessId, id, body) =>
  apiRequest(`${store(businessId)}/collections/${id}`, { method: 'PATCH', body });
export const deleteCollection = (businessId, id) =>
  apiRequest(`${store(businessId)}/collections/${id}`, { method: 'DELETE' });

export const listFamilies = (businessId, signal) =>
  apiRequest(`${store(businessId)}/families`, { signal });
export const createFamily = (businessId, body) =>
  apiRequest(`${store(businessId)}/families`, { method: 'POST', body });
export const deleteFamily = (businessId, id) =>
  apiRequest(`${store(businessId)}/families/${id}`, { method: 'DELETE' });

export const listSources = (businessId, signal) =>
  apiRequest(`${store(businessId)}/sources`, { signal });
export const listSourceProducts = (businessId, sourceId, { search, page }, signal) =>
  apiRequest(`${store(businessId)}/sources/${sourceId}/products${qs({ search, page })}`, {
    signal,
  });
export const grantListings = (businessId, body) =>
  apiRequest(`${store(businessId)}/listings`, { method: 'POST', body });
export const listListings = (businessId, { search, state, page }, signal) =>
  apiRequest(`${store(businessId)}/listings${qs({ search, state, page })}`, { signal });
export const updateListing = (businessId, id, body) =>
  apiRequest(`${store(businessId)}/listings/${id}`, { method: 'PATCH', body });
export const revokeListing = (businessId, id) =>
  apiRequest(`${store(businessId)}/listings/${id}`, { method: 'DELETE' });
export const bulkUpdate = (businessId, body) =>
  apiRequest(`${store(businessId)}/bulk`, { method: 'POST', body });

/** Image types and size the server accepts (it re-checks the bytes). */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Client-side pre-check for a friendlier message; the server is the authority. */
export function imageProblem(file) {
  if (!IMAGE_ACCEPT.split(',').includes(file.type)) return 'Choose a JPEG, PNG or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'Choose an image smaller than 5 MB.';
  return null;
}

export const uploadImage = (businessId, file) =>
  apiRequest(`${base(businessId)}/media`, { method: 'POST', file, timeoutMs: 60_000 });

/** Public storefront path for a slug (the customer pages arrive in E02). */
export const storePath = (slug) => `/store/${slug}`;

export { formatMoney } from '../../shared/lib/money.js';

// WCAG relative luminance, mirrored from the server so the preview shows the same text colour.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export const isHexColor = (value) => /^#[0-9a-fA-F]{6}$/.test(value);
export function accentTextColor(accent) {
  if (!isHexColor(accent)) return '#ffffff';
  return contrastRatio(accent, '#ffffff') >= contrastRatio(accent, '#111111')
    ? '#ffffff'
    : '#111111';
}

// Commerce 2.2 E01B: the store editor (theme drafts, preview, publish and history).
const editor = (businessId) => `${store(businessId)}/editor`;
export const getEditor = (businessId, signal) => apiRequest(editor(businessId), { signal });
export const saveThemeDraft = (businessId, body) =>
  apiRequest(`${editor(businessId)}/draft`, { method: 'PUT', body });
export const previewTheme = (businessId, body, signal) =>
  apiRequest(`${editor(businessId)}/preview`, { method: 'POST', body, signal });
export const publishTheme = (businessId, revisionId) =>
  apiRequest(`${editor(businessId)}/publish`, { method: 'POST', body: { revisionId } });
export const listThemeRevisions = (businessId, signal) =>
  apiRequest(`${editor(businessId)}/revisions`, { signal });
export const restoreThemeRevision = (businessId, revisionId, baseRevisionId) =>
  apiRequest(`${editor(businessId)}/revisions/${revisionId}/restore`, {
    method: 'POST',
    body: { baseRevisionId },
  });
export const resetTheme = (businessId, baseRevisionId) =>
  apiRequest(`${editor(businessId)}/reset`, { method: 'POST', body: { baseRevisionId } });
export const mediaContentUrl = (businessId, mediaId) =>
  `/api/v1/businesses/${businessId}/media/${mediaId}/content`;
