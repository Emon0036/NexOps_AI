import { Heart } from 'lucide-react';
import { BagIcon } from './BagIcon.jsx';
import { Link } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { ProductImage } from './ProductImage.jsx';
import { Stars } from './Reviews.jsx';
import { useStore } from './StoreContext.js';
import { useAddToCart } from './useAddToCart.js';
import { toggleWishlist, useWishlist } from './wishlist.js';

/** Average and count of published verified-buyer reviews; nothing while there are none. */
export function Rating({ rating }) {
  if (!rating) return null;
  return (
    <p className="flex items-center gap-1.5 text-[13px] font-semibold">
      <Stars rating={rating.average} size={14} />
      <span className="s-muted">({rating.count})</span>
    </p>
  );
}

/** What the shopper can do from a card: add it, choose a variant, or read more. */
export function CardAction({ product, className = '' }) {
  const { slug } = useStore();
  const add = useAddToCart();
  const to = `/store/${slug}/products/${product.slug}`;
  if (!product.inStock || product.variant) {
    const label = product.inStock ? 'View options' : 'See details';
    return (
      <Link
        to={to}
        className={`s-btn-quiet n-btn-sm ${className}`}
        aria-label={`${label}: ${product.name}`}
      >
        {label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={`s-btn n-btn-sm ${className}`}
      aria-label={`Add to cart: ${product.name}`}
      onClick={() => add(product)}
    >
      <BagIcon size={16} aria-hidden="true" />
      Add to cart
    </button>
  );
}

export function ProductCard({ product }) {
  const { slug, announce, openQuickView } = useStore();
  const saved = useWishlist(slug).includes(product.slug);
  const kind = [product.brand, product.category].filter(Boolean).join(' · ');
  return (
    <li className="min-w-0">
      {/* The title's link is stretched over the whole card, photo included. */}
      <article className="n-card">
        <div className="n-photo">
          <ProductImage image={product.image} alt={product.image?.alt ?? ''} />
          {!product.inStock && (
            <div className="n-card-tags">
              <span className="n-tag" data-tone="low">
                Sold out
              </span>
            </div>
          )}
          <button
            type="button"
            className="n-heart"
            aria-label={`${saved ? 'Remove' : 'Add'} ${product.name} ${saved ? 'from' : 'to'} wishlist`}
            aria-pressed={saved}
            onClick={() =>
              announce(
                toggleWishlist(slug, product.slug)
                  ? 'Added to wishlist.'
                  : 'Removed from wishlist.',
              )
            }
          >
            <Heart size={18} fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="n-quick"
            aria-label={`Quick view: ${product.name}`}
            onClick={() => openQuickView(product)}
          >
            Quick view
          </button>
        </div>
        <div className="n-card-body">
          {kind && <p className="n-eyebrow s-clamp-2">{kind}</p>}
          <h3 className="s-clamp-2">
            <Link to={`/store/${slug}/products/${product.slug}`}>{product.name}</Link>
          </h3>
          <Rating rating={product.rating} />
          <p className="n-price">{formatMoney(product.price, product.currency)}</p>
          <CardAction product={product} className="n-card-action" />
        </div>
      </article>
    </li>
  );
}

export function ProductGrid({ products, label, view = 'grid' }) {
  return (
    <ul className="n-grid" data-view={view} aria-label={label}>
      {products.map((product) => (
        <ProductCard key={product.slug} product={product} />
      ))}
    </ul>
  );
}

export function ProductGridSkeleton({ count = 8 }) {
  return (
    <div className="n-grid" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="n-card">
          <div className="s-skel aspect-[4/3.3]" />
          <div className="n-card-body">
            <div className="s-skel h-4 w-1/2" />
            <div className="s-skel h-5 w-4/5" />
            <div className="s-skel h-7 w-1/3" />
            <div className="s-skel mt-2 h-11 w-full" />
          </div>
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading products
      </span>
    </div>
  );
}
