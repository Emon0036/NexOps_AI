import { AlertCircle } from 'lucide-react';

/** Form-level error, announced to screen readers when it appears. */
export function FormAlert({ message }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-ui border border-danger/30 bg-danger-subtle p-3 text-[13px] text-danger"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
