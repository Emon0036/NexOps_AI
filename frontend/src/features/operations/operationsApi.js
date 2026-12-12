import { apiRequest } from '../../lib/apiClient.js';

const base = (businessId) => `/businesses/${businessId}`;
export const listProducts = (businessId, signal) =>
  apiRequest(`${base(businessId)}/products`, { signal });
export const createProduct = (businessId, body) =>
  apiRequest(`${base(businessId)}/products`, { method: 'POST', body });
export const updateProduct = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/products/${id}`, { method: 'PATCH', body });
export const listInventory = (businessId, signal) =>
  apiRequest(`${base(businessId)}/inventory`, { signal });
export const getInventoryAlerts = (businessId, signal) =>
  apiRequest(`${base(businessId)}/inventory/alerts`, { signal });
export const adjustStock = (businessId, body) =>
  apiRequest(`${base(businessId)}/inventory/adjustments`, { method: 'POST', body });
export const listCustomers = (businessId, signal) =>
  apiRequest(`${base(businessId)}/customers`, { signal });
export const createCustomer = (businessId, body) =>
  apiRequest(`${base(businessId)}/customers`, { method: 'POST', body });
export const updateCustomer = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/customers/${id}`, { method: 'PATCH', body });
export const listOrders = (businessId, signal) =>
  apiRequest(`${base(businessId)}/orders`, { signal });
export const createOrder = (businessId, body) =>
  apiRequest(`${base(businessId)}/orders`, { method: 'POST', body });
export const changeOrderStatus = (businessId, id, status) =>
  apiRequest(`${base(businessId)}/orders/${id}/status`, { method: 'PATCH', body: { status } });
export const changePaymentStatus = (businessId, id, paymentStatus) =>
  apiRequest(`${base(businessId)}/orders/${id}/payment-status`, {
    method: 'PATCH',
    body: { paymentStatus },
  });
export const listExpenses = (businessId, signal) =>
  apiRequest(`${base(businessId)}/expenses`, { signal });
export const createExpense = (businessId, body) =>
  apiRequest(`${base(businessId)}/expenses`, { method: 'POST', body });
export const updateExpense = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/expenses/${id}`, { method: 'PATCH', body });
export const deleteExpense = (businessId, id) =>
  apiRequest(`${base(businessId)}/expenses/${id}`, { method: 'DELETE' });
export const getAnalytics = (businessId, signal) =>
  apiRequest(`${base(businessId)}/analytics`, { signal });
