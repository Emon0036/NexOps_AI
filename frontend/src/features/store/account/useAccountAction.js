import { useCallback } from 'react';
import { useAccount } from './AccountContext.js';
import { isSignedOut } from './accountApi.js';

/**
 * Runs an account request; when the store session has ended (signed out in another tab, expired
 * or reset), the shopper is shown as signed out and sent to sign in.
 */
export function useAccountAction() {
  const account = useAccount();
  return useCallback(
    async (run) => {
      try {
        return await run();
      } catch (error) {
        if (isSignedOut(error)) account.signedOut();
        throw error;
      }
    },
    [account],
  );
}
