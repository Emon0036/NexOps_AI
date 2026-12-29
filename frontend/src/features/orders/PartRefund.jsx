import { useState } from 'react';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input } from '../../shared/ui/form.jsx';

/**
 * Records money given back for part of a paid order. It sends the total given back so far, so
 * pressing it twice records one refund. NexOps moves no money.
 */
export function PartRefund({ order, money, saving, onSave }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const before = Number(order.refundedAmount ?? 0);
  const left = Number(order.total) - before;
  const value = Number(amount);
  const valid = /^\d+(\.\d{1,2})?$/.test(amount.trim()) && value > 0 && value < left;

  if (!open)
    return (
      <Button className="mt-2" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Record a part refund
      </Button>
    );
  return (
    <form
      className="mt-3 grid gap-3 rounded-ui bg-surface-2 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid)
          onSave({ refundedTotal: (before + value).toFixed(2), note: note.trim() || null });
      }}
    >
      <p className="text-muted">
        Record only money you have already given back. NexOps does not move money. To give back all
        of it, cancel or return the order first.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Amount given back"
          hint={`Less than ${money(left)}.`}
          error={amount && !valid ? `Enter an amount below ${money(left)}.` : undefined}
        >
          {(ids) => (
            <Input
              {...ids}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Reference" optional hint="For example how it was paid back.">
          {(ids) => (
            <Input
              {...ids}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Not now
        </Button>
        <Button type="submit" variant="primary" loading={saving} disabled={!valid}>
          Save part refund
        </Button>
      </div>
    </form>
  );
}
