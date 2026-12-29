import { apiRequest } from '../../lib/apiClient.js';

const root = (businessId) => `/businesses/${businessId}`;
export const getChannels = (businessId, signal) =>
  apiRequest(`${root(businessId)}/channels`, { signal });
export const syncChannel = (businessId, channelId) =>
  apiRequest(`${root(businessId)}/channels/${channelId}/sync`, { method: 'POST', body: {} });
export const setChannelScanMode = (businessId, channelId, scanMode) =>
  apiRequest(`${root(businessId)}/channels/${channelId}/scan-mode`, {
    method: 'PATCH',
    body: { scanMode },
  });
export const disconnectChannel = (businessId, channelId) =>
  apiRequest(`${root(businessId)}/channels/${channelId}`, { method: 'DELETE' });
export const getConversations = (businessId, { status = 'all', search = '' } = {}, signal) => {
  const query = new URLSearchParams({ status, ...(search ? { search } : {}) });
  return apiRequest(`${root(businessId)}/conversations?${query}`, { signal });
};
export const getMessages = (businessId, conversationId, signal) =>
  apiRequest(`${root(businessId)}/conversations/${conversationId}/messages`, { signal });
export const sendMessage = (businessId, conversationId, body) =>
  apiRequest(`${root(businessId)}/conversations/${conversationId}/messages`, {
    method: 'POST',
    body,
  });
export const acknowledgeUnknownDelivery = (businessId, conversationId) =>
  apiRequest(`${root(businessId)}/conversations/${conversationId}/unknown-delivery/acknowledge`, {
    method: 'POST',
    body: {},
  });
export const setConversationStatus = (businessId, conversationId, status) =>
  apiRequest(`${root(businessId)}/conversations/${conversationId}/status`, {
    method: 'PATCH',
    body: { status },
  });

// --- Owner self-service Facebook login (Phase 07B) ---
export const startMetaOAuth = (businessId) =>
  apiRequest(`${root(businessId)}/channels/meta/oauth`, { method: 'POST', body: {} });
export const completeMetaOAuth = (body) =>
  apiRequest('/oauth/meta/callback', { method: 'POST', body });
export const selectMetaPage = (businessId, flowId, pageId) =>
  apiRequest(`${root(businessId)}/channels/meta/oauth/${flowId}/pages`, {
    method: 'POST',
    body: { pageId },
  });
