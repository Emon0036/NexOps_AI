import { useSyncExternalStore } from 'react';

/**
 * Per-store shopping cart in localStorage. Only product slugs and quantities are kept: prices,
 * names and stock always come fresh from the API, so a stored cart can never fake a price.
 * Each store has its own key, so carts never mix between brands.
 */
export const MAX_LINES = 30;
export const MAX_QTY = 10;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EMPTY = Object.freeze([]);

export const cartKey = (store) => `nexops:cart:v1:${store}`;

const listeners = new Set();
const cache = new Map(); // store -> { raw, lines }

function sanitize(value) {
  if (!Array.isArray(value)) return EMPTY;
  const seen = new Set();
  const lines = [];
  for (const item of value) {
    if (lines.length >= MAX_LINES) break;
    const slug = item?.slug;
    if (typeof slug !== 'string' || slug.length > 160 || !SLUG.test(slug) || seen.has(slug))
      continue;
    const qty = Math.min(MAX_QTY, Math.max(1, Math.trunc(Number(item.qty)) || 1));
    seen.add(slug);
    lines.push({ slug, qty });
  }
  return lines.length ? Object.freeze(lines) : EMPTY;
}

function readRaw(store) {
  try {
    return window.localStorage.getItem(cartKey(store));
  } catch {
    return null;
  }
}

export function getCart(store) {
  const raw = readRaw(store);
  const hit = cache.get(store);
  if (hit && hit.raw === raw) return hit.lines;
  let lines;
  try {
    lines = raw ? sanitize(JSON.parse(raw)) : EMPTY;
  } catch {
    lines = EMPTY;
  }
  cache.set(store, { raw, lines });
  return lines;
}

export function replaceCart(store, lines) {
  write(store, sanitize(lines));
}

function write(store, lines) {
  const clean = sanitize(lines);
  try {
    if (clean.length) window.localStorage.setItem(cartKey(store), JSON.stringify(clean));
    else window.localStorage.removeItem(cartKey(store));
  } catch {
    // Storage full or blocked: keep the cart for this page view only.
    cache.set(store, { raw: readRaw(store), lines: clean });
  }
  listeners.forEach((listener) => listener());
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexops:shopping-change', { detail: { store } }));
  }
}

/** @returns {'added' | 'full' | 'max'} */
export function addToCart(store, slug, qty = 1) {
  const lines = getCart(store);
  const existing = lines.find((line) => line.slug === slug);
  if (!existing && lines.length >= MAX_LINES) return 'full';
  if (existing && existing.qty >= MAX_QTY) return 'max';
  write(
    store,
    existing
      ? lines.map((line) =>
          line.slug === slug ? { slug, qty: Math.min(MAX_QTY, line.qty + qty) } : line,
        )
      : [...lines, { slug, qty: Math.min(MAX_QTY, qty) }],
  );
  return 'added';
}

/**
 * Raises the cart to at least these quantities in one change, so repeating it adds nothing more.
 * @param {{ slug: string, qty: number }[]} wanted
 * @returns {Set<string>} the slugs that are in the cart now
 */
export function ensureInCart(store, wanted) {
  const lines = getCart(store).map((line) => {
    const more = wanted.find((w) => w.slug === line.slug);
    return more ? { ...line, qty: Math.max(line.qty, more.qty) } : line;
  });
  const have = new Set(lines.map((line) => line.slug));
  write(store, [...lines, ...wanted.filter((w) => !have.has(w.slug))]);
  return new Set(getCart(store).map((line) => line.slug));
}

export function setQuantity(store, slug, qty) {
  write(
    store,
    getCart(store).map((line) => (line.slug === slug ? { slug, qty } : line)),
  );
}

export function removeFromCart(store, slug) {
  write(
    store,
    getCart(store).filter((line) => line.slug !== slug),
  );
}

function subscribe(listener) {
  listeners.add(listener);
  // Other tabs change localStorage too.
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** The cart lines for one store, kept in step across components and tabs. */
export function useCart(store) {
  return useSyncExternalStore(
    subscribe,
    () => getCart(store),
    () => EMPTY,
  );
}

export const cartCount = (lines) => lines.reduce((sum, line) => sum + line.qty, 0);

/** Removes the given products (e.g. those just ordered) and keeps anything added meanwhile. */
export function removeManyFromCart(store, slugs) {
  const drop = new Set(slugs);
  write(
    store,
    getCart(store).filter((line) => !drop.has(line.slug)),
  );
}
