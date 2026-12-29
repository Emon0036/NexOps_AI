import { X } from 'lucide-react';
import { useFocusTrap } from '../../shared/lib/useFocusTrap.js';
import { CartContents } from './CartContents.jsx';
import { cartCount, useCart } from './cart.js';
import { useStore } from './StoreContext.js';

export function CartDrawer({ onClose }) {
  const { slug } = useStore();
  const count = cartCount(useCart(slug));
  const ref = useFocusTrap(true, onClose);
  return (
    <>
      <div className="s-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        data-side="right"
        className="s-drawer"
        tabIndex={-1}
      >
        <div className="n-drawer-head">
          <div className="n-h3 flex gap-1.5">
            <h2 id="cart-title">Your cart</h2>
            {count > 0 && <span className="s-muted">({count})</span>}
          </div>
          <button type="button" className="s-icon-btn" onClick={onClose} aria-label="Close cart">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <CartContents onNavigate={onClose} />
      </div>
    </>
  );
}
