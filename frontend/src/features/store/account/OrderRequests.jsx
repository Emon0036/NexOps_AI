import { useState } from 'react';
import { Link } from 'react-router';
import { describeAuthError } from '../../auth/authErrors.js';
import { ensureInCart } from '../cart.js';
import { longDate } from '../orderText.js';
import { useStore } from '../StoreContext.js';
import { Field, FormNotice } from './AccountFields.jsx';
import { reorder, requestOrderChange, withdrawRequest } from './accountApi.js';
import { useAccountAction } from './useAccountAction.js';

const CANCEL_REASONS = [
  ['changed_mind', 'I changed my mind'],
  ['ordered_by_mistake', 'I ordered by mistake'],
  ['too_slow', 'Delivery takes too long'],
  ['found_elsewhere', 'I found it elsewhere'],
  ['other', 'Something else'],
];
const RETURN_REASONS = [
  ['damaged', 'It is damaged or faulty'],
  ['wrong_item', 'I got the wrong item'],
  ['size_or_fit', 'The size or fit is wrong'],
  ['not_as_described', 'It is not as described'],
  ['changed_mind', 'I changed my mind'],
  ['other', 'Something else'],
];
const REASON = {
  cancel: Object.fromEntries(CANCEL_REASONS),
  return: Object.fromEntries(RETURN_REASONS),
};

/** What each request state means for the customer. */
const STATE = {
  cancel: {
    open: ['Waiting for the store', 'The order goes ahead unless the store agrees to cancel it.'],
    approved: ['Approved', 'The order was cancelled.'],
    declined: ['Declined', 'The order goes ahead.'],
    withdrawn: ['Withdrawn', 'You took this request back.'],
  },
  return: {
    open: ['Waiting for the store', 'Keep the items until the store answers.'],
    approved: ['Approved', 'Send the items back as the store asked. It confirms when they arrive.'],
    declined: ['Declined', 'The store did not accept this return.'],
    received: ['Items received', 'The store has your items. A refund is recorded separately.'],
    withdrawn: ['Withdrawn', 'You took this request back.'],
  },
};

function RequestCard({ request, onWithdraw, busy }) {
  const [label, meaning] = STATE[request.kind][request.status];
  return (
    <li className="n-inset text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">{request.kind === 'cancel' ? 'Cancellation' : 'Return'}</p>
        <span className="n-tag">{label}</span>
      </div>
      <p className="mt-1">{meaning}</p>
      {request.items.length > 0 && (
        <ul className="mt-2 [overflow-wrap:anywhere]">
          {request.items.map((item) => (
            <li key={item.itemId}>
              {item.name} × {item.quantity}
            </li>
          ))}
        </ul>
      )}
      <p className="s-muted mt-2 [overflow-wrap:anywhere]">
        Asked {longDate(request.createdAt)}. {REASON[request.kind][request.reason]}.
        {request.note && ` "${request.note}"`}
      </p>
      {request.decisionNote && (
        <p className="mt-2 n-info [overflow-wrap:anywhere]">
          Message from the store: {request.decisionNote}
        </p>
      )}
      {request.status === 'open' && (
        <button
          type="button"
          className="s-btn-quiet mt-3"
          disabled={busy}
          onClick={() => onWithdraw(request.id)}
        >
          Withdraw request
        </button>
      )}
    </li>
  );
}

function RequestForm({ kind, order, onSubmit, onCancel, busy }) {
  const isReturn = kind === 'return';
  const items = order.items.filter((i) => i.quantity > i.returnedQuantity);
  // With one kind of item to return there is nothing to choose, so it starts selected.
  const [units, setUnits] = useState(items.length === 1 ? { [items[0].id]: 1 } : {});
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const chosen = Object.entries(units).filter(([, quantity]) => quantity > 0);

  function submit(event) {
    event.preventDefault();
    if (isReturn && !chosen.length) return setProblem('Choose at least one item to return.');
    if (!reason) return setProblem('Choose a reason.');
    setProblem('');
    return onSubmit({
      kind,
      reason,
      note: note.trim() || null,
      ...(isReturn ? { items: chosen.map(([itemId, quantity]) => ({ itemId, quantity })) } : {}),
    });
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={isReturn ? 'Return items' : 'Cancel order'}
      className="mt-4 grid gap-4 n-inset"
    >
      <p className="s-muted text-sm">
        {isReturn
          ? 'The store reviews your request before you send anything back.'
          : 'The store has to agree. The order goes ahead until then.'}
      </p>
      {isReturn && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-bold">What do you want to return?</legend>
          {items.map((item) => (
            <label
              key={item.id}
              className="flex min-h-11 items-center justify-between gap-4 text-sm"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
              <select
                className="s-field w-24 shrink-0"
                aria-label={`How many of ${item.name}`}
                value={units[item.id] ?? 0}
                onChange={(e) => {
                  setProblem('');
                  setUnits((u) => ({ ...u, [item.id]: Number(e.target.value) }));
                }}
              >
                {Array.from({ length: item.quantity - item.returnedQuantity + 1 }, (_, n) => (
                  <option key={n} value={n}>
                    {n === 0 ? 'None' : n}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </fieldset>
      )}
      <Field label="Reason">
        {(ids) => (
          <select
            {...ids}
            className="s-field w-full"
            value={reason}
            onChange={(e) => {
              setProblem('');
              setReason(e.target.value);
            }}
          >
            <option value="">Choose a reason</option>
            {(isReturn ? RETURN_REASONS : CANCEL_REASONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Message to the store" optional>
        {(ids) => (
          <textarea
            {...ids}
            className="s-field min-h-20 w-full py-3"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
      <FormNotice>{problem}</FormNotice>
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="s-btn" disabled={busy}>
          {busy ? 'Sending…' : 'Send request'}
        </button>
        <button type="button" className="s-btn-quiet" onClick={onCancel} disabled={busy}>
          Close
        </button>
      </div>
    </form>
  );
}

/** Asking the store to cancel the order or take items back, and what it answered. */
export function OrderRequests({ order, onOrder }) {
  const { slug, announce } = useStore();
  const run = useAccountAction();
  const [open, setOpen] = useState(null); // null | 'cancel' | 'return'
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!order.requests.length && !order.canCancel && !order.canReturn && !order.returnUntil)
    return null;

  async function act(work, message) {
    setBusy(true);
    setError('');
    try {
      const { order: next } = await run(work);
      setOpen(null);
      onOrder(next);
      announce(message);
    } catch (failure) {
      setError(describeAuthError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="changes-heading" className="mt-8 border-t s-rule pt-6 print:hidden">
      <h3 id="changes-heading" className="s-head n-h3">
        Cancel or return
      </h3>
      {order.requests.length > 0 && (
        <ul className="mt-3 grid gap-3" aria-label="Your requests">
          {[...order.requests].reverse().map((request) => (
            <RequestCard
              key={request.id}
              request={request}
              busy={busy}
              onWithdraw={(id) =>
                act(() => withdrawRequest(slug, order.orderNumber, id), 'Request withdrawn.')
              }
            />
          ))}
        </ul>
      )}
      <div>
        {!open && (order.canCancel || order.canReturn) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              className="s-btn-quiet"
              onClick={() => {
                setError('');
                setOpen(order.canCancel ? 'cancel' : 'return');
              }}
            >
              {order.canCancel ? 'Ask to cancel' : 'Return items'}
            </button>
            {order.canReturn && (
              <p className="s-muted text-sm">You can ask until {longDate(order.returnUntil)}.</p>
            )}
          </div>
        )}
        {!order.canReturn && order.returnUntil && new Date(order.returnUntil) < new Date() && (
          <p className="s-muted mt-3 text-sm">
            Online returns for this order ended {longDate(order.returnUntil)}. Contact the store if
            something is wrong.
          </p>
        )}
        {open && (
          <RequestForm
            kind={open}
            order={order}
            busy={busy}
            onCancel={() => setOpen(null)}
            onSubmit={(body) =>
              act(
                () => requestOrderChange(slug, order.orderNumber, body),
                'Request sent to the store.',
              )
            }
          />
        )}
        {error && (
          <div className="mt-3">
            <FormNotice>{error}</FormNotice>
          </div>
        )}
      </div>
    </section>
  );
}

/** Print the receipt, or put the same items in the cart at today's price and stock. */
export function OrderActions({ order }) {
  const { slug, store, announce } = useStore();
  const run = useAccountAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  async function again() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const { items } = await run(() => reorder(slug, order.orderNumber));
      const inCart = ensureInCart(
        slug,
        items.filter((i) => i.quantity > 0).map((i) => ({ slug: i.slug, qty: i.quantity })),
      );
      const got = items.map((i) => ({ ...i, quantity: inCart.has(i.slug) ? i.quantity : 0 }));
      const added = got.filter((i) => i.quantity > 0).length;
      const missing = got.filter((i) => i.quantity < i.ordered);
      setResult({ added, missing });
      announce(added ? 'Items added to your cart.' : 'None of these items are available now.');
    } catch (failure) {
      setError(describeAuthError(failure).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 print:hidden">
      <div className="flex flex-wrap gap-3">
        {!store.closed && (
          <button type="button" className="s-btn" onClick={again} disabled={busy}>
            {busy ? 'Checking…' : 'Order again'}
          </button>
        )}
        <button type="button" className="s-btn-quiet" onClick={() => window.print()}>
          Print receipt
        </button>
      </div>
      {error && (
        <div className="mt-3">
          <FormNotice>{error}</FormNotice>
        </div>
      )}
      {result && (
        <div role="status" className="mt-3 n-info text-sm [overflow-wrap:anywhere]">
          {result.added > 0 ? (
            <p>
              Added to your cart at today&apos;s prices.{' '}
              <Link to={`/store/${slug}/cart`} className="s-link">
                Review your cart
              </Link>
            </p>
          ) : (
            <p>None of these items are available now.</p>
          )}
          {result.missing.length > 0 && (
            <ul className="mt-2 grid gap-1">
              {result.missing.map((item) => (
                <li key={item.name}>
                  {item.name}:{' '}
                  {item.quantity ? `only ${item.quantity} of ${item.ordered}` : 'not available'}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
