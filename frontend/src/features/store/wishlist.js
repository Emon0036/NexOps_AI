import { useSyncExternalStore } from 'react';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const wishlistKey = (store) => `nexops:wishlist:v1:${store}`;
const EMPTY = Object.freeze([]);
const listeners = new Set();
const cache = new Map();

function sanitize(value) {
  if (!Array.isArray(value)) return EMPTY;
  const seen = new Set();
  const slugs = [];
  for (const slug of value) {
    if (typeof slug !== 'string' || !SLUG.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    slugs.push(slug);
    if (slugs.length >= 30) break;
  }
  return slugs.length ? Object.freeze(slugs) : EMPTY;
}

function read(store) {
  try {
    return window.localStorage.getItem(wishlistKey(store));
  } catch {
    return null;
  }
}

export function getWishlist(store) {
  const raw = read(store);
  const hit = cache.get(store);
  if (hit?.raw === raw) return hit.slugs;
  let slugs;
  try {
    slugs = raw ? sanitize(JSON.parse(raw)) : EMPTY;
  } catch {
    slugs = EMPTY;
  }
  cache.set(store, { raw, slugs });
  return slugs;
}

function write(store, slugs) {
  const clean = sanitize(slugs);
  try {
    if (clean.length) window.localStorage.setItem(wishlistKey(store), JSON.stringify(clean));
    else window.localStorage.removeItem(wishlistKey(store));
  } catch {
    cache.set(store, { raw: read(store), slugs: clean });
  }
  listeners.forEach((listener) => listener());
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexops:shopping-change', { detail: { store } }));
  }
}

export function replaceWishlist(store, slugs) {
  write(store, slugs);
}

export function toggleWishlist(store, slug) {
  const saved = getWishlist(store);
  const next = saved.includes(slug) ? saved.filter((value) => value !== slug) : [...saved, slug];
  write(store, next);
  return !saved.includes(slug);
}

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useWishlist(store) {
  return useSyncExternalStore(
    subscribe,
    () => getWishlist(store),
    () => EMPTY,
  );
}
