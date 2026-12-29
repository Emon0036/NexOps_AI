import { createContext, useContext } from 'react';

/**
 * The shopper's account in the current store. `status` is 'loading', 'signedIn', 'signedOut',
 * or 'off' outside the public store (the editor preview), where accounts do not exist.
 */
export const AccountContext = createContext(null);

const OFF = Object.freeze({
  status: 'off',
  account: null,
  refresh: () => {},
  setAccount: () => {},
  signedOut: () => {},
});

export function useAccount() {
  return useContext(AccountContext) ?? OFF;
}

/** localStorage key whose changes tell other tabs to re-check the store session. */
export const accountSignalKey = (slug) => `nexops:account:v1:${slug}`;

/** Tells other tabs of this store that the shopper signed in or out. */
export function signalAccountChange(slug) {
  try {
    window.localStorage.setItem(accountSignalKey(slug), String(Date.now()));
  } catch {
    // Private mode or storage disabled: other tabs notice on their next request instead.
  }
}
