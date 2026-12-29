import { Package } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatMoney } from '../../../shared/lib/money.js';
import { useResource } from '../../../shared/lib/useResource.js';
import { CourierNote, OrderProgress, Receipt } from '../OrderParts.jsx';
import { longDate, statusLabel } from '../orderText.js';
import { useStore } from '../StoreContext.js';
import { useAccount } from './AccountContext.js';
import { getAccountOrder, listAccountOrders } from './accountApi.js';
import { OrderActions, OrderRequests } from './OrderRequests.jsx';
import { useAccountAction } from './useAccountAction.js';

const PAGE_SIZE = 10;
const TONE = { delivered: 'good', cancelled: 'low', returned: 'low' };

function LoadFailed({ what, onRetry }) {
  return (
    <p className="s-muted text-sm">
      {what} didn&apos;t load.{' '}
      <button type="button" className="s-link" onClick={onRetry}>
        Try again
      </button>
    </p>
  );
}

/** One order in a list: number, date and size, status and total. */
export function OrderRow({ order }) {
  const { slug } = useStore();
  return (
    <li className="border-b s-rule last:border-0">
      <Link
        to={`/store/${slug}/account/orders/${order.orderNumber}`}
        className="flex items-center gap-4 py-4 hover:underline"
      >
        <span className="n-track-dot !size-11" aria-hidden="true">
          <Package size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-all font-bold">{order.orderNumber}</span>
          <span className="s-muted block text-sm">
            {longDate(order.placedAt)}, {order.units} {order.units === 1 ? 'item' : 'items'}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <span className="n-tag" data-tone={TONE[order.status]}>
            {statusLabel(order.status)}
          </span>
          <span className="font-extrabold tabular-nums">
            {formatMoney(order.total, order.currency)}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Every order placed while signed in to this account, newest first. */
export function AccountOrders() {
  const { slug } = useStore();
  const { account } = useAccount();
  const run = useAccountAction();
  const [page, setPage] = useState(1);
  const list = useResource(`account-orders:${slug}:${account.id}:${page}`, (signal) =>
    run(() => listAccountOrders(slug, { page, pageSize: PAGE_SIZE }, signal)),
  );
  const items = list.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));
  return (
    <section aria-labelledby="orders-heading" className="n-panel">
      <h2 id="orders-heading" className="s-head n-h3">
        Orders
      </h2>
      <p className="s-muted mt-1 text-sm">
        Orders you placed while signed in. Orders placed as a guest stay on their tracking links.
      </p>
      <div className="mt-5">
        {list.status === 'loading' && (
          <div className="grid gap-3" aria-busy="true">
            <div className="s-skel h-16" />
            <div className="s-skel h-16" />
            <span className="sr-only" role="status">
              Loading your orders
            </span>
          </div>
        )}
        {list.status === 'error' && <LoadFailed what="Your orders" onRetry={list.reload} />}
        {list.status === 'ready' && items.length === 0 && (
          <p className="s-muted text-sm">
            No orders yet. When you place one while signed in, it appears here.
          </p>
        )}
        {items.length > 0 && (
          <ul aria-label="Your orders">
            {items.map((order) => (
              <OrderRow key={order.orderNumber} order={order} />
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav
            aria-label="Order pages"
            className="mt-4 flex items-center justify-between gap-3 text-sm"
          >
            <button
              type="button"
              className="s-btn-quiet"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Newer
            </button>
            <span className="s-muted">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              className="s-btn-quiet"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Older
            </button>
          </nav>
        )}
      </div>
    </section>
  );
}

export function AccountOrderView({ orderNumber }) {
  const { slug } = useStore();
  const { account } = useAccount();
  const run = useAccountAction();
  const loaded = useResource(`account-order:${slug}:${account.id}:${orderNumber}`, (signal) =>
    run(() => getAccountOrder(slug, orderNumber, signal)),
  );
  const order = loaded.data?.order;
  const back = (
    <Link to={`/store/${slug}/account/orders`} className="s-link text-sm">
      Back to orders
    </Link>
  );
  if (loaded.status === 'loading')
    return (
      <div className="grid gap-4" aria-busy="true">
        <div className="s-skel h-8 w-1/2" />
        <div className="s-skel h-40" />
        <span className="sr-only" role="status">
          Loading your order
        </span>
      </div>
    );
  if (loaded.status === 'error')
    return (
      <div className="grid gap-4">
        {back}
        {loaded.error?.status === 404 || loaded.error?.status === 400 ? (
          <p role="alert">There is no order with this number in your account.</p>
        ) : (
          <LoadFailed what="Your order" onRetry={loaded.reload} />
        )}
      </div>
    );
  return (
    <article data-receipt className="n-panel">
      <div className="print:hidden">{back}</div>
      <p className="hidden text-lg font-semibold print:block">{loaded.data.store.name}</p>
      <h2 className="s-head mt-3 text-xl break-all">Order {order.orderNumber}</h2>
      <p className="s-muted mt-1 text-sm">
        Placed {longDate(order.placedAt)}
        {order.paidAt && `. Paid ${longDate(order.paidAt)}`}
      </p>
      <OrderActions order={order} />
      <OrderProgress order={order} />
      <CourierNote delivery={order.delivery} />
      <Receipt order={order} />
      <OrderRequests
        order={order}
        onOrder={(next) => loaded.setData({ ...loaded.data, order: next })}
      />
      <section aria-labelledby="ship-heading" className="mt-8 border-t s-rule pt-6 text-sm">
        <h3 id="ship-heading" className="s-head n-h3 mb-2">
          {order.delivery?.kind === 'pickup' ? 'Collected by' : 'Delivery address'}
        </h3>
        <address className="not-italic leading-relaxed [overflow-wrap:anywhere]">
          {order.shipTo.name}
          <br />
          {order.shipTo.address}
          <br />
          {[order.shipTo.area, order.shipTo.city].filter(Boolean).join(', ')}
          <br />
          <span className="s-muted">{order.shipTo.phone}</span>
        </address>
        {order.note && (
          <p className="s-muted mt-3 [overflow-wrap:anywhere]">Your note: {order.note}</p>
        )}
      </section>
    </article>
  );
}

export function AccountOrderPage() {
  const { orderNumber } = useParams();
  return <AccountOrderView key={orderNumber} orderNumber={orderNumber} />;
}
