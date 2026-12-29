import { useCallback, useEffect, useState } from 'react';

/**
 * Loads data for a key (which must include every ID the request depends on, e.g. the business
 * ID). When the key changes, the previous request is aborted and any late answer is ignored,
 * so data from one business can never appear under another.
 *
 * @template T
 * @param {string | null} key  null skips loading.
 * @param {(signal: AbortSignal) => Promise<T>} load
 * @returns {{ status: 'loading'|'ready'|'error', data: T | undefined, error: any, reload: () => void, setData: (next: T) => void }}
 */
export function useResource(key, load) {
  const [state, setState] = useState({ key: null, status: 'loading' });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (key === null) return undefined;
    const controller = new AbortController();
    let current = true;
    // A new key needs no reset here: the check below treats another key's state as loading.
    load(controller.signal).then(
      (data) => current && setState({ key, status: 'ready', data }),
      (error) => current && setState({ key, status: 'error', error }),
    );
    return () => {
      current = false;
      controller.abort();
    };
    // `load` is expected to change with `key`; reloading is explicit via `reload`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const setData = useCallback((data) => setState({ key, status: 'ready', data }), [key]);

  // Never hand out state that belongs to a previous key.
  if (state.key !== key)
    return { status: 'loading', data: undefined, error: null, reload, setData };
  return { status: state.status, data: state.data, error: state.error ?? null, reload, setData };
}
