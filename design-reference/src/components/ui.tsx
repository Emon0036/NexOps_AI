import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Check, CheckCircle2, ChevronDown, Info, Loader2, Shirt, ShoppingBag, Footprints, Sparkles, X, XCircle, ArrowUpRight, ArrowDownRight } from 'lucide-react'
import { cn, initials } from '../lib/utils'
import { useStore } from '../store'
import type { OrderStatus, PaymentStatus, Product } from '../data/mock'

/* ---------- Button ---------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle'
  size?: 'xs' | 'sm' | 'md' | 'icon' | 'icon-sm'
  loading?: boolean
  icon?: ReactNode
}
export function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...p }: BtnProps) {
  return (
    <button
      {...p}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-ui font-medium transition-[background,color,border,box-shadow] duration-150 select-none disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
        {
          primary: 'bg-primary text-primary-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_1px_2px_rgb(15_23_42/0.12)] hover:bg-primary-hover',
          secondary: 'border border-line bg-surface text-fg shadow-[0_1px_1px_rgb(15_23_42/0.04)] hover:bg-surface-2',
          ghost: 'text-muted hover:bg-surface-2 hover:text-fg',
          danger: 'bg-danger text-white hover:opacity-90',
          subtle: 'bg-primary-subtle text-primary hover:brightness-95 dark:hover:brightness-125',
        }[variant],
        {
          xs: 'h-7 px-2 text-xs [&_svg]:size-3.5',
          sm: 'h-8 px-2.5 text-[13px]',
          md: 'h-9 px-3.5 text-[13px]',
          icon: 'size-9',
          'icon-sm': 'size-8',
        }[size],
        className,
      )}
    >
      {loading ? <Loader2 className="animate-spin" /> : icon}
      {children}
    </button>
  )
}

/* ---------- Badge ---------- */
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
const toneCls: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted border-line',
  primary: 'bg-primary-subtle text-primary border-transparent',
  success: 'bg-success-subtle text-success border-transparent',
  warning: 'bg-warning-subtle text-warning border-transparent',
  danger: 'bg-danger-subtle text-danger border-transparent',
  info: 'bg-info-subtle text-info border-transparent',
}
export function Badge({ tone = 'neutral', dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[11px] font-medium', toneCls[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
export const orderTone: Record<OrderStatus, Tone> = {
  pending: 'warning',
  confirmed: 'info',
  processing: 'primary',
  shipped: 'primary',
  delivered: 'success',
  cancelled: 'neutral',
  returned: 'danger',
}
export const payTone: Record<PaymentStatus, Tone> = { paid: 'success', pending: 'warning', cod: 'info', failed: 'danger', refunded: 'neutral' }
export const payLabel: Record<PaymentStatus, string> = { paid: 'Paid', pending: 'Pending', cod: 'COD due', failed: 'Failed', refunded: 'Refunded' }
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const OrderBadge = ({ s }: { s: OrderStatus }) => <Badge tone={orderTone[s]} dot>{cap(s)}</Badge>
export const PayBadge = ({ s }: { s: PaymentStatus }) => <Badge tone={payTone[s]}>{payLabel[s]}</Badge>

export function AIBadge({ label = 'AI-generated', className }: { label?: string; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 rounded-md bg-gradient-to-r from-primary-subtle to-primary-subtle/40 px-1.5 text-[11px] font-medium text-primary', className)}>
      <Sparkles className="size-3" />
      {label}
    </span>
  )
}

/* ---------- Card ---------- */
export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...p} className={cn('rounded-card border border-line bg-surface', className)}>
      {children}
    </div>
  )
}
export function CardHeader({ title, desc, action, className, icon }: { title: ReactNode; desc?: ReactNode; action?: ReactNode; className?: string; icon?: ReactNode }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-4 pb-3', className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon && <div className="mt-0.5 text-muted [&_svg]:size-4">{icon}</div>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
          {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  )
}

/* ---------- Page header ---------- */
export function PageHeader({ title, desc, actions, children }: { title: string; desc?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-display font-semibold">{title}</h1>
        {desc && <p className="mt-1 text-[13px] text-muted">{desc}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/* ---------- Form controls ---------- */
const ctl = 'h-9 w-full rounded-ui border border-line bg-surface px-3 text-[13px] text-fg placeholder:text-subtle transition-[border,box-shadow] outline-none focus:border-primary focus:ring-3 focus:ring-primary/15 disabled:opacity-60'
export function Input({ className, error, ...p }: InputHTMLAttributes<HTMLInputElement> & { error?: boolean }) {
  return <input {...p} className={cn(ctl, error && 'border-danger focus:border-danger focus:ring-danger/15', className)} />
}
export function Textarea({ className, ...p }: React.ComponentProps<'textarea'>) {
  return <textarea {...p} className={cn(ctl, 'h-auto min-h-20 resize-none py-2 leading-relaxed', className)} />
}
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={cn('relative', className)}>
      <select {...p} className={cn(ctl, 'cursor-pointer appearance-none pr-8')}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" />
    </div>
  )
}
export function Field({ label, hint, error, children, className, optional }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string; optional?: boolean }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-[12.5px] font-medium">
        {label}
        {optional && <span className="ml-1 font-normal text-subtle">(optional)</span>}
      </span>
      {children}
      {error ? <span className="text-xs text-danger">{error}</span> : hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  )
}
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary' : 'bg-line-strong')}
    >
      <span className={cn('absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform', checked && 'translate-x-4')} />
    </button>
  )
}
export function Checkbox({ checked, onChange, label, indeterminate }: { checked: boolean; onChange: (v: boolean) => void; label: string; indeterminate?: boolean }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className={cn(
        'grid size-4 shrink-0 cursor-pointer place-items-center rounded-[4px] border transition-colors',
        checked || indeterminate ? 'border-primary bg-primary text-white' : 'border-line-strong bg-surface hover:border-muted',
      )}
    >
      {indeterminate ? <span className="h-0.5 w-2 rounded bg-white" /> : checked && <Check className="size-3" strokeWidth={3} />}
    </button>
  )
}

/* ---------- Tabs ---------- */
export function Segmented<T extends string>({ value, onChange, options, size = 'md', className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; size?: 'sm' | 'md'; className?: string }) {
  return (
    <div role="tablist" className={cn('inline-flex rounded-ui bg-surface-2 p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] font-medium whitespace-nowrap transition-colors [&_svg]:size-3.5',
            size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
            value === o.value ? 'bg-surface text-fg shadow-[0_1px_2px_rgb(15_23_42/0.08)] dark:bg-surface-3' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="tabular text-[11px] text-subtle">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}
export function Tabs<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  return (
    <div role="tablist" className={cn('flex gap-5 overflow-x-auto border-b border-line', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            '-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 pt-1 pb-2.5 text-[13px] font-medium whitespace-nowrap transition-colors',
            value === o.value ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg',
          )}
        >
          {o.label}
          {o.count !== undefined && (
            <span className={cn('tabular rounded-full px-1.5 text-[11px]', value === o.value ? 'bg-primary-subtle text-primary' : 'bg-surface-2 text-muted')}>{o.count}</span>
          )}
        </button>
      ))}
    </div>
  )
}

/* ---------- Overlay primitives ---------- */
function useEsc(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
}
export function Modal({ open, onClose, title, desc, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: ReactNode; desc?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  useEsc(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-fade-in bg-overlay backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal
        className={cn(
          'relative flex max-h-[92vh] w-full animate-pop-in flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-pop sm:rounded-card',
          { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }[size],
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
            {desc && <p className="mt-0.5 text-xs text-muted">{desc}</p>}
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close dialog" className="-mt-1 -mr-2">
            <X />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line bg-surface-2/40 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
export function Drawer({ open, onClose, title, children, footer, width = 'max-w-xl', subtitle }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEsc(open, onClose)
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-overlay" onClick={onClose} />
      <aside role="dialog" aria-modal className={cn('absolute inset-y-0 right-0 flex w-full animate-slide-in flex-col border-l border-line bg-surface shadow-pop', width)}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold tracking-tight">{title}</div>
            {subtitle && <div className="mt-0.5 text-xs text-muted">{subtitle}</div>}
          </div>
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close panel" className="-mr-2">
            <X />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </aside>
    </div>,
    document.body,
  )
}
export function Confirm({ open, onClose, onConfirm, title, body, confirmLabel = 'Confirm', danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm()
              onClose()
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-muted">{body}</p>
    </Modal>
  )
}

/** Lightweight dropdown menu with outside-click dismissal. */
export function Menu({ trigger, children, align = 'right', width = 'w-56' }: { trigger: (o: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; width?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  useEsc(open, () => setOpen(false))
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div className={cn('absolute top-full z-40 mt-1.5 animate-pop-in rounded-card border border-line bg-surface p-1 shadow-pop', width, align === 'right' ? 'right-0' : 'left-0')}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
export function MenuItem({ icon, children, onClick, danger, active, hint }: { icon?: ReactNode; children: ReactNode; onClick?: () => void; danger?: boolean; active?: boolean; hint?: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-[13px] transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
        danger ? 'text-danger hover:bg-danger-subtle' : 'hover:bg-surface-2',
        active && 'bg-surface-2',
      )}
    >
      {icon && <span className={danger ? '' : 'text-muted'}>{icon}</span>}
      <span className="flex-1 truncate">{children}</span>
      {hint}
    </button>
  )
}

/* ---------- Avatar ---------- */
export function Avatar({ name, hue = 238, size = 'md', className }: { name: string; hue?: number; size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        { xs: 'size-5 text-[9px]', sm: 'size-7 text-[10.5px]', md: 'size-8 text-xs', lg: 'size-10 text-sm', xl: 'size-14 text-lg' }[size],
        className,
      )}
      style={{ background: `hsl(${hue} 70% 94%)`, color: `hsl(${hue} 45% 34%)` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  )
}

/* ---------- Product thumbnail ---------- */
export function ProductThumb({ p, size = 'md', className }: { p: Pick<Product, 'tint' | 'kind' | 'name'>; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const Icon = p.kind === 'shoe' ? Footprints : p.kind === 'bag' ? ShoppingBag : Shirt
  return (
    <div
      className={cn(
        'relative grid shrink-0 place-items-center overflow-hidden',
        { sm: 'size-8 rounded-md', md: 'size-10 rounded-lg', lg: 'size-14 rounded-lg', xl: 'aspect-square w-full rounded-lg' }[size],
        className,
      )}
      style={{ background: `linear-gradient(145deg, ${p.tint}22, ${p.tint}44)` }}
      aria-label={p.name}
      role="img"
    >
      <Icon className={cn({ sm: 'size-4', md: 'size-5', lg: 'size-6', xl: 'size-1/3' }[size])} style={{ color: p.tint }} strokeWidth={1.5} />
    </div>
  )
}

/* ---------- Data display ---------- */
export function Sparkline({ data, color = 'var(--c-primary)', className = 'h-8 w-24', fill = true }: { data: number[]; color?: string; className?: string; fill?: boolean }) {
  const max = Math.max(...data)
  const min = Math.min(...data)
  const pts = data.map((v, i) => [(i / (data.length - 1)) * 100, 28 - ((v - min) / (max - min || 1)) * 24])
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const id = `sg${Math.abs(data.reduce((a, b) => a + b, 0) | 0)}${color.length}`
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {fill && <path d={`${d} L100,30 L0,30 Z`} fill={`url(#${id})`} />}
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}
export function Trend({ value, invert, className }: { value: number; invert?: boolean; className?: string }) {
  const good = invert ? value < 0 : value >= 0
  return (
    <span className={cn('tabular inline-flex items-center gap-0.5 text-xs font-medium', good ? 'text-success' : 'text-danger', className)}>
      {value >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
      {Math.abs(value).toFixed(1)}%
    </span>
  )
}
export function Stat({ label, value, icon, trend, invert, foot, spark, tone }: { label: string; value: ReactNode; icon?: ReactNode; trend?: number; invert?: boolean; foot?: ReactNode; spark?: number[]; tone?: string }) {
  return (
    <Card className="group relative overflow-hidden p-4 transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        {icon && <span className="grid size-7 place-items-center rounded-md bg-surface-2 text-muted [&_svg]:size-3.5">{icon}</span>}
      </div>
      <div className="tabular mt-2.5 text-[22px] leading-7 font-semibold tracking-tight">{value}</div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted">
          {trend !== undefined && <Trend value={trend} invert={invert} />}
          {foot}
        </div>
        {spark && <Sparkline data={spark} color={tone} className="h-7 w-20" />}
      </div>
    </Card>
  )
}
export function Progress({ value, tone = 'bg-primary', className }: { value: number; tone?: string; className?: string }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-surface-2', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', tone)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}
export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-muted [&_svg]:size-5">{icon}</div>
      <div className="text-sm font-semibold">{title}</div>
      {body && <p className="mt-1 max-w-xs text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cn('skeleton', className)} />

export function Stepper({ steps, current, className }: { steps: string[]; current: number; className?: string }) {
  return (
    <ol className={cn('flex items-center gap-2 overflow-x-auto', className)}>
      {steps.map((s, i) => (
        <li key={s} className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              'tabular grid size-5 place-items-center rounded-full text-[10.5px] font-semibold transition-colors',
              i < current ? 'bg-primary text-white' : i === current ? 'bg-primary-subtle text-primary ring-1 ring-primary' : 'bg-surface-2 text-subtle',
            )}
          >
            {i < current ? <Check className="size-3" strokeWidth={3} /> : i + 1}
          </span>
          <span className={cn('text-xs font-medium', i === current ? 'text-fg' : 'text-muted')}>{s}</span>
          {i < steps.length - 1 && <span className={cn('h-px w-5', i < current ? 'bg-primary' : 'bg-line')} />}
        </li>
      ))}
    </ol>
  )
}

export const th = 'sticky top-0 z-10 h-9 bg-surface-2/80 px-3 text-left text-[11.5px] font-medium whitespace-nowrap text-muted backdrop-blur first:pl-5 last:pr-5'
export const td = 'h-12 px-3 text-[13px] whitespace-nowrap first:pl-5 last:pr-5'
export const tr = 'border-t border-line transition-colors hover:bg-surface-2/50'

export function SearchInput({ value, onChange, placeholder, className }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-8" aria-label={placeholder} />
    </div>
  )
}

/* ---------- Toaster ---------- */
export function Toaster() {
  const { toasts, setToasts } = useStore()
  return createPortal(
    <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto flex animate-pop-in items-start gap-3 rounded-card border border-line bg-surface p-3.5 shadow-pop">
          {t.tone === 'error' ? <XCircle className="mt-0.5 size-4 text-danger" /> : t.tone === 'info' ? <Info className="mt-0.5 size-4 text-info" /> : <CheckCircle2 className="mt-0.5 size-4 text-success" />}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">{t.title}</div>
            {t.body && <div className="mt-0.5 text-xs text-muted">{t.body}</div>}
          </div>
          <button className="cursor-pointer text-subtle hover:text-fg" aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}

export function DemoNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start gap-2 rounded-ui border border-dashed border-line-strong bg-surface-2/50 px-3 py-2 text-xs text-muted', className)}>
      <Info className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  )
}
