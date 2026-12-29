/**
 * The Page link a shopping session started from, kept for this browser tab only. It is optional
 * marketing information: the first link that belongs to the store wins, a direct visit has none,
 * and the server decides again (and ignores a link that is no longer active).
 */
const key = (store) => `nexops:ref:v1:${store}`;

/** @param {{ ref: string }[]} pages The Page links this store publishes. */
export function rememberReferral(store, ref, pages = []) {
  if (!ref || !pages.some((page) => page.ref === ref)) return;
  try {
    if (!window.sessionStorage.getItem(key(store))) window.sessionStorage.setItem(key(store), ref);
  } catch {
    // Storage blocked: the order is simply not attributed.
  }
}

export function getReferral(store) {
  try {
    return window.sessionStorage.getItem(key(store));
  } catch {
    return null;
  }
}
