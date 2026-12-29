import { Lock, PackageX, Trash2 } from 'lucide-react';
import { BagIcon } from './BagIcon.jsx';
import { Link } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { removeFromCart, setQuantity, useCart } from './cart.js';
import { FreeDeliveryProgress } from './CheckoutSummary.jsx';
import { ProductImage } from './ProductImage.jsx';
import { QuantityStepper } from './QuantityStepper.jsx';
import { useStore } from './StoreContext.js';
import { lookupProducts } from './storeApi.js';
import { takesCash } from './storeFacts.js';
import { getWishlist, toggleWishlist } from './wishlist.js';

const toCents = (amount) => Math.round(Number(amount) * 100);

function Remove({ onClick, label }) {
  return (
    <button type="button" className="n-remove" onClick={onClick} aria-label={label}>
      <Trash2 size={16} aria-hidden="true" />
      Remove
    </button>
  );
}

function CartLine({ line, item, onNavigate, onRemove, full }) {
  const { slug, announce } = useStore();
  if (!item)
    return (
      <li className="n-line">
        <span className="n-thumb s-frame s-muted grid place-items-center" aria-hidden="true">
          <PackageX size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-bold">Item no longer available</p>
          <p className="s-muted mb-2 text-sm">This product was taken down by the store.</p>
          <Remove onClick={() => onRemove('Unavailable item')} />
        </div>
      </li>
    );
  const to = `/store/${slug}/products/${item.slug}`;
  return (
    <li className="n-line">
      <Link to={to} onClick={onNavigate} tabIndex={-1} aria-hidden="true">
        <ProductImage image={item.image} className="n-thumb" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={to} onClick={onNavigate} className="s-clamp-2 font-bold leading-snug">
          {item.name}
        </Link>
        <p className="s-muted mt-1 text-sm font-semibold tabular-nums">
          {item.brand && `${item.brand} · `}
          {formatMoney(item.price, item.currency)}
          {line.qty > 1 && ' each'}
          {!item.inStock && <span className="ml-2 text-(--s-danger)">Sold out</span>}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          {item.inStock && (
            <QuantityStepper
              value={line.qty}
              label={`Quantity of ${item.name}`}
              onChange={(qty) => setQuantity(slug, line.slug, qty)}
            />
          )}
          <Remove onClick={() => onRemove(item.name)} label={`Remove ${item.name}`} />
          {full && (
            <button
              type="button"
              className="s-link min-h-11 font-bold text-(--n-accent-ink)"
              aria-label={`Move to wishlist: ${item.name}`}
              onClick={() => {
                if (!getWishlist(slug).includes(item.slug)) toggleWishlist(slug, item.slug);
                removeFromCart(slug, item.slug);
                announce(`${item.name} moved to your wishlist.`);
              }}
            >
              Move to wishlist
            </button>
          )}
        </div>
      </div>
      {item.inStock && (
        <span className="self-start font-bold tabular-nums">
          {formatMoney(((toCents(item.price) * line.qty) / 100).toFixed(2), item.currency)}
        </span>
      )}
    </li>
  );
}

/**
 * Cart lines with fresh prices. A product that was unpublished or deleted shows as unavailable
 * with a remove action; sold-out products stay listed but are left out of the estimate.
 * `full` is the cart page (lines beside a summary); the drawer keeps its summary at the bottom.
 */
export function CartContents({ onNavigate, full = false }) {
  const { store, slug, announce } = useStore();
  const lines = useCart(slug);
  const slugs = lines.map((line) => line.slug).sort();
  const lookup = useResource(slugs.length ? `cart:${slug}:${slugs.join(',')}` : null, (signal) =>
    lookupProducts(slug, slugs, signal),
  );

  // The drawer scrolls its content; the page lets it flow.
  const body = (node) => (full ? node : <div className="n-drawer-body">{node}</div>);

  if (!lines.length)
    return body(
      <div className="n-empty my-6">
        <span className="n-round">
          <BagIcon size={30} aria-hidden="true" />
        </span>
        <p className="s-head text-2xl">Your cart is empty</p>
        <p className="s-muted mt-2">Add something you like and it will wait here.</p>
        <Link to={`/store/${slug}/products`} className="s-btn mt-6" onClick={onNavigate}>
          Browse products
        </Link>
      </div>,
    );

  if (lookup.status === 'loading')
    return body(
      <div className="grid gap-4 py-5" aria-busy="true">
        {lines.map((line) => (
          <div key={line.slug} className="flex gap-4">
            <div className="s-skel h-[88px] w-24 shrink-0" />
            <div className="grid flex-1 content-start gap-2">
              <div className="s-skel h-4 w-3/4" />
              <div className="s-skel h-4 w-1/3" />
            </div>
          </div>
        ))}
        <span className="sr-only" role="status">
          Loading cart
        </span>
      </div>,
    );

  if (lookup.status === 'error')
    return body(
      <p className="s-muted py-8">
        Current prices didn&apos;t load.{' '}
        <button type="button" className="s-link" onClick={lookup.reload}>
          Try again
        </button>
      </p>,
    );

  const bySlug = new Map(lookup.data.items.map((item) => [item.slug, item]));
  let subtotal = 0;
  let soldOut = 0;
  for (const line of lines) {
    const item = bySlug.get(line.slug);
    if (item?.inStock) subtotal += toCents(item.price) * line.qty;
    else soldOut += 1;
  }
  const goal = Number(store.delivery.freeDeliveryMin ?? 0);

  const list = (
    <ul aria-label="Cart items">
      {lines.map((line) => (
        <CartLine
          key={line.slug}
          line={line}
          item={bySlug.get(line.slug)}
          full={full}
          onNavigate={onNavigate}
          onRemove={(name) => {
            removeFromCart(slug, line.slug);
            announce(`${name} removed from cart.`);
          }}
        />
      ))}
    </ul>
  );
  const summary = (
    <>
      {goal > 0 && <FreeDeliveryProgress goal={goal} subtotal={subtotal / 100} />}
      <div className="n-sum text-lg !font-extrabold">
        <span>Estimated subtotal</span>
        <span className="tabular-nums">
          {formatMoney((subtotal / 100).toFixed(2), store.currency)}
        </span>
      </div>
      <p className="s-muted text-sm">
        Delivery is added at checkout.
        {soldOut > 0 && ' Sold-out and unavailable items are not included.'}
      </p>
      {soldOut > 0 ? (
        <p className="mt-4 text-sm font-semibold text-(--s-danger)">
          Remove sold-out and unavailable items to check out.
        </p>
      ) : (
        <Link
          to={`/store/${slug}/checkout`}
          className="s-btn mt-4 min-h-12 w-full"
          onClick={onNavigate}
        >
          <Lock size={17} aria-hidden="true" />
          Check out
        </Link>
      )}
      {takesCash(store) && (
        <p className="s-muted mt-3 text-center text-[13px] font-semibold">Cash on delivery</p>
      )}
    </>
  );

  if (full)
    return (
      <div className="n-two max-[900px]:!grid-cols-1">
        <div className="n-panel !py-2">{list}</div>
        <aside className="n-panel n-summary" aria-labelledby="cart-summary">
          <h2 id="cart-summary" className="s-head n-h3">
            Order summary
          </h2>
          {summary}
          <Link to={`/store/${slug}/products`} className="s-btn-quiet mt-3 w-full">
            Continue shopping
          </Link>
        </aside>
      </div>
    );
  return (
    <>
      {body(list)}
      <div className="n-drawer-foot">
        {summary}
        <Link to={`/store/${slug}/cart`} className="s-btn-quiet mt-3 w-full" onClick={onNavigate}>
          View full cart
        </Link>
      </div>
    </>
  );
}
