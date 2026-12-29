import { useId } from 'react';

export function TextField({ label, error, multiline = false, ...rest }) {
  const id = useId();
  const Control = multiline ? 'textarea' : 'input';
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">
        {label}
      </label>
      <Control
        id={id}
        className={`s-field ${multiline ? 'min-h-28' : ''}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...rest}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-semibold text-(--s-danger)">
          {error}
        </p>
      )}
    </div>
  );
}

/** Hidden from people and assistive technology; automated form fillers complete it. */
export function Honeypot({ value, onChange }) {
  return (
    <div hidden>
      <input name="website" tabIndex={-1} autoComplete="off" value={value} onChange={onChange} />
    </div>
  );
}

export function Failure({ children }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm font-semibold text-(--s-danger)">
      {children}
    </p>
  );
}

export function Done({ children }) {
  return (
    <p
      role="status"
      className="rounded-[14px_14px_14px_5px] border-[1.5px] border-dashed border-(--n-field-line) bg-(--n-chip) p-4 text-sm font-semibold text-(--n-accent-deep)"
    >
      {children}
    </p>
  );
}
