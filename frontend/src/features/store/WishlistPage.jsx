import { Heart } from 'lucide-react';
import { Link } from 'react-router';
import { useResource } from '../../shared/lib/useResource.js';
import { Crumbs } from './Crumbs.jsx';
import { ProductGrid, ProductGridSkeleton } from './ProductCard.jsx';
import { useStore, useStoreMeta } from './StoreContext.js';
import { lookupProducts } from './storeApi.js';
import { useWishlist } from './wishlist.js';

export function WishlistPage() {
  const { store, slug } = useStore();
  const slugs = useWishlist(slug);
  useStoreMeta(`Wishlist | ${store.name}`, `Saved products at ${store.name}.`);
  const lookup = useResource(
    slugs.length ? `wishlist:${slug}:${[...slugs].sort().join(',')}` : null,
    (signal) => lookupProducts(slug, slugs, signal),
  );
  const crumbs = (
    <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Wishlist' }]} />
  );

  if (!slugs.length) {
    return (
      <div className="s-wrap pb-10">
        {crumbs}
        <div className="n-empty mt-6">
          <span className="n-round">
            <Heart size={30} aria-hidden="true" />
          </span>
          <h1 className="s-head n-h1-page">Your wishlist is empty</h1>
          <p className="s-muted mt-2">Save products you want to come back to.</p>
          <Link to={`/store/${slug}/products`} className="s-btn mt-6">
            Browse products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="s-wrap pb-10">
      {crumbs}
      <h1 className="s-head n-h1-page mt-2">Wishlist</h1>
      <p className="s-muted mt-1">
        {slugs.length} saved {slugs.length === 1 ? 'item' : 'items'}
      </p>
      <div className="mt-7">
        {lookup.status === 'loading' && <ProductGridSkeleton count={slugs.length} />}
        {lookup.status === 'error' && (
          <p className="s-muted">
            Saved products didn&apos;t load.{' '}
            <button type="button" className="s-link" onClick={lookup.reload}>
              Try again
            </button>
          </p>
        )}
        {lookup.status === 'ready' &&
          (lookup.data.items.length ? (
            <ProductGrid products={lookup.data.items} label="Wishlist" />
          ) : (
            <p className="s-muted n-empty">Your saved products are no longer available.</p>
          ))}
      </div>
    </div>
  );
}
