import { apiRequest } from '../../lib/apiClient.js';

// Promotions, published content, moderation and contact messages (Commerce 2.2 E02B).
const store = (businessId) => `/businesses/${businessId}/storefront`;
const send = (method, path, body) => apiRequest(path, { method, body });

export const listPromotions = (id, signal) => apiRequest(`${store(id)}/promotions`, { signal });
export const savePromotion = (id, body, promotionId) =>
  promotionId
    ? send('PUT', `${store(id)}/promotions/${promotionId}`, body)
    : send('POST', `${store(id)}/promotions`, body);
export const setPromotionStatus = (id, promotionId, status) =>
  send('PATCH', `${store(id)}/promotions/${promotionId}/status`, { status });
export const deletePromotion = (id, promotionId) =>
  send('DELETE', `${store(id)}/promotions/${promotionId}`);
export const previewPromotions = (id, body) =>
  send('POST', `${store(id)}/promotions/preview`, body);

export const listContent = (id, signal) => apiRequest(`${store(id)}/content`, { signal });
export const saveContent = (id, body, entryId) =>
  entryId
    ? send('PUT', `${store(id)}/content/${entryId}`, body)
    : send('POST', `${store(id)}/content`, body);
export const setContentStatus = (id, entryId, status) =>
  send('PATCH', `${store(id)}/content/${entryId}/status`, { status });
export const deleteContent = (id, entryId) => send('DELETE', `${store(id)}/content/${entryId}`);
export const getNewsletter = (id, signal) => apiRequest(`${store(id)}/newsletter`, { signal });

export const listReviews = (id, signal) => apiRequest(`${store(id)}/reviews`, { signal });
export const updateReview = (id, reviewId, body) =>
  send('PATCH', `${store(id)}/reviews/${reviewId}`, body);
export const listQuestions = (id, signal) => apiRequest(`${store(id)}/questions`, { signal });
export const updateQuestion = (id, questionId, body) =>
  send('PATCH', `${store(id)}/questions/${questionId}`, body);

export const listContactMessages = (id, signal) =>
  apiRequest(`${store(id)}/contact-messages`, { signal });
export const deleteContactMessage = (id, messageId) =>
  send('DELETE', `${store(id)}/contact-messages/${messageId}`);
export const setContactMessageStatus = (id, messageId, status) =>
  send('PATCH', `${store(id)}/contact-messages/${messageId}`, { status });
