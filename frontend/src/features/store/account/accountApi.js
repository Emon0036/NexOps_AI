import { apiRequest } from '../../../lib/apiClient.js';

/** Store customer accounts (Commerce 2.2 E01C). One account per store, whichever Page link. */
const base = (slug) => `/storefronts/${encodeURIComponent(slug)}/account`;

export const getSession = (slug, signal) => apiRequest(`${base(slug)}/session`, { signal });
export const register = (slug, body) =>
  apiRequest(`${base(slug)}/register`, { method: 'POST', body });
export const login = (slug, body) => apiRequest(`${base(slug)}/login`, { method: 'POST', body });
export const logout = (slug) => apiRequest(`${base(slug)}/logout`, { method: 'POST', body: {} });
export const forgotPassword = (slug, email) =>
  apiRequest(`${base(slug)}/password/forgot`, { method: 'POST', body: { email } });
export const resetPassword = (slug, token, password) =>
  apiRequest(`${base(slug)}/password/reset`, { method: 'POST', body: { token, password } });
export const verifyEmail = (slug, token) =>
  apiRequest(`${base(slug)}/email/verify`, { method: 'POST', body: { token } });
export const resendVerification = (slug) =>
  apiRequest(`${base(slug)}/email/resend`, { method: 'POST', body: {} });
export const updateProfile = (slug, body) =>
  apiRequest(`${base(slug)}/profile`, { method: 'PATCH', body });
export const changePassword = (slug, body) =>
  apiRequest(`${base(slug)}/password`, { method: 'POST', body });
export const deleteAccount = (slug, body) =>
  apiRequest(`${base(slug)}/delete`, { method: 'POST', body });
export const requestEmailChange = (slug, body) =>
  apiRequest(`${base(slug)}/email`, { method: 'POST', body });

export const listAddresses = (slug, signal) => apiRequest(`${base(slug)}/addresses`, { signal });
export const createAddress = (slug, body) =>
  apiRequest(`${base(slug)}/addresses`, { method: 'POST', body });
export const updateAddress = (slug, id, body) =>
  apiRequest(`${base(slug)}/addresses/${encodeURIComponent(id)}`, { method: 'PATCH', body });
export const setDefaultAddress = (slug, id) =>
  apiRequest(`${base(slug)}/addresses/${encodeURIComponent(id)}/default`, {
    method: 'POST',
    body: {},
  });
export const deleteAddress = (slug, id) =>
  apiRequest(`${base(slug)}/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** Orders placed while signed in to this account; also answers after the store closes. */
export const listAccountOrders = (slug, { page, pageSize }, signal) =>
  apiRequest(`${base(slug)}/orders?page=${page}&pageSize=${pageSize}`, { signal });
export const getAccountOrder = (slug, orderNumber, signal) =>
  apiRequest(`${base(slug)}/orders/${encodeURIComponent(orderNumber)}`, { signal });

/** Asks the store to cancel the order or take items back. Returns the order as it is now. */
export const requestOrderChange = (slug, orderNumber, body) =>
  apiRequest(`${base(slug)}/orders/${encodeURIComponent(orderNumber)}/requests`, {
    method: 'POST',
    body,
  });
export const withdrawRequest = (slug, orderNumber, id) =>
  apiRequest(
    `${base(slug)}/orders/${encodeURIComponent(orderNumber)}/requests/${encodeURIComponent(id)}/withdraw`,
    { method: 'POST', body: {} },
  );
/** What of an earlier order can go into a new cart now. */
export const reorder = (slug, orderNumber) =>
  apiRequest(`${base(slug)}/orders/${encodeURIComponent(orderNumber)}/reorder`, {
    method: 'POST',
    body: {},
  });
export const updateNotifications = (slug, body) =>
  apiRequest(`${base(slug)}/notifications`, { method: 'PATCH', body });

export const getShopping = (slug, signal) => apiRequest(`${base(slug)}/shopping`, { signal });
export const mergeShopping = (slug, body) =>
  apiRequest(`${base(slug)}/shopping/merge`, { method: 'POST', body });
export const replaceShopping = (slug, body) =>
  apiRequest(`${base(slug)}/shopping`, { method: 'PUT', body });

/** True when the store session ended (signed out elsewhere, expired, or password reset). */
export const isSignedOut = (error) => error?.code === 'CUSTOMER_UNAUTHENTICATED';
