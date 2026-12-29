import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';

/** A labelled store form field; `children` receives the input's id and ARIA wiring. */
export function Field({ label, error, hint, optional = false, children }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
        {optional && <span className="s-muted font-normal"> (optional)</span>}
      </label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="s-muted text-[13px]">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-semibold text-(--s-danger)">
          {error}
        </p>
      )}
    </div>
  );
}

/** A password input with a show/hide button. */
export function PasswordInput({ autoComplete, value, onChange, ...ids }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        {...ids}
        className="s-field w-full pr-12"
        type={shown ? 'text' : 'password'}
        autoComplete={autoComplete}
        required
        maxLength={256}
        value={value}
        onChange={onChange}
      />
      <button
        type="button"
        className="s-icon-btn absolute right-0.5 top-1/2 -translate-y-1/2"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
      >
        {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

/** A form-level message: errors are alerts, confirmations are polite status updates. */
export function FormNotice({ tone = 'error', children }) {
  if (!children) return null;
  return tone === 'error' ? (
    <p role="alert" className="text-sm font-semibold text-(--s-danger)">
      {children}
    </p>
  ) : (
    <p role="status" className="n-info text-sm">
      {children}
    </p>
  );
}

export const PASSWORD_HINT = 'At least 10 characters. A short phrase is easy to remember.';
