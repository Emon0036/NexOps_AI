import { cn } from '../lib/cn.js';

export function Card({ className, children, ...rest }) {
  return (
    <div
      {...rest}
      className={cn(
        'rounded-card border border-line/70 bg-surface shadow-card dark:border-line',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Card title row with optional description, icon and actions.
 * @param {{ title: import('react').ReactNode, desc?: import('react').ReactNode, action?: import('react').ReactNode, icon?: import('react').ReactNode, className?: string, as?: string }} props
 */
export function CardHeader({ title, desc, action, icon, className, as: Heading = 'h2' }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-5 pb-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && (
          <div
            className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-subtle text-primary [&_svg]:size-4"
            aria-hidden="true"
          >
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <Heading className="text-[15px] font-semibold tracking-tight">{title}</Heading>
          {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  );
}

/**
 * Page title block. Each page renders exactly one h1 here.
 * @param {{ title: string, desc?: import('react').ReactNode, actions?: import('react').ReactNode, children?: import('react').ReactNode }} props
 */
export function PageHeader({ title, desc, actions, children }) {
  return (
    <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-display font-semibold tracking-tight">{title}</h1>
        {desc && <p className="mt-1.5 text-sm text-muted">{desc}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
