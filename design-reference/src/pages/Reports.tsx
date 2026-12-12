import { Fragment, useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Download, Banknote, ShoppingCart, Package, Users, Share2, Megaphone, Truck, Wallet, FileText, CalendarRange, MessagesSquare, ArrowRight } from 'lucide-react'
import { useStore } from '../store'
import { Button, Card, CardHeader, PageHeader, ProductThumb, Segmented, Select, Stat, Toggle, td, th, tr, Progress } from '../components/ui'
import { ChartTooltip, Legend, axis, chartColors, grid } from '../components/charts'
import { ChannelIcon, channelLabel, type Channel } from '../components/brand'
import { revenueSeries, orderTotal } from '../data/mock'
import { cn, fmtBDT, fmtBDTCompact, fmtNum } from '../lib/utils'

type Report = 'sales' | 'orders' | 'products' | 'customers' | 'channels' | 'marketing' | 'courier' | 'payments'
const reports: { id: Report; label: string; icon: React.ReactNode }[] = [
  { id: 'sales', label: 'Sales analytics', icon: <Banknote /> },
  { id: 'orders', label: 'Order analytics', icon: <ShoppingCart /> },
  { id: 'products', label: 'Product performance', icon: <Package /> },
  { id: 'customers', label: 'Customer analytics', icon: <Users /> },
  { id: 'channels', label: 'Channel performance', icon: <Share2 /> },
  { id: 'marketing', label: 'Marketing analytics', icon: <Megaphone /> },
  { id: 'courier', label: 'Courier performance', icon: <Truck /> },
  { id: 'payments', label: 'Payment reports', icon: <Wallet /> },
]

export function ReportsPage() {
  const { orders, products, toast } = useStore()
  const [r, setR] = useState<Report>('sales')
  const [range, setRange] = useState('30')
  const [compare, setCompare] = useState(true)
  const series = revenueSeries.slice(-Number(range))
  const byStatus = useMemo(() => ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'].map((s) => ({ name: s[0].toUpperCase() + s.slice(1), v: orders.filter((o) => o.status === s).length })), [orders])
  const byChannel = useMemo(() => {
    const m: Record<string, { orders: number; rev: number }> = {}
    orders.forEach((o) => { const x = (m[o.source] ??= { orders: 0, rev: 0 }); x.orders++; x.rev += orderTotal(o) })
    return Object.entries(m).map(([k, v]) => ({ k: k as Channel, name: channelLabel[k as Channel], ...v }))
  }, [orders])
  const byMethod = useMemo(() => {
    const m: Record<string, number> = {}
    orders.forEach((o) => (m[o.method] = (m[o.method] ?? 0) + orderTotal(o)))
    return Object.entries(m).map(([name, v]) => ({ name, v }))
  }, [orders])
  const meta = reports.find((x) => x.id === r)!

  return (
    <div>
      <PageHeader title="Reports" desc="Consistent analytics across every part of your business. Demo data." actions={<>
        <Select value={range} onChange={(e) => setRange(e.target.value)} className="w-36" aria-label="Date range"><option value="7">Last 7 days</option><option value="14">Last 14 days</option><option value="30">Last 30 days</option></Select>
        <label className="flex items-center gap-2 text-[13px] text-muted"><Toggle checked={compare} onChange={setCompare} label="Compare to previous period" />Compare</label>
        <Button size="sm" icon={<Download />} onClick={() => toast({ title: `${meta.label} exported`, body: 'CSV and PDF prepared (demo).' })}>Export</Button>
      </>} />
      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Reports">
          {reports.map((x) => (
            <button key={x.id} onClick={() => setR(x.id)} className={cn('flex shrink-0 cursor-pointer items-center gap-2.5 rounded-ui px-3 py-2 text-left text-[13px] [&_svg]:size-4', r === x.id ? 'bg-surface font-medium shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-line' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
              <span className={r === x.id ? 'text-primary' : 'text-subtle'}>{x.icon}</span>{x.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {r === 'sales' && (
            <>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Stat label="Gross sales" value={fmtBDTCompact(series.reduce((a, d) => a + d.revenue, 0))} trend={compare ? 12.4 : undefined} />
                <Stat label="Net sales" value={fmtBDTCompact(series.reduce((a, d) => a + d.revenue, 0) * 0.93)} trend={compare ? 10.9 : undefined} />
                <Stat label="Orders" value={fmtNum(series.reduce((a, d) => a + d.orders, 0))} trend={compare ? 8.1 : undefined} />
                <Stat label="Gross margin" value="46.8%" trend={compare ? 1.2 : undefined} />
              </div>
              <Card><CardHeader title="Revenue over time" action={<Legend items={[{ label: 'Current', color: 'var(--c-primary)' }, ...(compare ? [{ label: 'Previous', color: 'var(--c-subtle)', dashed: true }] : [])]} />} />
                <div className="h-72 px-2 pb-3"><ResponsiveContainer><AreaChart data={series} margin={{ left: 0, right: 12 }}><defs><linearGradient id="rg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--c-primary)" stopOpacity={0.2} /><stop offset="1" stopColor="var(--c-primary)" stopOpacity={0} /></linearGradient></defs><CartesianGrid {...grid} /><XAxis dataKey="date" {...axis} minTickGap={24} /><YAxis {...axis} width={44} tickFormatter={fmtBDTCompact} /><Tooltip content={<ChartTooltip format={fmtBDT} names={{ revenue: 'Current', prev: 'Previous' }} />} />{compare && <Area dataKey="prev" stroke="var(--c-subtle)" strokeDasharray="4 4" fill="none" />}<Area dataKey="revenue" stroke="var(--c-primary)" strokeWidth={2} fill="url(#rg)" /></AreaChart></ResponsiveContainer></div>
              </Card>
              <DataTable cols={['Date', 'Orders', 'Revenue', 'AOV']} rows={[...series].reverse().slice(0, 8).map((d) => [d.date, fmtNum(d.orders), fmtBDT(d.revenue), fmtBDT(d.revenue / d.orders)])} />
            </>
          )}
          {r === 'orders' && (
            <>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Stat label="Total orders" value={orders.length} trend={compare ? 8.1 : undefined} />
                <Stat label="Fulfillment rate" value="91%" trend={compare ? 2.3 : undefined} />
                <Stat label="Cancellation rate" value={`${Math.round((byStatus[5].v / orders.length) * 100)}%`} trend={compare ? -1.4 : undefined} invert />
                <Stat label="Avg. time to ship" value="19h" trend={compare ? -6.0 : undefined} invert />
              </div>
              <Card><CardHeader title="Orders by status" /><div className="h-64 px-2 pb-3"><ResponsiveContainer><BarChart data={byStatus} margin={{ left: -12, right: 12 }}><CartesianGrid {...grid} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} /><Tooltip content={<ChartTooltip names={{ v: 'Orders' }} />} cursor={{ fill: 'var(--c-surface-2)' }} /><Bar dataKey="v" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={36} /></BarChart></ResponsiveContainer></div></Card>
            </>
          )}
          {r === 'products' && (
            <Card className="overflow-hidden"><CardHeader title="Product performance" desc="Units, revenue and conversion from inquiries" />
              <table className="w-full"><thead><tr><th className={th}>Product</th><th className={cn(th, 'text-right')}>Units sold</th><th className={cn(th, 'text-right')}>Revenue</th><th className={cn(th, 'text-right')}>Inquiries</th><th className={th}>Inquiry → order</th></tr></thead>
                <tbody>{[...products].sort((a, b) => b.sold * b.price - a.sold * a.price).map((p) => { const conv = Math.min(100, (p.sold / (p.inquiries * 2.5)) * 100); return (
                  <tr key={p.id} className={tr}><td className={td}><div className="flex items-center gap-2.5"><ProductThumb p={p} size="sm" /><span className="font-medium">{p.name}</span></div></td><td className={cn(td, 'tabular text-right')}>{p.sold}</td><td className={cn(td, 'tabular text-right font-medium')}>{fmtBDT(p.sold * (p.discountPrice ?? p.price))}</td><td className={cn(td, 'tabular text-right text-muted')}>{p.inquiries}</td><td className={td}><div className="flex items-center gap-2"><Progress value={conv} className="w-24" tone={conv < 25 ? 'bg-warning' : 'bg-primary'} /><span className="tabular text-xs text-muted">{conv.toFixed(0)}%</span></div></td></tr>) })}</tbody></table>
            </Card>
          )}
          {r === 'customers' && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Card><CardHeader title="New vs returning" /><div className="h-64 px-2 pb-3"><ResponsiveContainer><BarChart data={['W1', 'W2', 'W3', 'W4'].map((w, i) => ({ w, n: [22, 26, 19, 31][i], r: [14, 18, 21, 24][i] }))} margin={{ left: -12, right: 12 }}><CartesianGrid {...grid} /><XAxis dataKey="w" {...axis} /><YAxis {...axis} /><Tooltip content={<ChartTooltip names={{ n: 'New', r: 'Returning' }} />} cursor={{ fill: 'var(--c-surface-2)' }} /><Bar dataKey="n" stackId="a" fill="var(--c-border-strong)" maxBarSize={36} /><Bar dataKey="r" stackId="a" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={36} /></BarChart></ResponsiveContainer></div></Card>
              <Card><CardHeader title="Customers by city" /><div className="space-y-2.5 px-5 pb-5">{[['Dhaka', 58], ['Chattogram', 14], ['Gazipur', 8], ['Sylhet', 6], ['Narayanganj', 5], ['Other', 9]].map(([c, v]) => <div key={c as string} className="flex items-center gap-3 text-[13px]"><span className="w-24 text-muted">{c}</span><Progress value={(v as number) * 1.5} className="flex-1" /><span className="tabular w-10 text-right font-medium">{v}%</span></div>)}</div></Card>
            </div>
          )}
          {r === 'channels' && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Card><CardHeader title="Revenue by channel" /><div className="flex items-center gap-4 px-5 pb-5"><div className="size-44"><ResponsiveContainer><PieChart><Pie data={byChannel} dataKey="rev" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="none">{byChannel.map((c, i) => <Cell key={c.k} fill={chartColors[i]} />)}</Pie><Tooltip content={<ChartTooltip format={fmtBDT} />} /></PieChart></ResponsiveContainer></div><ul className="flex-1 space-y-2">{byChannel.map((c, i) => <li key={c.k} className="flex items-center gap-2 text-[13px]"><span className="size-2 rounded-sm" style={{ background: chartColors[i] }} /><ChannelIcon channel={c.k} className="size-3.5" /><span className="flex-1 text-muted">{c.name}</span><span className="tabular font-medium">{fmtBDTCompact(c.rev)}</span></li>)}</ul></div></Card>
              <DataTable cols={['Channel', 'Orders', 'Revenue', 'AOV']} rows={byChannel.map((c) => [c.name, String(c.orders), fmtBDT(c.rev), fmtBDT(c.rev / c.orders)])} />
            </div>
          )}
          {r === 'marketing' && (
            <Card><CardHeader title="Post performance" desc="Reach and engagement by post (demo)" /><div className="h-72 px-2 pb-3"><ResponsiveContainer><BarChart data={['Kurti restock', 'Panjabi lookbook', 'Jamdani story', 'Tee combo', 'Linen drop'].map((n, i) => ({ n, reach: [18200, 14100, 22600, 9800, 11900][i], eng: [1420, 980, 2210, 640, 870][i] }))} margin={{ left: 0, right: 12 }}><CartesianGrid {...grid} /><XAxis dataKey="n" {...axis} /><YAxis {...axis} width={44} /><Tooltip content={<ChartTooltip names={{ reach: 'Reach', eng: 'Engagements' }} />} cursor={{ fill: 'var(--c-surface-2)' }} /><Bar dataKey="reach" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={28} /><Bar dataKey="eng" fill="#22B8CF" radius={[4, 4, 0, 0]} maxBarSize={28} /></BarChart></ResponsiveContainer></div></Card>
          )}
          {r === 'courier' && (
            <DataTable cols={['Courier', 'Parcels', 'Delivered', 'Avg. days', 'Return rate', 'COD pending']} rows={[['Steadfast', '186', '94%', '1.8', '4.1%', '৳62,400'], ['Pathao', '142', '92%', '1.2', '5.6%', '৳41,250'], ['REDX', '—', '—', '—', '—', 'Not connected']]} />
          )}
          {r === 'payments' && (
            <div className="grid gap-4 xl:grid-cols-2">
              <Card><CardHeader title="Collected by method" /><div className="h-64 px-2 pb-3"><ResponsiveContainer><BarChart data={byMethod} margin={{ left: 0, right: 12 }}><CartesianGrid {...grid} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} width={44} tickFormatter={fmtBDTCompact} /><Tooltip content={<ChartTooltip format={fmtBDT} names={{ v: 'Amount' }} />} cursor={{ fill: 'var(--c-surface-2)' }} /><Bar dataKey="v" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={40} /></BarChart></ResponsiveContainer></div></Card>
              <DataTable cols={['Status', 'Orders', 'Amount']} rows={(['paid', 'cod', 'pending', 'failed', 'refunded'] as const).map((s) => [s === 'cod' ? 'COD due' : s[0].toUpperCase() + s.slice(1), String(orders.filter((o) => o.payment === s).length), fmtBDT(orders.filter((o) => o.payment === s).reduce((a, o) => a + orderTotal(o), 0))])} />
            </div>
          )}
          <p className="flex items-center gap-1.5 text-[11.5px] text-subtle"><CalendarRange className="size-3.5" />Reporting period: last {range} days{compare ? ' vs previous period' : ''} · <FileText className="size-3.5" />Schedule weekly email reports in Settings</p>
        </div>
      </div>
    </div>
  )
}

function DataTable({ cols, rows }: { cols: string[]; rows: string[][] }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto"><table className="w-full"><thead><tr>{cols.map((c, i) => <th key={c} className={cn(th, i > 0 && 'text-right')}>{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className={tr}>{r.map((c, j) => <td key={j} className={cn(td, j > 0 ? 'tabular text-right' : 'font-medium')}>{c}</td>)}</tr>)}</tbody></table></div>
    </Card>
  )
}

export function AnalyticsPage() {
  const { navigate } = useStore()
  const [period, setPeriod] = useState<'7d' | '30d'>('30d')
  const funnel = [['Post reach', 186400], ['Engaged', 14820], ['Conversations', 2140], ['Orders', 412], ['Delivered', 375]] as const
  const hours = ['10a', '12p', '2p', '4p', '6p', '8p', '10p']
  const daysW = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
  return (
    <div>
      <PageHeader title="Analytics" desc="How social attention turns into conversations and orders." actions={<><Segmented value={period} onChange={setPeriod} size="sm" options={[{ value: '7d', label: '7D' }, { value: '30d', label: '30D' }]} /><Button size="sm" onClick={() => navigate('reports')}>Full reports<ArrowRight /></Button></>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Reach" value="186K" trend={14.2} spark={[3, 4, 3.5, 5, 4.8, 6, 6.4]} />
        <Stat label="Conversations" value="2,140" trend={9.6} spark={[2, 2.4, 2.2, 2.8, 3, 2.9, 3.4]} />
        <Stat label="Conversation → order" value="19.3%" trend={1.8} />
        <Stat label="Avg. first response" value="11m" trend={-12.0} invert />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Social commerce funnel" icon={<MessagesSquare />} desc="Demo data" />
          <div className="space-y-2.5 px-5 pb-5">
            {funnel.map(([l, v], i) => (
              <div key={l}>
                <div className="mb-1 flex justify-between text-[13px]"><span>{l}</span><span className="tabular font-medium">{fmtNum(v)}{i > 0 && <span className="ml-2 text-xs font-normal text-muted">{((v / funnel[i - 1][1]) * 100).toFixed(1)}%</span>}</span></div>
                <div className="h-6 overflow-hidden rounded-md bg-surface-2"><div className="h-full rounded-md bg-primary transition-[width] duration-700" style={{ width: `${Math.max(4, Math.log10(v) / Math.log10(funnel[0][1]) * 100 - i * 8)}%`, opacity: 1 - i * 0.14 }} /></div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="When customers message you" desc="Conversation volume by day and hour" />
          <div className="overflow-x-auto px-5 pb-5">
            <div className="grid min-w-[380px] grid-cols-[40px_repeat(7,1fr)] gap-1 text-[10.5px] text-muted">
              <span />{hours.map((h) => <span key={h} className="text-center">{h}</span>)}
              {daysW.map((d, di) => (
                <Fragment key={d}>
                  <span className="self-center">{d}</span>
                  {hours.map((h, hi) => { const v = Math.max(0.08, Math.min(1, (hi / 6) * 0.8 + (di === 6 || di === 0 ? 0.25 : 0) + Math.sin(di + hi) * 0.12)); return <span key={d + h} title={`${d} ${h}: ${Math.round(v * 60)} chats`} className="aspect-[1.6] rounded" style={{ background: `color-mix(in oklab, var(--c-primary) ${Math.round(v * 100)}%, var(--c-surface-2))` }} /> })}
                </Fragment>
              ))}
            </div>
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="Response time vs conversion" desc="Faster replies convert more (demo)" />
          <div className="h-60 px-2 pb-3"><ResponsiveContainer><LineChart data={['<5m', '5–15m', '15–30m', '30–60m', '1–3h', '>3h'].map((b, i) => ({ b, c: [31, 26, 19, 14, 9, 5][i] }))} margin={{ left: -8, right: 12 }}><CartesianGrid {...grid} /><XAxis dataKey="b" {...axis} /><YAxis {...axis} unit="%" /><Tooltip content={<ChartTooltip format={(v) => `${v}%`} names={{ c: 'Conversion' }} />} /><Line dataKey="c" stroke="var(--c-primary)" strokeWidth={2} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div>
        </Card>
      </div>
    </div>
  )
}
