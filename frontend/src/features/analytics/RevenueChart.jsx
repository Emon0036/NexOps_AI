import { useId, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AXIS, GRID } from '../../shared/lib/chartStyle.js';
import { formatBDT, formatBDTCompact, formatNumber } from '../../shared/lib/format.js';
import { Card, CardHeader } from '../../shared/ui/Card.jsx';
import { ChartFigure, ChartLegend, ChartTooltip } from '../../shared/ui/charts.jsx';
import { Segmented } from '../../shared/ui/Tabs.jsx';

/** Revenue (area, against previous period) or orders (bars) over the preview series. */
export function RevenueChart({ series, className, title = 'Revenue & orders' }) {
  const [metric, setMetric] = useState('revenue');
  const gradientId = useId();
  const revenue = series.reduce((sum, day) => sum + day.revenue, 0);
  const orders = series.reduce((sum, day) => sum + day.orders, 0);
  const best = series.reduce((top, day) => (day.revenue > top.revenue ? day : top), series[0]);
  const summary =
    metric === 'revenue'
      ? `Revenue over ${series.length} days: ${formatBDT(revenue)} in total, highest on ${best.date} at ${formatBDT(best.revenue)}.`
      : `Orders over ${series.length} days: ${formatNumber(orders)} in total.`;

  return (
    <Card className={className}>
      <CardHeader
        title={title}
        desc={`${formatBDT(revenue)} across ${formatNumber(orders)} orders · last ${series.length} days`}
        action={
          <Segmented
            label="Chart metric"
            value={metric}
            onChange={setMetric}
            size="sm"
            options={[
              { value: 'revenue', label: 'Revenue' },
              { value: 'orders', label: 'Orders' },
            ]}
          />
        }
      />
      <div className="px-5">
        <ChartLegend
          items={[
            { label: 'This period', color: 'var(--c-primary)' },
            ...(metric === 'revenue'
              ? [{ label: 'Previous period', color: 'var(--c-subtle)', dashed: true }]
              : []),
          ]}
        />
      </div>
      <ChartFigure summary={summary} className="h-[280px] px-2 pt-3 pb-2">
        <ResponsiveContainer>
          {metric === 'revenue' ? (
            <AreaChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="var(--c-primary)" stopOpacity={0.22} />
                  <stop offset="1" stopColor="var(--c-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="date" {...AXIS} minTickGap={24} />
              <YAxis {...AXIS} width={44} tickFormatter={formatBDTCompact} />
              <Tooltip
                content={
                  <ChartTooltip
                    format={formatBDT}
                    names={{ revenue: 'Revenue', previous: 'Previous' }}
                  />
                }
                cursor={{ stroke: 'var(--c-border-strong)' }}
              />
              <Area
                dataKey="previous"
                stroke="var(--c-subtle)"
                strokeDasharray="4 4"
                fill="none"
                strokeWidth={1.4}
                dot={false}
                isAnimationActive={false}
              />
              <Area
                dataKey="revenue"
                stroke="var(--c-primary)"
                fill={`url(#${gradientId})`}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--c-surface)' }}
                isAnimationActive={false}
              />
            </AreaChart>
          ) : (
            <BarChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
              <CartesianGrid {...GRID} />
              <XAxis dataKey="date" {...AXIS} minTickGap={24} />
              <YAxis {...AXIS} width={32} />
              <Tooltip
                content={<ChartTooltip names={{ orders: 'Orders' }} />}
                cursor={{ fill: 'var(--c-surface-2)' }}
              />
              <Bar
                dataKey="orders"
                fill="var(--c-primary)"
                radius={[4, 4, 0, 0]}
                maxBarSize={22}
                isAnimationActive={false}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </ChartFigure>
    </Card>
  );
}
