import { Check } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { useResource } from '../../shared/lib/useResource.js';
import { useAccount } from './account/AccountContext.js';
import { Crumbs } from './Crumbs.jsx';
import { CourierNote, OrderProgress, Receipt } from './OrderParts.jsx';
import { longDate } from './orderText.js';
import { OrderReviews } from './OrderReviews.jsx';
import { savedOrders, trackingPath } from './savedOrders.js';
import { useStore, useStoreMeta } from './StoreContext.js';
import { isMissing, trackOrder } from './storeApi.js';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const OrderLine = ({ order }) => (
  <p className="mt-3 text-[15px]">
    Order <span className="font-bold">{order.orderNumber}</span>, placed {longDate(order.placedAt)}
  </p>
);

function OrderView({ order, placed, link, token }) {
  const { slug } = useStore();
  const { account } = useAccount();
  const [copied, setCopied] = useState(false);
  const pickup = order.delivery?.kind === 'pickup';
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="s-wrap pb-16">
      {!placed && (
        <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Your order' }]} />
      )}
      {placed ? (
        <div className="mx-auto max-w-[640px] py-10 text-center">
          <span className="n-done-mark" aria-hidden="true">
            <Check size={42} />
          </span>
          <p className="font-bold text-(--s-good)">Order placed</p>
          <h1 className="s-head n-h1-page mt-1 [overflow-wrap:anywhere]">
            Thank you, {order.shipTo.name}
          </h1>
          <p className="s-muted mt-3">
            Pay {formatMoney(order.total, order.currency)} in cash{' '}
            {pickup ? 'when you collect your order' : 'when your order arrives'}. The store will
            call {order.shipTo.phone} to confirm.
          </p>
          <OrderLine order={order} />
        </div>
      ) : (
        <>
          <h1 className="s-head n-h1-page mt-2">Your order</h1>
          <OrderLine order={order} />
        </>
      )}
      <div className="n-two max-[900px]:!grid-cols-1">
        <div className="grid min-w-0 gap-6">
          <section className="n-panel" aria-labelledby="progress-heading">
            <h2 id="progress-heading" className="s-head n-h3">
              Progress
            </h2>
            <OrderProgress order={order} />
            <CourierNote delivery={order.delivery} />
          </section>
          {order.status === 'delivered' && <OrderReviews token={token} />}
        </div>
        <div className="grid min-w-0 gap-6">
          <div className="n-panel">
            <Receipt order={order} />
          </div>
          <section aria-labelledby="ship-heading" className="n-panel text-[15px]">
            <h2 id="ship-heading" className="s-head n-h3 mb-2">
              {pickup ? 'Collected by' : 'Delivering to'}
            </h2>
            <p className="[overflow-wrap:anywhere]">{order.shipTo.name}</p>
            <p className="s-muted">
              {[order.shipTo.area, order.shipTo.city].filter(Boolean).join(', ')}
            </p>
          </section>
          <section className="n-info text-sm">
            <p className="font-bold">Keep this link to check your order</p>
            <p className="mt-1">
              It is saved on this device. Anyone with the link can see this order&apos;s status, so
              share it only with people you trust.
            </p>
            <button type="button" className="s-btn-quiet n-btn-sm mt-3" onClick={copy}>
              {copied ? 'Link copied' : 'Copy tracking link'}
            </button>
          </section>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link to={`/store/${slug}/products`} className="s-btn">
          Continue shopping
        </Link>
        {account && (
          <Link to={`/store/${slug}/account/orders`} className="s-btn-quiet">
            View my orders
          </Link>
        )}
      </div>
    </div>
  );
}

/** Tracking for one order, by the opaque token in the URL fragment (never sent to the server's logs). */
export function OrderTrackingPage() {
  const { store, slug } = useStore();
  useStoreMeta(`Your order | ${store.name}`);
  const { hash, state } = useLocation();
  const token = hash.slice(1);
  const valid = TOKEN.test(token);
  const tracked = useResource(valid ? `track:${slug}:${token}` : null, (signal) =>
    trackOrder(slug, token, signal),
  );

  if (valid && tracked.status === 'loading')
    return (
      <div className="s-wrap grid max-w-3xl gap-4 pt-12" aria-busy="true">
        <div className="s-skel h-10 w-2/3" />
        <div className="s-skel h-4 w-1/3" />
        <div className="s-skel mt-6 h-2 w-full" />
        <span className="sr-only" role="status">
          Loading your order
        </span>
      </div>
    );
  if (valid && tracked.status === 'ready')
    return (
      <OrderView
        order={tracked.data.order}
        placed={Boolean(state?.placed)}
        link={`${window.location.origin}${trackingPath(slug, token)}`}
        token={token}
      />
    );

  const saved = savedOrders(slug);
  return (
    <div className="s-wrap !max-w-[860px] pb-10">
      <Crumbs items={[{ label: 'Home', to: `/store/${slug}` }, { label: 'Track an order' }]} />
      <h1 className="s-head n-h1-page">Track an order</h1>
      {valid && tracked.status === 'error' && (
        <p role="alert" className="mt-4 text-(--s-danger)">
          {isMissing(tracked.error)
            ? "We couldn't find an order for this link. It may have expired."
            : "Your order didn't load. Check your connection and try again."}
        </p>
      )}
      {!valid && hash && (
        <p role="alert" className="mt-4 text-(--s-danger)">
          This tracking link is incomplete. Copy the whole link from your confirmation.
        </p>
      )}
      {saved.length > 0 ? (
        <>
          <p className="s-muted mt-4">Orders placed on this device:</p>
          <ul className="n-panel mt-4 !py-2 divide-y divide-(--s-line)">
            {saved.map((o) => (
              <li key={o.orderNumber}>
                <Link
                  to={trackingPath(slug, o.token)}
                  className="flex items-center justify-between gap-4 py-4 hover:underline"
                >
                  <span className="font-bold">{o.orderNumber}</span>
                  <span className="s-muted text-sm tabular-nums">
                    {formatMoney(o.total, o.currency)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="s-muted mt-4 max-w-[56ch]">
          Open the tracking link from your order confirmation to see its status. Orders you place on
          this device also appear here.
        </p>
      )}
    </div>
  );
}
