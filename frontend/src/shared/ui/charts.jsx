// Recharts helpers matching the design's chart styling.

/** Tooltip card used by every chart. */
export function ChartTooltip({ active, payload, label, format = String, names = {} }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-36 rounded-ui border-[1.5px] border-edge bg-surface px-3 py-2 text-xs shadow-pop">
      {label !== undefined && <div className="mb-1.5 font-medium">{label}</div>}
      {payload.map((point) => (
        <div
          key={String(point.dataKey ?? point.name)}
          className="flex items-center justify-between gap-4 py-0.5"
        >
          <span className="flex items-center gap-1.5 text-muted">
            <span className="size-2 rounded-sm" style={{ background: point.color }} />
            {names[String(point.dataKey)] ?? point.name}
          </span>
          <span className="tabular font-medium">{format(Number(point.value))}</span>
        </div>
      ))}
    </div>
  );
}

export function ChartLegend({ items }) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span
            className="h-0.5 w-3 rounded"
            style={{
              background: item.dashed
                ? `repeating-linear-gradient(90deg, ${item.color} 0 3px, transparent 3px 5px)`
                : item.color,
            }}
            aria-hidden="true"
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

/**
 * Wraps a chart in a figure with a text summary, so screen-reader users get the same
 * information the chart shows visually.
 */
export function ChartFigure({ summary, className, children }) {
  return (
    <figure className={className}>
      <div aria-hidden="true" className="size-full">
        {children}
      </div>
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
