export const recentlyViewedKey = (store) => `nexops:recent:v1:${store}`;

export function rememberProduct(store, slug) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(recentlyViewedKey(store)) || '[]');
    const next = [slug, ...raw.filter((value) => value !== slug)].slice(0, 8);
    sessionStorage.setItem(recentlyViewedKey(store), JSON.stringify(next));
  } catch {
    // Session storage can be blocked; recent items remain in memory only for this page.
  }
}

export function getRecentlyViewed(store) {
  try {
    const value = JSON.parse(sessionStorage.getItem(recentlyViewedKey(store)) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
