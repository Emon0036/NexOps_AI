import { Minus, Plus } from 'lucide-react';
import { MAX_QTY } from './cart.js';

export function QuantityStepper({ value, onChange, label, disabled = false }) {
  return (
    <div role="group" aria-label={label} className="n-stepper">
      <button
        type="button"
        aria-label="Decrease quantity"
        disabled={disabled || value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={16} aria-hidden="true" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label="Increase quantity"
        disabled={disabled || value >= MAX_QTY}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
