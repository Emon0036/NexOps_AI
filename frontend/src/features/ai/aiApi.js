import { apiRequest } from '../../lib/apiClient.js';

const root = (businessId) => `/businesses/${businessId}/ai`;
/** Drafting waits for the provider (server timeout 20 s by default). */
const GENERATION_TIMEOUT_MS = 45_000;

export const getAiSettings = (businessId, signal) =>
  apiRequest(`${root(businessId)}/settings`, { signal });
export const updateAiSettings = (businessId, body) =>
  apiRequest(`${root(businessId)}/settings`, { method: 'PATCH', body });
export const getAiUsage = (businessId, signal) =>
  apiRequest(`${root(businessId)}/usage`, { signal });
export const getKnowledge = (businessId, signal) =>
  apiRequest(`${root(businessId)}/knowledge`, { signal });
export const createKnowledge = (businessId, body) =>
  apiRequest(`${root(businessId)}/knowledge`, { method: 'POST', body });
export const updateKnowledge = (businessId, id, body) =>
  apiRequest(`${root(businessId)}/knowledge/${id}`, { method: 'PATCH', body });
export const deleteKnowledge = (businessId, id) =>
  apiRequest(`${root(businessId)}/knowledge/${id}`, { method: 'DELETE' });
export const requestSuggestion = (businessId, conversationId) =>
  apiRequest(`/businesses/${businessId}/conversations/${conversationId}/ai-suggestion`, {
    method: 'POST',
    body: {},
    timeoutMs: GENERATION_TIMEOUT_MS,
  });
export const testAiReply = (businessId, message) =>
  apiRequest(`${root(businessId)}/test`, {
    method: 'POST',
    body: { message },
    timeoutMs: GENERATION_TIMEOUT_MS,
  });

export const askInventoryAssistant = (businessId, question) =>
  apiRequest(`${root(businessId)}/assistant`, {
    method: 'POST',
    body: { question },
    timeoutMs: GENERATION_TIMEOUT_MS,
  });

/** A short, honest fallback message for a failed AI request. */
export function aiErrorMessage(error) {
  if (error?.code === 'RATE_LIMITED' || error?.code === 'AI_DAILY_LIMIT') return error.message;
  if (error?.message && /^AI_/.test(error?.code ?? '')) return error.message;
  if (error?.status === 0) return 'The AI request timed out. Reply yourself or try again.';
  return 'AI is unavailable right now. Reply yourself or try again.';
}

export const dailyReport = (id, signal) => apiRequest(root(id) + '/copilot', { signal });
export const askCopilot = (id, body) =>
  apiRequest(root(id) + '/copilot', { method: 'POST', body, timeoutMs: GENERATION_TIMEOUT_MS });
