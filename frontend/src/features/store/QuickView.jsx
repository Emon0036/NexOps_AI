import { X } from 'lucide-react';
import { Link } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useFocusTrap } from '../../shared/lib/useFocusTrap.js';
import { useResource } from '../../shared/lib/useResource.js';
import { CardAction, Rating } from './ProductCard.jsx';
import { ProductImage } from './ProductImage.jsx';
import { useStore } from './StoreContext.js';
import { getProduct } from './storeApi.js';

/** A product in brief over the list, so shoppers keep their place. */
export function QuickView({ product, onClose }) {
  const { slug } = useStore();
  const ref = useFocusTrap(true, onClose);
  const full = useResource(`product:${slug}:${product.slug}`, (signal) =>
    getProduct(slug, product.slug, signal),
  );
  const description = full.data?.product.description;
  return (
    <div className="n-modal" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-title"
        className="n-modal-box"
        tabIndex={-1}
        // Adding opens the cart and links leave the page; the quick view closes either way.
        onClick={(event) => event.target.closest('a, .n-card-action') && onClose()}
      >
        <button
          type="button"
          className="n-heart"
          style={{ zIndex: 5 }}
          onClick={onClose}
          aria-label="Close quick view"
        >
          <X size={19} aria-hidden="true" />
        </button>
        <div className="n-quickview">
          <ProductImage image={product.image} alt={product.image?.alt ?? ''} eager />
          <div className="grid content-center gap-3 p-6 md:p-9">
            <p className="n-eyebrow">
              {[product.brand, product.category].filter(Boolean).join(' · ')}
            </p>
            <h2 id="quick-title" className="s-head text-[27px]">
              {product.name}
            </h2>
            <Rating rating={product.rating} />
            <p className="n-price">{formatMoney(product.price, product.currency)}</p>
            <p
              className={`text-sm font-bold ${product.inStock ? 'text-(--s-good)' : 'text-(--s-danger)'}`}
            >
              {product.inStock ? 'In stock' : 'Sold out'}
            </p>
            {full.status === 'loading' && <div className="s-skel h-16" />}
            {description && (
              <p className="s-muted line-clamp-5 whitespace-pre-line break-words">{description}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {product.inStock && !product.variant && (
                <CardAction product={product} className="n-card-action !m-0 !w-auto" />
              )}
              <Link to={`/store/${slug}/products/${product.slug}`} className="s-btn-quiet n-btn-sm">
                View full details
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
