import { Sparkles } from 'lucide-react';
import { cn } from '../lib/cn.js';

const tones = {
  neutral: 'bg-surface-2 text-muted border-line',
  primary: 'bg-primary-subtle text-primary border-transparent',
  success: 'bg-success-subtle text-success border-transparent',
  warning: 'bg-warning-subtle text-warning border-transparent',
  danger: 'bg-danger-subtle text-danger border-transparent',
  info: 'bg-info-subtle text-info border-transparent',
};

/**
 * Small status label.
 * @param {{ tone?: keyof typeof tones, dot?: boolean, className?: string, children: import('react').ReactNode }} props
 */
export function Badge({ tone = 'neutral', dot = false, className, children }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Marks content produced or proposed by AI. */
export function AIBadge({ label = 'AI-generated', className }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 rounded-md bg-gradient-to-r from-primary-subtle to-primary-subtle/40 px-1.5 text-[11px] font-medium text-primary',
        className,
      )}
    >
      <Sparkles className="size-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Marks sample data or a preview-only surface. */
export function PreviewBadge({ label = 'Preview', className }) {
  return (
    <Badge tone="warning" className={className}>
      {label}
    </Badge>
  );
}
