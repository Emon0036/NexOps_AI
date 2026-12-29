import { useState } from 'react';
import { formatDate } from '../../shared/lib/format.js';
import { Badge } from '../../shared/ui/Badge.jsx';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';
import { CANCEL_REASON_LABEL } from './cancelReasons.js';
import { RETURN_REASON_LABEL } from './returnReasons.js';

const STATUS = {
  open: ['warning', 'Needs an answer'],
  approved: ['success', 'Approved'],
  declined: ['neutral', 'Declined'],
  withdrawn: ['neutral', 'Withdrawn by the customer'],
  received: ['success', 'Items received'],
};
const awaitingItems = (r) => r.kind === 'return' && r.status === 'approved';

function Answer({ request, busy, onDecide, onReceive }) {
  const [step, setStep] = useState(null); // null | 'approved' | 'declined' | 'received'
  const [note, setNote] = useState('');
  const [restock, setRestock] = useState(true);
  const cancel = request.kind === 'cancel';
  const text = note.trim() || null;
  const steps = awaitingItems(request)
    ? [
        ['declined', 'Close without return', 'ghost'],
        ['received', 'Record items received', 'primary'],
      ]
    : [
        ['declined', 'Decline', 'ghost'],
        ['approved', cancel ? 'Approve and cancel order' : 'Approve return', 'primary'],
      ];

  if (!step)
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        {steps.map(([value, label, variant]) => (
          <Button
            key={value}
            size="sm"
            variant={variant}
            disabled={busy !== null}
            onClick={() => setStep(value)}
          >
            {label}
          </Button>
        ))}
      </div>
    );
  const received = step === 'received';
  return (
    <form
      className="mt-3 grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (received) onReceive(request.id, { restock, note: text });
        else onDecide(request.id, { decision: step, note: text });
      }}
    >
      <p className="text-muted">
        {received
          ? 'Record this only when the items are with you. A refund is recorded separately.'
          : step === 'declined'
            ? 'The order stays as it is. The customer sees your message.'
            : cancel
              ? 'The order is cancelled now and its items go back into stock.'
              : 'Tell the customer how to send the items. Stock changes only when you record them as received.'}
      </p>
      {received && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-[var(--c-primary)]"
            checked={restock}
            onChange={(e) => setRestock(e.target.checked)}
          />
          Put these items back into stock
        </label>
      )}
      <Field label={received ? 'Note for your team' : 'Message to the customer'} optional>
        {(ids) => (
          <Input
            {...ids}
            maxLength={received ? 200 : 300}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => setStep(null)}>
          Not now
        </Button>
        <Button
          type="submit"
          variant={step === 'approved' && cancel ? 'danger' : 'primary'}
          loading={busy === `request-${request.id}`}
        >
          {steps.find(([value]) => value === step)[1]}
        </Button>
      </div>
    </form>
  );
}

/** What the customer asked for on the store. Asking changes nothing; staff answer here. */
export function CustomerRequests({ requests, canWrite, busy, onDecide, onReceive }) {
  if (!requests?.length) return null;
  return (
    <section aria-labelledby="order-requests">
      <h3 id="order-requests" className="mb-1.5 font-bold">
        Customer requests
      </h3>
      <ul className="grid gap-3">
        {[...requests].reverse().map((r) => {
          const [tone, label] = STATUS[r.status];
          const actionable = r.status === 'open' || awaitingItems(r);
          return (
            <li key={r.id} className="rounded-ui border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {r.kind === 'cancel' ? 'Wants to cancel' : 'Wants to return items'}
                </p>
                <Badge tone={awaitingItems(r) ? 'info' : tone}>
                  {awaitingItems(r) ? 'Waiting for the items' : label}
                </Badge>
              </div>
              {r.items.map((item) => (
                <p key={item.itemId} className="mt-1 break-words">
                  {item.name} × {item.quantity}
                </p>
              ))}
              <p className="mt-1 text-muted">
                {formatDate(r.createdAt, true)}. Reason:{' '}
                {(r.kind === 'cancel' ? CANCEL_REASON_LABEL : RETURN_REASON_LABEL)[r.reason]}
              </p>
              {r.note && <p className="mt-1 break-words text-muted">“{r.note}”</p>}
              {r.decidedAt && (
                <p className="mt-1 break-words text-muted">
                  Answered {formatDate(r.decidedAt, true)}
                  {r.decidedBy && ` by ${r.decidedBy}`}
                  {r.decisionNote && `: “${r.decisionNote}”`}
                </p>
              )}
              {canWrite && actionable && (
                <Answer
                  key={r.status}
                  request={r}
                  busy={busy}
                  onDecide={onDecide}
                  onReceive={onReceive}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
