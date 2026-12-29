import { apiRequest } from '../../lib/apiClient.js';

const root = (businessId) => `/businesses/${businessId}/web-chats`;

export const listWebChats = (businessId, filter, signal) =>
  apiRequest(`${root(businessId)}?filter=${encodeURIComponent(filter)}`, { signal });
export const getWebChat = (businessId, chatId, signal) =>
  apiRequest(`${root(businessId)}/${chatId}`, { signal });
export const replyWebChat = (businessId, chatId, body) =>
  apiRequest(`${root(businessId)}/${chatId}/messages`, { method: 'POST', body });
export const setWebChatStatus = (businessId, chatId, status) =>
  apiRequest(`${root(businessId)}/${chatId}`, { method: 'PATCH', body: { status } });
export const deleteWebChat = (businessId, chatId) =>
  apiRequest(`${root(businessId)}/${chatId}`, { method: 'DELETE' });
