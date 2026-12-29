import './fonts.js';
import { useEffect, useState } from 'react';
import { StoreFrame } from './StoreFrame.jsx';
import { ThemedHome } from './StoreHome.jsx';
import { PREVIEW_SOURCE } from './theme.js';
import './store.css';

/**
 * Commerce 2.2 E01B: the editor's live preview, loaded in an iframe from the signed-in app.
 * The parent editor validates the draft on the server (POST .../editor/preview) and posts the
 * resolved store document here; this page only renders it with the public renderer. Messages
 * are accepted from the parent window on the same origin only. Links do not navigate.
 */
export function StorePreview() {
  const [state, setState] = useState(null);
  const embedded = window.parent !== window;

  useEffect(() => {
    if (!embedded) return undefined;
    function onMessage(event) {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data;
      if (data?.source !== PREVIEW_SOURCE || data.type !== 'render' || !data.store) return;
      setState({ store: data.store, locale: data.locale ?? 'en', slug: data.slug });
    }
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ source: PREVIEW_SOURCE, type: 'ready' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, [embedded]);

  if (!embedded) {
    return (
      <p style={{ padding: 24, fontFamily: 'system-ui' }}>
        Open Storefront → Store editor in the dashboard to preview your store.
      </p>
    );
  }
  if (!state) {
    return (
      <div className="store" aria-busy="true">
        <span className="sr-only" role="status">
          Loading preview
        </span>
      </div>
    );
  }
  return (
    <StoreFrame store={state.store} slug={state.slug} locale={state.locale} preview>
      <ThemedHome />
    </StoreFrame>
  );
}
