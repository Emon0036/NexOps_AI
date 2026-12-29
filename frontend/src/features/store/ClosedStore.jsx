import { useMemo } from 'react';
import { useMatch } from 'react-router';
import { useResource } from '../../shared/lib/useResource.js';
import { useAccount, signalAccountChange } from './account/AccountContext.js';
import { SignInForm } from './account/AccountAuthPages.jsx';
import { AccountOrders, AccountOrderView } from './account/AccountOrders.jsx';
import { getSession, logout } from './account/accountApi.js';
import { DeleteAccount } from './account/DeleteAccount.jsx';
import { AccountProvider } from './account/AccountProvider.jsx';
import { StoreContext } from './StoreContext.js';
import { StoreError, StoreNotFound } from './StoreStates.jsx';
import { isMissing } from './storeApi.js';

function Orders({ slug }) {
  const session = useAccount();
  const detail = useMatch('/store/:slug/account/orders/:orderNumber');

  async function signOut() {
    await logout(slug).catch(() => {});
    session.signedOut();
    signalAccountChange(slug);
  }

  if (session.status === 'loading')
    return <div className="s-skel mt-8 h-40" role="status" aria-label="Loading your account" />;
  if (session.status !== 'signedIn')
    return (
      <div className="n-panel mt-8 max-w-[520px]">
        <SignInForm onSignedIn={() => {}} mergeCart={false} />
      </div>
    );
  return (
    <div className="mt-8 grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="[overflow-wrap:anywhere]">Signed in as {session.account.email}</p>
        <button type="button" className="s-btn-quiet" onClick={signOut}>
          Sign out
        </button>
      </div>
      {detail ? (
        <AccountOrderView key={detail.params.orderNumber} orderNumber={detail.params.orderNumber} />
      ) : (
        <>
          <AccountOrders />
          <DeleteAccount />
        </>
      )}
    </div>
  );
}

/**
 * Order history of a store that is no longer open. Customers keep their receipts; everything
 * else about the store stays closed, and a store that never opened looks unknown.
 */
export function ClosedStoreOrders({ slug }) {
  const probe = useResource(`closed-store:${slug}`, (signal) => getSession(slug, signal));
  const value = useMemo(
    () => ({
      store: { slug, name: 'Closed store', closed: true },
      slug,
      announce: () => {},
      t: () => '',
    }),
    [slug],
  );
  if (probe.status === 'loading')
    return (
      <div className="store" data-look="modern" aria-busy="true">
        <div className="s-wrap py-16">
          <div className="s-skel h-40" />
        </div>
      </div>
    );
  if (probe.status === 'error')
    return isMissing(probe.error) ? <StoreNotFound /> : <StoreError onRetry={probe.reload} />;
  return (
    <AccountProvider slug={slug} shopping={false}>
      <StoreContext.Provider value={value}>
        <div className="store" data-look="modern">
          <main className="s-wrap w-full !max-w-3xl flex-1 py-12">
            <h1 className="s-head n-h1-page">Your orders</h1>
            <p className="s-muted mt-2 max-w-[56ch]">
              This store is closed at the moment, so you can&apos;t order from it. The orders you
              placed while signed in stay here.
            </p>
            <Orders slug={slug} />
          </main>
        </div>
      </StoreContext.Provider>
    </AccountProvider>
  );
}
