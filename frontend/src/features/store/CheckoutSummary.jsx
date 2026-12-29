import { useState } from 'react';
import { Link } from 'react-router';
import { formatMoney } from '../../shared/lib/money.js';
import { couponProblem, optionText } from './checkoutModel.js';
import { ProductImage } from './ProductImage.jsx';
import { useStore } from './StoreContext.js';

const LINE_PROBLEM = {
  unavailable: 'No longer available',
  sold_out: 'Sold out',
  insufficient: 'Not enough stock',
};

export function OrderLines({ lines, currency }) {
  return (
    <ul className="divide-y divide-(--s-line)" aria-label="Order items">
      {lines.map((line) => (
        <li key={line.slug} className="flex gap-3 py-3">
          <ProductImage image={line.image} className="h-14 w-16 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p className="s-clamp-2 text-sm font-bold leading-snug">
              {line.name ?? 'Unavailable item'}
            </p>
            {optionText(line.options) && (
              <p className="s-muted text-sm break-words">{optionText(line.options)}</p>
            )}
            <p className="s-muted text-sm">Qty {line.quantity}</p>
            {line.status !== 'ok' && (
              <p className="text-sm text-(--s-danger)">
                {LINE_PROBLEM[line.status]}
                {line.status === 'insufficient' && `: ${line.maxQty} available`}
              </p>
            )}
          </div>
          <p className="text-sm font-bold tabular-nums">
            {line.lineTotal ? formatMoney(line.lineTotal, currency) : ''}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Row({ label, children, className = '' }) {
  return (
    <div className={`n-sum ${className}`}>
      <dt className="min-w-0 break-words">{label}</dt>
      <dd className="shrink-0 tabular-nums">{children}</dd>
    </div>
  );
}

/** Subtotal, each offer, delivery and total. Works for a quote and for a placed order. */
export function Totals({ amounts, currency, deliveryLabel = 'Delivery', totalLabel = 'Total' }) {
  const money = (value) => formatMoney(value, currency);
  const offers = amounts.offers ?? [];
  // A free-delivery offer lowers the fee shown below, so its name says why; it is not a discount.
  return (
    <dl className="mt-3 border-t s-rule pt-3 text-[15px]">
      <Row label="Subtotal">{money(amounts.subtotal)}</Row>
      {Number(amounts.discount ?? 0) > 0 && (
        <Row label="Discount" className="text-(--s-good)">
          −{money(amounts.discount)}
        </Row>
      )}
      {offers.length > 0 && (
        <div className="s-muted text-xs">
          <dt className="sr-only">Offers used</dt>
          {offers.map((offer) => (
            <dd key={`${offer.name}:${offer.code}`} className="break-words">
              {offer.name}
              {offer.code && ` (${offer.code})`}
            </dd>
          ))}
        </div>
      )}
      <Row label={deliveryLabel}>
        {amounts.deliveryFee === null
          ? 'Choose an option'
          : Number(amounts.deliveryFee) === 0
            ? 'Free'
            : money(amounts.deliveryFee)}
      </Row>
      <div className="n-sum" data-total="">
        <dt>{totalLabel}</dt>
        <dd className="tabular-nums" data-testid="checkout-total">
          {money(amounts.total)}
        </dd>
      </div>
    </dl>
  );
}

function Coupon({ coupon, code, onApply }) {
  const [text, setText] = useState('');
  if (code && coupon?.applied)
    return (
      <div className="mt-4 flex items-center justify-between gap-3 text-sm">
        <p className="min-w-0 break-words text-(--s-good)">Code {coupon.code} applied</p>
        <button type="button" className="s-link" onClick={() => onApply(null)}>
          Remove code
        </button>
      </div>
    );
  return (
    <form
      className="mt-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(text.trim() || null);
      }}
    >
      <label htmlFor="checkout-coupon" className="font-bold">
        Discount code
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="checkout-coupon"
          className="s-field min-w-0 flex-1 !rounded-full uppercase"
          autoComplete="off"
          maxLength={64}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-describedby={coupon && !coupon.applied ? 'checkout-coupon-note' : undefined}
        />
        <button type="submit" className="s-btn-quiet shrink-0">
          Apply code
        </button>
      </div>
      {coupon && !coupon.applied && (
        <p id="checkout-coupon-note" role="alert" className="mt-1.5 text-(--s-danger)">
          {couponProblem(coupon.reason)}
        </p>
      )}
    </form>
  );
}

/** How far a basket is from the store's free standard delivery. */
export function FreeDeliveryProgress({ goal, subtotal }) {
  const { store } = useStore();
  const left = goal - subtotal;
  return (
    <div className="my-4 text-sm font-semibold">
      <p>
        {left > 0
          ? `Add ${formatMoney(left.toFixed(2), store.currency)} more for free standard delivery.`
          : 'Your items qualify for free standard delivery.'}
      </p>
      <div className="n-progress mt-2" aria-hidden="true">
        <div style={{ width: `${Math.min(100, (subtotal / goal) * 100)}%` }} />
      </div>
    </div>
  );
}

function QuoteProgress({ quote }) {
  const { store } = useStore();
  const goal = Number(store.delivery.freeDeliveryMin ?? 0);
  const chosen = quote.deliveryOptions.find((o) => o.id === quote.deliveryOptionId);
  if (!goal || (chosen && (chosen.kind ?? 'standard') !== 'standard')) return null;
  return <FreeDeliveryProgress goal={goal} subtotal={Number(quote.subtotal)} />;
}

/** The server's quote beside every step. */
export function CheckoutSummary({ quote, code, onCode, fixLink }) {
  const q = quote.data?.quote;
  const blocked = q?.lines.some((line) => line.status !== 'ok');
  return (
    <aside aria-labelledby="summary-heading" className="n-summary">
      <div className="n-panel">
        <h2 id="summary-heading" className="s-head n-h3">
          Order summary
        </h2>
        {quote.status === 'loading' && (
          <div className="mt-4 grid gap-3" aria-busy="true">
            <div className="s-skel h-14" />
            <div className="s-skel h-14" />
            <div className="s-skel h-6 w-1/2" />
            <span className="sr-only" role="status">
              Checking prices
            </span>
          </div>
        )}
        {quote.status === 'error' && !q && (
          <p className="s-muted mt-4 text-sm">
            Current prices didn&apos;t load.{' '}
            <button type="button" className="s-link" onClick={quote.reload}>
              Try again
            </button>
          </p>
        )}
        {q && (
          <>
            <OrderLines lines={q.lines} currency={q.currency} />
            <Totals amounts={q} currency={q.currency} />
            <QuoteProgress quote={q} />
            <Coupon coupon={q.coupon} code={code} onApply={onCode} />
          </>
        )}
        {blocked && (
          <p className="mt-4 text-sm text-(--s-danger)">
            Some items changed.{' '}
            <Link to={fixLink.to} className="s-link">
              {fixLink.label}
            </Link>{' '}
            to continue.
          </p>
        )}
      </div>
    </aside>
  );
}
