import { ChevronDown, Search } from 'lucide-react';
import { useId } from 'react';
import { cn } from '../lib/cn.js';

const control =
  'h-10 w-full rounded-ui border border-line bg-surface-2 px-3.5 text-[13.5px] text-fg placeholder:text-subtle transition-[border,box-shadow,background] outline-none hover:border-line-strong focus:border-primary focus:bg-surface focus:ring-4 focus:ring-primary/12 disabled:cursor-not-allowed disabled:opacity-60';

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
        className={cn(control, 'cursor-pointer appearance-none pr-8', invalid && 'border-danger')}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted"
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
      <label htmlFor={id} className="text-[12.5px] font-medium">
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
        'relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-line-strong',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform',
          checked && 'translate-x-5',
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
