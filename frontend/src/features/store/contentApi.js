import { apiRequest } from '../../lib/apiClient.js';

// Reviews, questions, published pages, contact and newsletter (Commerce 2.2 E02B).
const path = (slug) => `/storefronts/${encodeURIComponent(slug)}`;
const productPath = (slug, product) => `${path(slug)}/products/${encodeURIComponent(product)}`;
const post = (url, body) => apiRequest(url, { method: 'POST', body });

export const getCommunity = (slug, product, signal) =>
  apiRequest(`${productPath(slug, product)}/community`, { signal });
export const askQuestion = (slug, product, body) =>
  post(`${productPath(slug, product)}/questions`, body);
export const getReviewItems = (slug, token) => post(`${path(slug)}/reviews/items`, { token });
export const submitReview = (slug, body) => post(`${path(slug)}/reviews`, body);
export const getContent = (slug, signal) => apiRequest(`${path(slug)}/content`, { signal });
export const getPost = (slug, entry, signal) =>
  apiRequest(`${path(slug)}/content/journal/${encodeURIComponent(entry)}`, { signal });
export const sendContactMessage = (slug, body) => post(`${path(slug)}/contact`, body);
export const subscribe = (slug, body) => post(`${path(slug)}/newsletter`, body);
export const confirmSubscription = (slug, token) =>
  post(`${path(slug)}/newsletter/confirm`, { token });
export const unsubscribe = (slug, token) => post(`${path(slug)}/newsletter/unsubscribe`, { token });
