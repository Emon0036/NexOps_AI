import { createContext, useContext, useEffect } from 'react';

/** The published store being viewed, plus layout actions (cart drawer, announcements). */
export const StoreContext = createContext(null);

export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside StoreLayout.');
  return value;
}

function setMeta(selector, create, attr, value) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
  return el;
}

/**
 * Sets the tab title, description and canonical link while the visitor moves between store pages.
 * The first response already carries them when the API serves the app (WEB_DIST_DIR, see
 * backend/src/web/webHost.js); a static-only deployment shows the app shell's defaults to
 * crawlers that do not run JavaScript.
 */
export function useStoreMeta(title, description) {
  useEffect(() => {
    const previousTitle = document.title;
    const descEl = document.head.querySelector('meta[name="description"]');
    const previousDesc = descEl?.getAttribute('content') ?? null;
    document.title = title;
    if (description)
      setMeta(
        'meta[name="description"]',
        () => Object.assign(document.createElement('meta'), { name: 'description' }),
        'content',
        description.slice(0, 160),
      );
    const canonical = setMeta(
      'link[rel="canonical"]',
      () => Object.assign(document.createElement('link'), { rel: 'canonical' }),
      'href',
      `${window.location.origin}${window.location.pathname}`,
    );
    return () => {
      document.title = previousTitle;
      if (previousDesc !== null) descEl?.setAttribute('content', previousDesc);
      canonical.remove();
    };
  }, [title, description]);
}
