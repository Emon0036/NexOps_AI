import { Check, ClipboardList, House, PackageCheck, PackageOpen, Truck } from 'lucide-react';
import { formatMoney } from '../../shared/lib/money.js';
import { optionText } from './checkoutModel.js';
import { Totals } from './CheckoutSummary.jsx';
import { PROGRESS, shortDate } from './orderText.js';

const ICONS = {
  pending: ClipboardList,
  confirmed: PackageCheck,
  processing: PackageOpen,
  shipped: Truck,
  delivered: House,
};

const ENDED = {
  cancelled: 'This order was cancelled. Nothing is due.',
  returned: 'This order was returned to the store.',
};

export function OrderProgress({ order }) {
  const { status, placedAt, timeline = [] } = order;
  // When each step was reached; orders from before E07 have no recorded dates.
  const reached = { pending: placedAt };
  for (const event of timeline) reached[event.status] = event.at;
  if (ENDED[status]) return <p className="mt-6 n-info">{ENDED[status]}</p>;
  const pickup = order.delivery?.kind === 'pickup';
  const current = PROGRESS.findIndex((s) => s.status === status);
  return (
    <ol className="n-track mt-7" aria-label="Order progress">
      {PROGRESS.map((step, i) => {
        const done = i <= current;
        const Icon = ICONS[step.status];
        return (
          <li
            key={step.status}
            data-done={done ? '' : undefined}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className="n-track-dot" aria-hidden="true">
              {done && i < current ? <Check size={17} /> : <Icon size={17} />}
            </span>
            <div className="min-w-0 pt-1">
              <p className={done ? 'font-bold' : 's-muted font-semibold'}>
                {(pickup && step.pickup) || step.label}
              </p>
              {done && reached[step.status] && (
                <p className="s-muted text-sm">{shortDate(reached[step.status])}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Courier details typed by the store's staff, when there are any. */
export function CourierNote({ delivery }) {
  if (!delivery?.courier && !delivery?.trackingCode) return null;
  return (
    <p className="mt-6 n-info text-sm [overflow-wrap:anywhere]">
      {delivery.courier && (
        <>
          Delivered by <span className="font-bold">{delivery.courier}</span>
        </>
      )}
      {delivery.courier && delivery.trackingCode && ' · '}
      {delivery.trackingCode && (
        <>
          Tracking code <span className="font-bold">{delivery.trackingCode}</span>
        </>
      )}
    </p>
  );
}

const TOTAL_LABEL = { paid: 'Total, paid', refunded: 'Total, refunded' };

/** The receipt: what was bought at the prices of that day, offers, delivery and total. */
export function Receipt({ order }) {
  return (
    <section aria-labelledby="items-heading" className="n-receipt">
      <h2 id="items-heading" className="s-head n-h3 mb-2">
        Items
      </h2>
      <ul className="n-dashed">
        {order.items.map((item, i) => (
          <li key={i} className="flex justify-between gap-4 !py-3 text-[15px]">
            <span className="min-w-0 break-words">
              {item.name} <span className="s-muted">× {item.quantity}</span>
              {optionText(item.options) && (
                <span className="s-muted block">{optionText(item.options)}</span>
              )}
              {item.returnedQuantity > 0 && (
                <span className="s-muted block">{item.returnedQuantity} returned</span>
              )}
            </span>
            <span className="tabular-nums">{formatMoney(item.lineTotal, order.currency)}</span>
          </li>
        ))}
      </ul>
      <Totals
        amounts={order}
        currency={order.currency}
        deliveryLabel={`Delivery${order.deliveryLabel ? `, ${order.deliveryLabel}` : ''}`}
        totalLabel={TOTAL_LABEL[order.paymentStatus] ?? 'Total, cash on delivery'}
      />
      {order.paymentStatus === 'paid' && Number(order.refunded) > 0 && (
        <p className="mt-3 flex justify-between gap-4 text-sm">
          <span>Given back, as recorded by the store</span>
          <span className="tabular-nums">{formatMoney(order.refunded, order.currency)}</span>
        </p>
      )}
    </section>
  );
}
