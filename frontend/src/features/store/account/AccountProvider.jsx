import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccountContext, accountSignalKey } from './AccountContext.js';
import { getSession } from './accountApi.js';
import { getShopping, replaceShopping } from './accountApi.js';
import { getCart } from '../cart.js';
import { getWishlist } from '../wishlist.js';
import { replaceCart } from '../cart.js';
import { replaceWishlist } from '../wishlist.js';

/**
 * Loads the store session once per store and keeps every tab in step: signing in or out in one
 * tab (a localStorage signal) or returning to a tab re-checks the session. The session lives in
 * an HttpOnly cookie, so nothing about it is stored in the browser beyond that signal.
 * `shopping` is false for a closed store, which has no cart or wishlist to keep in step.
 */
export function AccountProvider({ slug, shopping: syncShopping = true, children }) {
  const [state, setState] = useState({ status: 'loading', account: null });
  const request = useRef(0);
  const paused = useRef(false); // Set once the account is gone, so nothing is saved to it.

  const refresh = useCallback(() => {
    const id = ++request.current;
    return getSession(slug).then(
      ({ account }) => {
        if (id === request.current) {
          setState({ status: account ? 'signedIn' : 'signedOut', account: account ?? null });
          if (account && syncShopping) {
            void getShopping(slug)
              .then((shopping) => {
                if (getCart(slug).length === 0) replaceCart(slug, shopping.cart);
                if (getWishlist(slug).length === 0) replaceWishlist(slug, shopping.wishlist);
              })
              .catch(() => {});
          }
        }
      },
      () => {
        // A failed check keeps what we knew; the next protected request decides.
        if (id === request.current)
          setState((s) => (s.status === 'loading' ? { status: 'signedOut', account: null } : s));
      },
    );
  }, [slug, syncShopping]);

  useEffect(() => {
    refresh();
    const onStorage = (event) => {
      if (event.key === accountSignalKey(slug)) refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [slug, refresh]);

  useEffect(() => {
    if (state.status !== 'signedIn' || !syncShopping) return undefined;
    const onChange = (event) => {
      if (event.detail?.store !== slug || paused.current) return;
      void replaceShopping(slug, {
        cart: getCart(slug).map((line) => ({ slug: line.slug, qty: line.qty })),
        wishlist: getWishlist(slug),
      }).catch(() => {});
    };
    window.addEventListener('nexops:shopping-change', onChange);
    return () => {
      window.removeEventListener('nexops:shopping-change', onChange);
    };
  }, [slug, state.status, syncShopping]);

  const value = useMemo(
    () => ({
      ...state,
      refresh,
      setAccount: (account) => {
        request.current += 1;
        paused.current = false;
        setState({ status: account ? 'signedIn' : 'signedOut', account: account ?? null });
      },
      stopSaving: () => {
        request.current += 1;
        paused.current = true;
      },
      signedOut: () => {
        request.current += 1;
        setState({ status: 'signedOut', account: null });
      },
    }),
    [state, refresh],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
