import './fonts.js';
import { Suspense, useEffect } from 'react';
import { Outlet, ScrollRestoration, useLocation, useParams, useSearchParams } from 'react-router';
import { useResource } from '../../shared/lib/useResource.js';
import { AccountProvider } from './account/AccountProvider.jsx';
import { ClosedStoreOrders } from './ClosedStore.jsx';
import { rememberReferral } from './referral.js';
import { StoreFrame } from './StoreFrame.jsx';
import { StoreError, StoreNotFound } from './StoreStates.jsx';
import { getStore, isMissing } from './storeApi.js';
import { resolveLocale } from './theme.js';
import './store.css';

function LayoutSkeleton() {
  return (
    <div className="store" data-look="modern" aria-busy="true">
      <div className="s-wrap flex h-16 items-center justify-between">
        <div className="s-skel h-6 w-32" />
        <div className="s-skel h-8 w-8 rounded-full" />
      </div>
      <div className="s-wrap mt-8 grid gap-6">
        <div className="s-skel h-10 w-2/3 max-w-xl" />
        <div className="s-skel aspect-[16/7] w-full" />
      </div>
      <span className="sr-only" role="status">
        Loading store
      </span>
    </div>
  );
}

function PageFallback() {
  return (
    <div className="s-wrap grid gap-4 pt-10" aria-busy="true">
      <div className="s-skel h-10 w-1/2 max-w-md" />
      <div className="s-skel aspect-[16/7] w-full" />
    </div>
  );
}

/** Shell for /store/:slug: loads the published store once and themes every page under it. */
export function StoreLayout() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  // A visitor from a linked Page arrives with ?ref=; the same theme shows that Page's items.
  const ref = params.get('ref') ?? '';
  const { status, data, error, reload } = useResource(`store:${slug}:${ref}`, (signal) =>
    getStore(slug, signal, { ref }),
  );

  const pages = data?.store.pages;
  useEffect(() => rememberReferral(slug, ref, pages), [slug, ref, pages]);

  if (status === 'loading') return <LayoutSkeleton />;
  if (status === 'error') {
    if (!isMissing(error)) return <StoreError onRetry={reload} />;
    // A store that closed later still shows its customers their own orders.
    return /^\/store\/[^/]+\/account\/orders(\/|$)/.test(pathname) ? (
      <ClosedStoreOrders slug={slug} />
    ) : (
      <StoreNotFound />
    );
  }

  const store = data.store;
  // One account per store, whichever Page link (?ref=) the shopper arrived from.
  return (
    <AccountProvider slug={slug}>
      <StoreFrame store={store} slug={slug} locale={resolveLocale(store.theme, params.get('lang'))}>
        <Suspense fallback={<PageFallback />}>
          <Outlet />
        </Suspense>
        <ScrollRestoration />
      </StoreFrame>
    </AccountProvider>
  );
}
