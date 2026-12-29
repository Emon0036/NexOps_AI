import { Link, useParams } from 'react-router';
import './store.css';

function Plain({ title, children }) {
  return (
    <div className="store" data-look="modern">
      <main className="s-wrap grid flex-1 place-content-center py-24 text-center">
        <h1 className="s-head n-h1-page">{title}</h1>
        <div className="s-muted mx-auto mt-3 max-w-md">{children}</div>
      </main>
    </div>
  );
}

export function StoreNotFound() {
  return (
    <Plain title="This store isn't available">
      <p>
        The link may be mistyped, or the store may not be open yet. Check the address and try again.
      </p>
    </Plain>
  );
}

export function StoreError({ onRetry }) {
  return (
    <Plain title="The store didn't load">
      <p>Check your connection, then try again.</p>
      <button type="button" className="s-btn-quiet mt-6" onClick={onRetry}>
        Try again
      </button>
    </Plain>
  );
}

/** In-store message (inside the store layout, so it keeps the store's header and look). */
export function StoreMessage({ title, children, action }) {
  return (
    <div className="s-wrap py-12">
      <div className="n-empty">
        <h1 className="s-head n-h1-page">{title}</h1>
        {children && <div className="s-muted mx-auto mt-3 max-w-md">{children}</div>}
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}

export function BackToShop({ slug }) {
  return (
    <Link to={`/store/${slug}/products`} className="s-btn-quiet">
      Browse all products
    </Link>
  );
}

/** Unknown path inside a store. */
export function StorePageMissing() {
  const { slug } = useParams();
  return (
    <StoreMessage title="Page not found" action={<BackToShop slug={slug} />}>
      <p>This page doesn&apos;t exist in this store.</p>
    </StoreMessage>
  );
}
