import { apiRequest } from '../../lib/apiClient.js';

/**
 * Website chat for shoppers. A guest chat is opened by its token (a random secret for this one
 * chat, kept per store on this device). A signed-in shopper's chat is `{ account: true }`: the
 * server finds it from the store session, so nothing about it is stored here.
 * `chat` below is one of those two references.
 */
const base = (slug) => `/storefronts/${encodeURIComponent(slug)}/chat`;
const key = (slug) => `nexops:chat:v1:${slug}`;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function savedChatToken(slug) {
  try {
    const value = window.localStorage.getItem(key(slug));
    return value && TOKEN.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveChatToken(slug, token) {
  try {
    if (token) window.localStorage.setItem(key(slug), token);
    else window.localStorage.removeItem(key(slug));
  } catch {
    // Storage blocked: the chat still works until the page is closed.
  }
}

export const startChat = (slug, chat, signal) =>
  apiRequest(base(slug), { method: 'POST', body: chat ?? {}, signal });

/** Waits for the assistant's answer, so it allows longer than an ordinary request. */
export const sendChatMessage = (slug, body) =>
  apiRequest(`${base(slug)}/messages`, { method: 'POST', body, timeoutMs: 30_000 });

export const syncChat = (slug, chat, after, signal) =>
  apiRequest(`${base(slug)}/sync`, {
    method: 'POST',
    body: after ? { ...chat, after } : chat,
    signal,
  });

export const askForPerson = (slug, chat) =>
  apiRequest(`${base(slug)}/handoff`, { method: 'POST', body: chat });

export const deleteChat = (slug, chat) =>
  apiRequest(`${base(slug)}/delete`, { method: 'POST', body: chat });

/** Saves a guest chat to the signed-in account. Its token stops working. */
export const attachChat = (slug, token) =>
  apiRequest(`${base(slug)}/attach`, { method: 'POST', body: { token } });

/** Where the shopper is, so answers can refer to "this product" or the cart. */
export function pageContext(pathname, slug) {
  const rest = pathname.replace(`/store/${slug}`, '').replace(/^\/+|\/+$/g, '');
  const [first, second] = rest.split('/');
  if (!first) return { type: 'home' };
  if (first === 'products' && second) return { type: 'product', productSlug: second };
  if (first === 'products') return { type: 'catalog' };
  if (first === 'cart') return { type: 'cart' };
  if (first === 'checkout') return { type: 'checkout' };
  return { type: 'other' };
}
