import { useEffect, useRef, useState } from 'react';
import { PREVIEW_SOURCE } from '../../store/theme.js';

const DESKTOP_WIDTH = 1280;
const MOBILE_WIDTH = 390;

/**
 * The live storefront preview: an iframe of the signed-in preview page, which renders the
 * resolved draft with the public renderer. The desktop view is a 1280 px page scaled to fit;
 * the mobile view is 390 px wide at full size.
 */
export function PreviewPane({ businessId, rendered, slug, locale, viewport }) {
  const frameRef = useRef(null);
  const boxRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    function onMessage(event) {
      if (event.origin !== window.location.origin) return;
      if (event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.source === PREVIEW_SOURCE && event.data.type === 'ready') setReady(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!ready || !rendered) return;
    frameRef.current?.contentWindow?.postMessage(
      { source: PREVIEW_SOURCE, type: 'render', store: rendered, slug, locale },
      window.location.origin,
    );
  }, [ready, rendered, slug, locale]);

  useEffect(() => {
    const element = boxRef.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const mobile = viewport === 'mobile';
  const width = mobile ? MOBILE_WIDTH : DESKTOP_WIDTH;
  const scale = mobile
    ? Math.min(1, box.width / MOBILE_WIDTH || 1)
    : Math.min(1, box.width / DESKTOP_WIDTH || 1);
  const height = box.height ? box.height / scale : 800;

  return (
    <div
      ref={boxRef}
      className="relative h-full min-h-[480px] w-full overflow-hidden rounded-ui bg-surface-2"
    >
      <div
        className="absolute top-0 left-1/2 origin-top"
        style={{ width, height, transform: `translateX(-50%) scale(${scale})` }}
      >
        <iframe
          ref={frameRef}
          title="Store preview"
          src={`/store-preview/${businessId}`}
          className="h-full w-full border-0 bg-white shadow-sm"
        />
      </div>
    </div>
  );
}
