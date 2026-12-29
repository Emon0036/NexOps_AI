import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

// Position of the product pane per history entry; the router only remembers the window's.
const positions = new Map();

/**
 * Scroll memory for a list that scrolls inside its own pane: a new page, filter or sort starts at
 * the top, and Back returns to where the shopper was once the products are there again.
 */
export function usePaneScroll(ready) {
  const ref = useRef(null);
  const { key } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!ready || !pane) return undefined;
    pane.scrollTop = type === 'POP' ? (positions.get(key) ?? 0) : 0;
    const save = () => positions.set(key, pane.scrollTop);
    pane.addEventListener('scroll', save, { passive: true });
    return () => pane.removeEventListener('scroll', save);
  }, [key, type, ready]);
  return ref;
}
