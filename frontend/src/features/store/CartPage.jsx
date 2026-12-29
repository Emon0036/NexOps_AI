import { CartContents } from './CartContents.jsx';
import { cartCount, useCart } from './cart.js';
import { Crumbs } from './Crumbs.jsx';
import { useStore, useStoreMeta } from './StoreContext.js';

export function CartPage() {
  const { store, slug } = useStore();
  const count = cartCount(useCart(slug));
  useStoreMeta(`Cart | ${store.name}`);
  return (
    <div className="s-wrap pb-10">
      <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Cart' }]} />
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h1 className="s-head n-h1">Your cart</h1>
        {count > 0 && (
          <span className="s-head s-muted text-xl">
            ({count} {count === 1 ? 'item' : 'items'})
          </span>
        )}
      </div>
      <CartContents full />
    </div>
  );
}
