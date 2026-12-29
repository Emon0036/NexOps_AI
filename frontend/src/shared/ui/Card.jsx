import { cn } from '../lib/cn.js';

export function Card({ className, children, ...rest }) {
  return (
    <div
      {...rest}
      className={cn('rounded-card border-[1.5px] border-edge bg-surface shadow-card', className)}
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
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-4 pb-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && (
          <div className="mt-0.5 text-muted [&_svg]:size-4" aria-hidden="true">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <Heading className="font-head text-[17px] leading-snug font-semibold">{title}</Heading>
          {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  );
}

/**
 * Page title block. Each page renders exactly one h1 here.
 * @param {{ title: import('react').ReactNode, desc?: import('react').ReactNode, actions?: import('react').ReactNode, children?: import('react').ReactNode }} props
 */
export function PageHeader({ title, desc, actions, children }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="font-head text-display font-semibold text-balance">{title}</h1>
        {desc && <p className="mt-2 max-w-[95ch] text-pretty text-[14px] text-muted">{desc}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
