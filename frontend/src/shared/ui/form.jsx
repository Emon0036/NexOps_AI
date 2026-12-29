import { ChevronDown, Search } from 'lucide-react';
import { useId } from 'react';
import { cn } from '../lib/cn.js';

const control =
  'h-10 w-full rounded-ui border-[1.5px] border-line-strong bg-surface px-3.5 text-[13.5px] text-fg placeholder:text-subtle transition-[border,box-shadow] outline-none focus:border-primary focus:ring-3 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60';

export function Input({ className, invalid = false, ...rest }) {
  return (
    <input
      {...rest}
      aria-invalid={invalid || undefined}
      className={cn(
        control,
        invalid && 'border-danger focus:border-danger focus:ring-danger/15',
        className,
      )}
    />
  );
}

export function Textarea({ className, invalid = false, ...rest }) {
  return (
    <textarea
      {...rest}
      aria-invalid={invalid || undefined}
      className={cn(
        control,
        'h-auto min-h-20 resize-none py-2 leading-relaxed',
        invalid && 'border-danger',
        className,
      )}
    />
  );
}

export function Select({ className, children, invalid = false, ...rest }) {
  return (
    <div className={cn('relative', className)}>
      <select
        {...rest}
        aria-invalid={invalid || undefined}
        className={cn(
          control,
          'ui-select cursor-pointer pr-10 font-semibold',
          invalid && 'border-danger',
        )}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2 size-6 -translate-y-1/2 rounded-full bg-primary-subtle p-1 text-primary"
        strokeWidth={2.6}
        aria-hidden="true"
      />
    </div>
  );
}

/**
 * Labelled form field. Pass a render function to receive the ids that wire up the label,
 * hint and error message: `{(ids) => <Input {...ids} />}`.
 * @param {{ label: string, hint?: string, error?: string, optional?: boolean, className?: string, children: (ids: object) => import('react').ReactNode }} props
 */
export function Field({ label, hint, error, optional = false, className, children }) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error || hint;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-bold">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">(optional)</span>}
      </label>
      {children({
        id,
        'aria-describedby': message ? messageId : undefined,
        invalid: Boolean(error),
      })}
      {message && (
        <span id={messageId} className={cn('text-xs', error ? 'text-danger' : 'text-muted')}>
          {message}
        </span>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-line-strong',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform',
          checked && 'translate-x-4',
        )}
        aria-hidden="true"
      />
    </button>
  );
}

export function SearchInput({ value, onChange, label, placeholder, className }) {
  return (
    <div className={cn('relative', className)}>
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle"
        aria-hidden="true"
      />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        className="rounded-full pl-10"
      />
    </div>
  );
}
