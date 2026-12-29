import { useSyncExternalStore } from 'react';

/**
 * Whether a CSS media query matches, kept in sync with the viewport. Use it only where the
 * markup itself must differ (not just the styling). Without matchMedia (e.g. jsdom) it returns
 * `fallback`.
 * @param {string} query
 * @param {boolean} [fallback]
 */
export function useMediaQuery(query, fallback = true) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    () => window.matchMedia?.(query).matches ?? fallback,
    () => fallback,
  );
}
