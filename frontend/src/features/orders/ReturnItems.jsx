import { useState } from 'react';
import { Button } from '../../shared/ui/Button.jsx';
import { Field, Input, Select } from '../../shared/ui/form.jsx';
import { RETURN_REASONS } from './returnReasons.js';

/**
 * Records some items coming back. It sends each line's total returned so far, so pressing it
 * twice cannot return anything twice. The order total and payment do not change.
 */
export function ReturnItems({ order, saving, onSave }) {
  const [open, setOpen] = useState(false);
  const [units, setUnits] = useState({});
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const lines = order.items.filter((item) => item.returnedQuantity < item.quantity);
  const chosen = lines.filter((item) => Number(units[item.id]) > 0);

  if (!lines.length) return null;
  if (!open)
    return (
      <Button className="mt-3" size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Record returned items
      </Button>
    );
  return (
    <form
      className="mt-3 grid gap-3 rounded-ui bg-surface-2 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          items: chosen.map((item) => ({
            itemId: item.id,
            returnedQuantity: item.returnedQuantity + Number(units[item.id]),
          })),
          restock,
          ...(reason ? { returnReason: reason } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      }}
    >
      <p className="text-muted">
        Enter how many of each item came back. The order total stays the same. Record any money you
        give back under Payment.
      </p>
      {lines.map((item) => {
        const left = item.quantity - item.returnedQuantity;
        return (
          <label key={item.id} className="flex items-center justify-between gap-3">
            <span className="min-w-0 break-words">
              {item.productName} <span className="text-muted">({left} not returned)</span>
            </span>
            <span className="w-20 shrink-0">
              <Input
                type="number"
                min="0"
                max={left}
                aria-label={`Returned units of ${item.productName}`}
                value={units[item.id] ?? ''}
                onChange={(e) => setUnits((u) => ({ ...u, [item.id]: e.target.value }))}
              />
            </span>
          </label>
        );
      })}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-4 accent-[var(--c-primary)]"
          checked={restock}
          onChange={(e) => setRestock(e.target.checked)}
        />
        Put these items back into stock
      </label>
      <Field label="Why did it come back?" optional>
        {(ids) => (
          <Select {...ids} value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Not recorded</option>
            {RETURN_REASONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Note about the return" optional>
        {(ids) => (
          <Input {...ids} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Not now
        </Button>
        <Button type="submit" variant="primary" loading={saving} disabled={!chosen.length}>
          Save return
        </Button>
      </div>
    </form>
  );
}
