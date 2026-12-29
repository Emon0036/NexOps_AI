import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { CartDrawer } from './CartDrawer.jsx';
import { useColorMode } from './colorMode.js';
import { QuickView } from './QuickView.jsx';
import { StoreContext } from './StoreContext.js';
import { StoreFooter } from './StoreFooter.jsx';
import { BottomNav, StoreHeader } from './StoreHeader.jsx';
import { pickText, themeAttributes } from './theme.js';

// The chat loads only for stores that turned it on, after the page itself.
const ChatWidget = lazy(() => import('./ChatWidget.jsx').then((m) => ({ default: m.ChatWidget })));

/** Points the tab icon at the theme's favicon while the store is open. */
function useFavicon(favicon) {
  useEffect(() => {
    if (!favicon) return undefined;
    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = favicon.url;
    link.dataset.store = 'true';
    document.head.appendChild(link);
    return () => link.remove();
  }, [favicon]);
}

/** Appears after a screen or so of scrolling. */
function BackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > 900);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  if (!shown) return null;
  return (
    <button
      type="button"
      className="n-top"
      aria-label="Back to top"
      onClick={() => {
        const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
        document.getElementById('store-main')?.focus({ preventScroll: true });
      }}
    >
      <ArrowUp size={20} aria-hidden="true" />
    </button>
  );
}

/**
 * The themed store shell (header, footer, cart drawer, chat) around a page. Used by the public
 * layout and, with `preview`, by the editor's authenticated preview, so both render alike.
 * In preview, links do not navigate and the chat stays off.
 */
export function StoreFrame({ store, slug, locale = 'en', preview = false, children }) {
  const [cartOpen, setCartOpen] = useState(false);
  const [quickView, setQuickView] = useState(null);
  const [message, setMessage] = useState('');
  const { style, ...attributes } = themeAttributes(store);
  const mode = useColorMode(slug, attributes['data-mode'], preview);
  useFavicon(preview ? null : (store.theme?.brand.favicon ?? null));

  const announceTimer = useRef(null);
  useEffect(() => () => window.clearTimeout(announceTimer.current), []);
  const announce = useCallback((text) => {
    // Clear first so the same message is announced again. The timer is cleared on unmount
    // so it can never set state on a torn-down tree.
    setMessage('');
    window.clearTimeout(announceTimer.current);
    announceTimer.current = window.setTimeout(() => setMessage(text), 30);
  }, []);
  const context = useMemo(
    () => ({
      store,
      slug,
      locale,
      preview,
      t: (copy) => pickText(copy, locale),
      announce,
      mode,
      openQuickView: setQuickView,
      openCart: () => setCartOpen(true),
      closeCart: () => setCartOpen(false),
    }),
    [store, slug, locale, preview, announce, mode],
  );

  return (
    <StoreContext.Provider value={context}>
      <div
        className="store"
        {...attributes}
        data-mode={mode.mode}
        style={style}
        lang={locale}
        data-preview={preview || undefined}
        onClickCapture={
          preview
            ? (event) => {
                if (event.target.closest?.('a[href]')) event.preventDefault();
              }
            : undefined
        }
      >
        <a
          href="#store-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:bg-(--s-surface) focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <StoreHeader />
        {/* At least one screen tall, so the footer starts below the fold and does not jump while
            the page loads (measured CLS 0.53 before, Commerce E08). */}
        <main id="store-main" tabIndex={-1} className="min-h-dvh flex-1 outline-none">
          {children}
        </main>
        <StoreFooter />
        <BackToTop />
        <BottomNav />
        {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} />}
        {quickView && (
          <QuickView key={quickView.slug} product={quickView} onClose={() => setQuickView(null)} />
        )}
        {store.aiChatEnabled && !preview && (
          <Suspense fallback={null}>
            <ChatWidget />
          </Suspense>
        )}
        <div className="sr-only" role="status" aria-live="polite">
          {message}
        </div>
      </div>
    </StoreContext.Provider>
  );
}
