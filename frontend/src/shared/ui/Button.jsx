import { Loader2 } from 'lucide-react';
import { cn } from '../lib/cn.js';

const variants = {
  primary:
    'border-[1.5px] border-edge-ink bg-primary text-primary-fg shadow-hard hover:-translate-px hover:bg-primary-hover active:translate-px active:shadow-none',
  secondary:
    'border-[1.5px] border-line-strong bg-surface text-fg hover:border-fg hover:bg-primary-subtle hover:text-primary',
  ghost: 'text-muted hover:bg-surface-2 hover:text-fg',
  danger:
    'border-[1.5px] border-edge-ink bg-danger text-white shadow-hard hover:-translate-px active:translate-px active:shadow-none',
  subtle: 'bg-primary-subtle text-primary hover:brightness-95 dark:hover:brightness-125',
};

const sizes = {
  xs: 'h-7 px-2.5 text-xs [&_svg]:size-3.5',
  sm: 'h-8 px-3.5 text-[13px]',
  md: 'h-10 px-5 text-[13.5px]',
  icon: 'size-10',
  'icon-sm': 'size-8',
};

/**
 * Button following the design's variants and sizes.
 * `unavailable` marks a feature that arrives in a later phase: the button stays focusable so
 * keyboard and screen-reader users can discover why, but it never performs an action.
 * @param {object} props
 * @param {'primary'|'secondary'|'ghost'|'danger'|'subtle'} [props.variant]
 * @param {'xs'|'sm'|'md'|'icon'|'icon-sm'} [props.size]
 * @param {boolean} [props.loading]
 * @param {import('react').ReactNode} [props.icon]
 * @param {string} [props.unavailable] Reason shown when the feature is not available yet.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  unavailable,
  className,
  children,
  disabled,
  type = 'button',
  onClick,
  ...rest
}) {
  const isUnavailable = Boolean(unavailable);
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-disabled={isUnavailable || undefined}
      title={unavailable ?? rest.title}
      onClick={isUnavailable ? (event) => event.preventDefault() : onClick}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full font-bold whitespace-nowrap transition-[background,color,border,box-shadow,translate] duration-150 select-none disabled:cursor-not-allowed disabled:translate-none disabled:opacity-50 disabled:shadow-none aria-disabled:cursor-not-allowed aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : icon}
      {children}
      {isUnavailable && ' '}
      {isUnavailable && <span className="sr-only">(unavailable: {unavailable})</span>}
    </button>
  );
}
