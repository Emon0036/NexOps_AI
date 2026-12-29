import { AlertTriangle, Info } from 'lucide-react';
import { cn } from '../lib/cn.js';

export function EmptyState({ icon, title, body, action, headingLevel = 'h2' }) {
  const Heading = headingLevel;
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div
        className="mb-3 grid size-14 -rotate-3 place-items-center rounded-full border-[1.5px] border-dashed border-line-strong bg-surface-2 text-primary [&_svg]:size-5"
        aria-hidden="true"
      >
        {icon}
      </div>
      <Heading className="font-head text-[17px] leading-snug font-semibold">{title}</Heading>
      {body && <p className="mt-1 max-w-xs text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', body, action }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div
        className="mb-3 grid size-14 -rotate-3 place-items-center rounded-full border-[1.5px] border-dashed border-danger/50 bg-danger-subtle text-danger"
        aria-hidden="true"
      >
        <AlertTriangle className="size-5" />
      </div>
      <h2 className="font-head text-[17px] leading-snug font-semibold">{title}</h2>
      {body && <p className="mt-1 max-w-sm text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cn('skeleton', className)} aria-hidden="true" />;
}

/** Loading placeholder for a whole page while a lazy route loads. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <Skeleton key={key} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

/**
 * Dashed notice that labels preview data or a feature that arrives in a later phase.
 * Used wherever the UI could otherwise be mistaken for live data or a working integration.
 */
export function PreviewNotice({ children, className }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-ui border border-dashed border-line-strong bg-surface-2/50 px-3 py-2 text-xs text-muted',
        className,
      )}
    >
      <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
