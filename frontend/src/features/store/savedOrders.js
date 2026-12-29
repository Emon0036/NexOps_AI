/**
 * Orders placed on this device, per store, so a shopper can reopen tracking. Each entry holds
 * the order number, total and the opaque tracking token (which only shows that one order); no
 * name, phone or address is stored.
 */
const MAX_SAVED = 20;
const key = (store) => `nexops:orders:v1:${store}`;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function savedOrders(store) {
  try {
    const list = JSON.parse(window.localStorage.getItem(key(store)) ?? '[]');
    if (!Array.isArray(list)) return [];
    const now = Date.now();
    return list.filter(
      (o) =>
        o &&
        typeof o.orderNumber === 'string' &&
        TOKEN.test(o.token ?? '') &&
        Date.parse(o.expiresAt) > now,
    );
  } catch {
    return [];
  }
}

export function saveOrder(store, entry) {
  const list = [entry, ...savedOrders(store).filter((o) => o.orderNumber !== entry.orderNumber)];
  try {
    window.localStorage.setItem(key(store), JSON.stringify(list.slice(0, MAX_SAVED)));
  } catch {
    // Storage blocked: the confirmation page still shows the link to keep.
  }
}

export const trackingPath = (store, token) => `/store/${store}/orders/track#${token}`;
