import type { ReactNode } from 'react'

export const chartColors = ['var(--c-primary)', '#22B8CF', '#F59E0B', '#16A34A', '#E1306C', '#94A3B8']
export const axis = { stroke: 'var(--c-subtle)', fontSize: 11, tickLine: false, axisLine: false } as const
export const grid = { stroke: 'var(--c-border)', strokeDasharray: '3 3', vertical: false } as const

type TP = { active?: boolean; payload?: { name?: string; value?: number; color?: string; dataKey?: string; payload?: Record<string, unknown> }[]; label?: ReactNode }
export function ChartTooltip({ active, payload, label, format = (v: number) => String(v), names = {} }: TP & { format?: (v: number, key?: string) => string; names?: Record<string, string> }) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-36 rounded-ui border border-line bg-surface px-3 py-2 text-xs shadow-pop">
      {label !== undefined && <div className="mb-1.5 font-medium">{label}</div>}
      {payload.map((p) => (
        <div key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="size-2 rounded-sm" style={{ background: p.color }} />
            {names[String(p.dataKey)] ?? p.name}
          </span>
          <span className="tabular font-medium">{format(Number(p.value), String(p.dataKey))}</span>
        </div>
      ))}
    </div>
  )
}
export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span className="h-0.5 w-3 rounded" style={{ background: i.dashed ? `repeating-linear-gradient(90deg, ${i.color} 0 3px, transparent 3px 5px)` : i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  )
}
