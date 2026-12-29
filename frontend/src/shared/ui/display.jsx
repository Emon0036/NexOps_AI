import { ArrowDownRight, ArrowUpRight, Check } from 'lucide-react';
import { useId } from 'react';
import { cn } from '../lib/cn.js';
import { initials } from '../lib/format.js';
import { Card } from './Card.jsx';

const avatarSizes = {
  xs: 'size-5 text-[9px]',
  sm: 'size-7 text-[10.5px]',
  md: 'size-8 text-xs',
  lg: 'size-10 text-sm',
};

/** Initials avatar tinted by a hue. Decorative: the person's name is always shown next to it. */
export function Avatar({ name, hue = 22, size = 'md', className }) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        avatarSizes[size],
        className,
      )}
      style={{ background: `hsl(${hue} 55% 89%)`, color: `hsl(${hue} 55% 27%)` }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

/** Product placeholder thumbnail: a tinted tile (no product photos in the preview data). */
export function ProductThumb({ product, size = 'md', className }) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center font-semibold',
        size === 'sm' ? 'size-8 rounded-md text-[10px]' : 'size-10 rounded-lg text-xs',
        className,
      )}
      style={{
        background: `linear-gradient(145deg, ${product.tint}22, ${product.tint}55)`,
        color: product.tint,
      }}
      aria-hidden="true"
    >
      {initials(product.name)}
    </span>
  );
}

export function Sparkline({ data, color = 'var(--c-primary)', className = 'h-8 w-24' }) {
  const gradientId = useId();
  const max = Math.max(...data);
  const min = Math.min(...data);
  const points = data.map((value, index) => [
    (index / (data.length - 1)) * 100,
    28 - ((value - min) / (max - min || 1)) * 24,
  ]);
  const path = points
    .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L100,30 L0,30 Z`} fill={`url(#${gradientId})`} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Percentage change. `invert` means a decrease is good (e.g. pending orders). */
export function Trend({ value, invert = false }) {
  const good = invert ? value < 0 : value >= 0;
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'tabular inline-flex items-center gap-0.5 text-xs font-medium',
        good ? 'text-success' : 'text-danger',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{value >= 0 ? 'up' : 'down'}</span>
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

/** KPI tile from the design: label, value, optional trend, footnote and sparkline. */
export function Stat({ label, value, icon, trend, invert, foot, spark }) {
  return (
    <Card className="relative overflow-hidden p-5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-bold text-muted">{label}</span>
        {icon && (
          <span
            className="grid size-9 place-items-center rounded-full border border-dashed border-primary/60 text-primary [&_svg]:size-4"
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </div>
      <div className="tabular mt-2 font-head text-[28px] leading-9 font-semibold">{value}</div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted">
          {trend !== undefined && <Trend value={trend} invert={invert} />}
          {foot}
        </div>
        {spark && <Sparkline data={spark} className="h-7 w-20" />}
      </div>
    </Card>
  );
}

export function Progress({ value, tone = 'bg-primary', label }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn('h-full rounded-full', tone)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Stepper({ steps, current, className }) {
  return (
    <ol className={cn('flex items-center gap-2 overflow-x-auto', className)}>
      {steps.map((step, index) => (
        <li
          key={step}
          className="flex shrink-0 items-center gap-2"
          aria-current={index === current ? 'step' : undefined}
        >
          <span
            className={cn(
              'tabular grid size-5 place-items-center rounded-full text-[10.5px] font-semibold',
              index < current
                ? 'bg-primary text-white'
                : index === current
                  ? 'bg-primary-subtle text-primary ring-1 ring-primary'
                  : 'bg-surface-2 text-muted',
            )}
            aria-hidden="true"
          >
            {index < current ? <Check className="size-3" strokeWidth={3} /> : index + 1}
          </span>
          <span className={cn('text-xs font-medium', index === current ? 'text-fg' : 'text-muted')}>
            {step}
            {index < current && <span className="sr-only"> (completed)</span>}
          </span>
          {index < steps.length - 1 && (
            <span
              className={cn('h-px w-5', index < current ? 'bg-primary' : 'bg-line')}
              aria-hidden="true"
            />
          )}
        </li>
      ))}
    </ol>
  );
}
