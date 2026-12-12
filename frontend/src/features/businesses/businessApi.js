import { apiRequest } from '../../lib/apiClient.js';

/**
 * Workspace API calls. The server decides membership and role on every request; nothing here
 * (including the business ID in the URL) grants access by itself.
 */

const enc = encodeURIComponent;
const biz = (businessId) => `/businesses/${enc(businessId)}`;

export const listBusinesses = (signal) =>
  apiRequest('/businesses', { signal }).then((r) => r.businesses);

export const createBusiness = (body) =>
  apiRequest('/businesses', { method: 'POST', body }).then((r) => r.business);

export const getBusiness = (businessId, signal) =>
  apiRequest(biz(businessId), { signal }).then((r) => r.business);

export const updateBusiness = (businessId, body) =>
  apiRequest(biz(businessId), { method: 'PATCH', body }).then((r) => r.business);

export const getOverview = (businessId, signal) =>
  apiRequest(`${biz(businessId)}/overview`, { signal });

export const listTeam = (businessId, signal) =>
  apiRequest(`${biz(businessId)}/members`, { signal });

export const inviteMember = (businessId, body) =>
  apiRequest(`${biz(businessId)}/members`, { method: 'POST', body }).then((r) => r.invitation);

export const changeMemberRole = (businessId, userId, role) =>
  apiRequest(`${biz(businessId)}/members/${enc(userId)}`, {
    method: 'PATCH',
    body: { role },
  }).then((r) => r.member);

export const removeMember = (businessId, userId) =>
  apiRequest(`${biz(businessId)}/members/${enc(userId)}`, { method: 'DELETE' });

export const revokeInvitation = (businessId, invitationId) =>
  apiRequest(`${biz(businessId)}/invitations/${enc(invitationId)}`, { method: 'DELETE' });

export const listMyInvitations = (signal) =>
  apiRequest('/invitations', { signal }).then((r) => r.invitations);

export const acceptInvitation = (invitationId) =>
  apiRequest(`/invitations/${enc(invitationId)}/accept`, { method: 'POST', body: {} }).then(
    (r) => r.business,
  );

export const declineInvitation = (invitationId) =>
  apiRequest(`/invitations/${enc(invitationId)}/decline`, { method: 'POST', body: {} });

/** Profile fields as the forms edit them. */
export const BUSINESS_CATEGORIES = [
  'Fashion & Clothing',
  'Electronics & Gadgets',
  'Beauty & Personal care',
  'Home & Living',
  'Food & Grocery',
  'General store',
];

const MARK_COLORS = ['#5B5FEF', '#0EA5E9', '#16A34A', '#D97706', '#DB2777', '#7C3AED', '#0D9488'];

/** Display-only extras (initials and a stable colour) derived from the real business. */
export function withMark(business) {
  const words = business.name.trim().split(/\s+/).filter(Boolean);
  const initials = (
    words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
  ).toUpperCase();
  const hash = [...business.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return { ...business, initials, color: MARK_COLORS[hash % MARK_COLORS.length] };
}
