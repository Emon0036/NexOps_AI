import { apiRequest } from '../../lib/apiClient.js';

const base = (businessId) => `/businesses/${businessId}`;
export const listProducts = (businessId, signal, page = 1) =>
  apiRequest(`${base(businessId)}/products` + (page > 1 ? `?page=${page}` : ''), { signal });
export const createProduct = (businessId, body) =>
  apiRequest(`${base(businessId)}/products`, { method: 'POST', body });
export const updateProduct = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/products/${id}`, { method: 'PATCH', body });
export const listInventory = (businessId, signal, alerts = false) =>
  apiRequest(`${base(businessId)}/inventory` + (alerts ? '?status=alerts' : ''), { signal });
export const getInventoryAlerts = (businessId, signal) =>
  apiRequest(`${base(businessId)}/inventory/alerts`, { signal });
export const adjustStock = (businessId, body) =>
  apiRequest(`${base(businessId)}/inventory/adjustments`, { method: 'POST', body });
export const listCustomers = (businessId, signal, search, page = 1) => {
  const query = new URLSearchParams({ ...(search && { search }), ...(page > 1 && { page }) });
  return apiRequest(`${base(businessId)}/customers` + (query.size ? '?' + query : ''), { signal });
};
export const createCustomer = (businessId, body) =>
  apiRequest(`${base(businessId)}/customers`, { method: 'POST', body });
export const updateCustomer = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/customers/${id}`, { method: 'PATCH', body });
export const eraseCustomer = (businessId, id) =>
  apiRequest(`${base(businessId)}/customers/${id}/erase`, {
    method: 'POST',
    body: { confirm: 'ERASE' },
  });
export const listOrders = (businessId, signal, filters = {}) => {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  return apiRequest(base(businessId) + '/orders' + (query.size ? '?' + query : ''), { signal });
};
export const getOrder = (businessId, id, signal) =>
  apiRequest(`${base(businessId)}/orders/${id}`, { signal });
export const createOrder = (businessId, body) =>
  apiRequest(`${base(businessId)}/orders`, { method: 'POST', body });
/** `extra` may carry `restock` (returns only) and a short `note` for the order timeline. */
export const changeOrderStatus = (businessId, id, status, extra = {}) =>
  apiRequest(`${base(businessId)}/orders/${id}/status`, {
    method: 'PATCH',
    body: { status, ...extra },
  });
export const changePaymentStatus = (businessId, id, paymentStatus, note) =>
  apiRequest(`${base(businessId)}/orders/${id}/payment-status`, {
    method: 'PATCH',
    body: note ? { paymentStatus, note } : { paymentStatus },
  });
export const updateDelivery = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/orders/${id}/delivery`, { method: 'PATCH', body });
/** `items` carry each line's total returned so far, so repeating a request changes nothing. */
export const returnOrderItems = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/orders/${id}/returns`, { method: 'POST', body });
/** Page links, categories and stores to filter orders by, and how many requests are unanswered. */
export const getOrderFilters = (businessId, signal) =>
  apiRequest(`${base(businessId)}/order-filters`, { signal });
/** `refundedTotal` is everything given back so far, so repeating it records nothing new. */
export const recordRefund = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/orders/${id}/refunds`, { method: 'POST', body });
export const decideRequest = (businessId, id, requestId, body) =>
  apiRequest(`${base(businessId)}/orders/${id}/requests/${requestId}/decision`, {
    method: 'POST',
    body,
  });
export const receiveRequestItems = (businessId, id, requestId, body) =>
  apiRequest(`${base(businessId)}/orders/${id}/requests/${requestId}/received`, {
    method: 'POST',
    body,
  });
/** Lines this business stocks on other stores' orders. */
export const listFulfillment = (businessId, query, signal) =>
  apiRequest(`${base(businessId)}/fulfillment?${new URLSearchParams(query)}`, { signal });
export const setLinePacked = (businessId, itemId, packed) =>
  apiRequest(`${base(businessId)}/fulfillment/${itemId}`, { method: 'PATCH', body: { packed } });
export const getCustomerHistory = (businessId, id, signal) =>
  apiRequest(`${base(businessId)}/customers/${id}/orders-summary`, { signal });
export const listAudit = (businessId, signal, query = {}) => {
  const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v));
  return apiRequest(base(businessId) + '/audit' + (params.size ? '?' + params : ''), { signal });
};
/** Owner records: 'customer-accounts', 'cancellations', 'sold-products' or 'defects'. */
export const listRecords = (businessId, list, query, signal) => {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
  return apiRequest(`${base(businessId)}/${list}` + (params.size ? '?' + params : ''), { signal });
};
/** One Excel file as a Blob. The largest files take a while to build. */
export const exportRecords = (businessId, kind, range = {}) =>
  apiRequest(`${base(businessId)}/exports/${kind}`, {
    method: 'POST',
    body: range,
    download: true,
    timeoutMs: 120_000,
  });
export const listExpenses = (businessId, signal, query = '') =>
  apiRequest(`${base(businessId)}/expenses` + query, { signal });
export const createExpense = (businessId, body) =>
  apiRequest(`${base(businessId)}/expenses`, { method: 'POST', body });
export const updateExpense = (businessId, id, body) =>
  apiRequest(`${base(businessId)}/expenses/${id}`, { method: 'PATCH', body });
export const deleteExpense = (businessId, id) =>
  apiRequest(`${base(businessId)}/expenses/${id}`, { method: 'DELETE' });
export const getAnalytics = (businessId, signal, range) =>
  apiRequest(
    `${base(businessId)}/analytics` + (range?.from ? '?' + new URLSearchParams(range) : ''),
    { signal },
  );

export const listMovements = (id, signal, query) =>
  apiRequest(base(id) + '/inventory/movements?' + new URLSearchParams(query), { signal });
