import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

const key = (store) => `nexops:store-mode:v1:${store}`;
const QUERY = '(prefers-color-scheme: dark)';

function read(store) {
  try {
    const value = window.localStorage.getItem(key(store));
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

function subscribe(listener) {
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener?.('change', listener);
  return () => media?.removeEventListener?.('change', listener);
}

/**
 * Light or dark: the shopper's own choice for this store, else what the owner published.
 * @param {string} store   slug
 * @param {'light'|'dark'|'system'} published
 * @param {boolean} fixed  the editor preview always shows the published setting
 */
export function useColorMode(store, published, fixed = false) {
  const [choice, setChoice] = useState(() => (fixed ? null : read(store)));
  const deviceDark = useSyncExternalStore(
    subscribe,
    () => Boolean(window.matchMedia?.(QUERY)?.matches),
    () => false,
  );
  const mode = choice ?? published;
  const dark = mode === 'dark' || (mode === 'system' && deviceDark);
  const toggle = useCallback(() => {
    const next = dark ? 'light' : 'dark';
    setChoice(next);
    try {
      window.localStorage.setItem(key(store), next);
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
  }, [dark, store]);
  return useMemo(() => ({ mode, dark, toggle }), [mode, dark, toggle]);
}
