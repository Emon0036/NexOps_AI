import { addToCart } from './cart.js';
import { useStore } from './StoreContext.js';

const REFUSED = {
  full: 'Your cart is full. Remove an item to add this one.',
  max: 'You already have the most of this item a cart can hold.',
};

/** Adds a product, says so, and opens the cart. Returns the reason when it could not be added. */
export function useAddToCart() {
  const { slug, announce, openCart, preview } = useStore();
  return (product, qty = 1) => {
    if (preview) return '';
    const refused = REFUSED[addToCart(slug, product.slug, qty)] ?? '';
    announce(refused || `${product.name} added to cart.`);
    // A full cart opens too: that is where an item can be removed.
    openCart();
    return refused;
  };
}
