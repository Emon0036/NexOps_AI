import { useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Banknote, ShoppingCart, Clock, Receipt, MessagesSquare, Repeat, Sparkles, ArrowRight, Download, Plus, AlertTriangle, PackageX, ChevronRight, Lightbulb, RefreshCw } from 'lucide-react'
import { useStore, useLookup } from '../store'
import { Badge, Button, Card, CardHeader, OrderBadge, PageHeader, ProductThumb, Segmented, Stat, Avatar, AIBadge, td, th, tr, PayBadge } from '../components/ui'
import { ChartTooltip, Legend, axis, chartColors, grid } from '../components/charts'
import { ChannelIcon, channelLabel, type Channel } from '../components/brand'
import { revenueSeries, orderTotal, productStock } from '../data/mock'
import { fmtBDT, fmtBDTCompact, fmtNum, timeAgo, cn, sleep } from '../lib/utils'

type Range = 'today' | '7d' | '30d' | '90d'
const factor: Record<Range, number> = { today: 1 / 30, '7d': 7 / 30, '30d': 1, '90d': 2.86 }

export default function Overview() {
  const { orders, products, conversations, navigate, setCreateOrderOpen, toast } = useStore()
  const L = useLookup()
  const [range, setRange] = useState<Range>('30d')
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue')
  const [refreshing, setRefreshing] = useState(false)
  const [dismissed, setDismissed] = useState<string[]>([])

  const series = useMemo(() => (range === 'today' ? revenueSeries.slice(-1) : range === '7d' ? revenueSeries.slice(-7) : revenueSeries), [range])
  const f = factor[range]
  const totalRev = revenueSeries.reduce((a, d) => a + d.revenue, 0) * f
  const totalOrders = Math.round(revenueSeries.reduce((a, d) => a + d.orders, 0) * f)
  const pending = orders.filter((o) => o.status === 'pending').length
  const activeConv = conversations.filter((c) => c.status === 'open').length
  const spark = revenueSeries.slice(-14).map((d) => d.revenue)
  const hour = new Date().getHours()

  const channels = useMemo(() => {
    const m: Record<string, number> = {}
    orders.forEach((o) => (m[o.source] = (m[o.source] ?? 0) + orderTotal(o)))
    const sum = Object.values(m).reduce((a, b) => a + b, 0)
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k as Channel, name: channelLabel[k as Channel], value: v, pct: (v / sum) * 100 }))
  }, [orders])
  const statusData = useMemo(() => {
    const order = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'] as const
    return order.map((s) => ({ s, label: s[0].toUpperCase() + s.slice(1), n: orders.filter((o) => o.status === s).length }))
  }, [orders])
  const top = [...products].sort((a, b) => b.sold - a.sold).slice(0, 5)
  const alerts = products.flatMap((p) => p.variants.filter((v) => v.stock <= p.lowStockAt).map((v) => ({ p, v }))).sort((a, b) => a.v.stock - b.v.stock).slice(0, 5)

  const insights = [
    { id: 'i1', icon: <MessagesSquare />, title: 'Inquiries for Indigo Block-Print Kurti up 38% this week', evidence: '312 inquiries · 41 in last 24h · conversion 18%', cta: 'View Product', run: () => navigate('products', 'p1') },
    { id: 'i2', icon: <AlertTriangle />, title: 'Size L of Black Kurti is running low', evidence: '2 units left · avg 3.1 sold/day · ~1 day of cover', cta: 'Restock', run: () => navigate('inventory') },
    { id: 'i3', icon: <Clock />, title: `${pending} orders pending confirmation — higher than usual`, evidence: 'Typical: 1–2 at this hour · oldest is 3h old', cta: 'Review Orders', run: () => navigate('orders') },
    { id: 'i4', icon: <Receipt />, title: 'Cost per order on “Panjabi Festive” rose 26%', evidence: '৳212 → ৳268 over 7 days · CTR down 0.4pt', cta: 'Analyze Campaign', run: () => navigate('ads', 'cm2') },
    { id: 'i5', icon: <Lightbulb />, title: 'Good moment to post the Three-Piece offer', evidence: 'Your audience is most active 8–10 PM on Fridays', cta: 'Generate Post', run: () => navigate('marketing', 'create') },
  ].filter((i) => !dismissed.includes(i.id))

  return (
    <div>
      <PageHeader
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, Rafiq`}
        desc="Here’s what’s happening across Dhaka Threads. All figures are demo data."
        actions={
          <>
            <Segmented value={range} onChange={setRange} size="sm" options={[{ value: 'today', label: 'Today' }, { value: '7d', label: '7D' }, { value: '30d', label: '30D' }, { value: '90d', label: '90D' }]} />
            <Button size="sm" icon={<Download />} onClick={() => toast({ title: 'Overview exported', body: 'nexops-overview.csv prepared (demo).' })}>Export</Button>
            <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setCreateOrderOpen({})}>Create order</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Total Revenue" value={fmtBDTCompact(totalRev)} icon={<Banknote />} trend={12.4} foot="vs prev." spark={spark} />
        <Stat label="Total Orders" value={fmtNum(totalOrders)} icon={<ShoppingCart />} trend={8.1} foot="vs prev." spark={revenueSeries.slice(-14).map((d) => d.orders)} />
        <Stat label="Pending Orders" value={pending} icon={<Clock />} trend={33} invert foot="needs action" />
        <Stat label="Avg. Order Value" value={fmtBDT(totalRev / Math.max(1, totalOrders))} icon={<Receipt />} trend={3.9} foot="vs prev." />
        <Stat label="Active Conversations" value={activeConv} icon={<MessagesSquare />} trend={-6.2} invert foot="vs yesterday" />
        <Stat label="Returning Customers" value="42%" icon={<Repeat />} trend={4.6} foot="of buyers" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Revenue & orders"
            desc={`${fmtBDT(totalRev)} across ${fmtNum(totalOrders)} orders`}
            action={
              <>
                <Segmented value={metric} onChange={setMetric} size="sm" options={[{ value: 'revenue', label: 'Revenue' }, { value: 'orders', label: 'Orders' }]} />
                <Button variant="ghost" size="icon-sm" aria-label="Refresh chart" loading={refreshing} icon={!refreshing && <RefreshCw />} onClick={async () => { setRefreshing(true); await sleep(700); setRefreshing(false) }} />
              </>
            }
          />
          <div className="px-5"><Legend items={[{ label: 'This period', color: 'var(--c-primary)' }, ...(metric === 'revenue' ? [{ label: 'Previous period', color: 'var(--c-subtle)', dashed: true }] : [])]} /></div>
          <div className={cn('h-[280px] px-2 pt-3 pb-2 transition-opacity', refreshing && 'opacity-40')}>
            <ResponsiveContainer>
              {metric === 'revenue' ? (
                <AreaChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
                  <defs>
                    <linearGradient id="rev" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="var(--c-primary)" stopOpacity={0.22} />
                      <stop offset="1" stopColor="var(--c-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...grid} />
                  <XAxis dataKey="date" {...axis} minTickGap={24} />
                  <YAxis {...axis} width={44} tickFormatter={(v) => fmtBDTCompact(v)} />
                  <Tooltip content={<ChartTooltip format={fmtBDT} names={{ revenue: 'Revenue', prev: 'Previous' }} />} cursor={{ stroke: 'var(--c-border-strong)' }} />
                  <Area dataKey="prev" stroke="var(--c-subtle)" strokeDasharray="4 4" fill="none" strokeWidth={1.4} dot={false} />
                  <Area dataKey="revenue" stroke="var(--c-primary)" fill="url(#rev)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--c-surface)' }} />
                </AreaChart>
              ) : (
                <BarChart data={series} margin={{ left: 4, right: 12, top: 8 }}>
                  <CartesianGrid {...grid} />
                  <XAxis dataKey="date" {...axis} minTickGap={24} />
                  <YAxis {...axis} width={32} />
                  <Tooltip content={<ChartTooltip names={{ orders: 'Orders' }} />} cursor={{ fill: 'var(--c-surface-2)' }} />
                  <Bar dataKey="orders" fill="var(--c-primary)" radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </Card>

        {/* AI insights */}
        <Card className="relative flex flex-col overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary-subtle/70 to-transparent" />
          <CardHeader
            className="relative"
            icon={<Sparkles className="text-primary" />}
            title="AI Business Insights"
            desc="Suggestions based on your demo store activity"
            action={<AIBadge />}
          />
          <div className="relative flex-1 space-y-2 overflow-y-auto px-3 pb-3">
            {insights.map((i) => (
              <div key={i.id} className="group rounded-ui border border-line bg-surface p-3 transition-colors hover:border-line-strong">
                <div className="flex gap-2.5">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-primary-subtle text-primary [&_svg]:size-3.5">{i.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] leading-snug font-medium">{i.title}</div>
                    <div className="mt-1 text-[11.5px] text-muted"><span className="font-medium text-subtle">Evidence:</span> {i.evidence}</div>
                    <div className="mt-2 flex items-center gap-1.5">
                      <Button size="xs" variant="subtle" onClick={i.run}>{i.cta}<ArrowRight /></Button>
                      <Button size="xs" variant="ghost" onClick={() => setDismissed((d) => [...d, i.id])}>Dismiss</Button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {insights.length === 0 && <div className="py-10 text-center text-xs text-muted">You’re all caught up. New insights appear as activity changes.</div>}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader title="Sales by channel" desc="Share of order value" />
          <div className="flex items-center gap-5 px-5 pb-5">
            <div className="relative size-36 shrink-0">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={channels} dataKey="value" innerRadius={48} outerRadius={68} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>
                    {channels.map((c, i) => <Cell key={c.key} fill={chartColors[i]} />)}
                  </Pie>
                  <Tooltip content={<ChartTooltip format={fmtBDT} />} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div><div className="text-[11px] text-muted">Top</div><div className="text-sm font-semibold">{channels[0]?.name.split(' ')[0]}</div></div>
              </div>
            </div>
            <ul className="min-w-0 flex-1 space-y-2">
              {channels.map((c, i) => (
                <li key={c.key} className="flex items-center gap-2 text-[13px]">
                  <span className="size-2 rounded-sm" style={{ background: chartColors[i] }} />
                  <ChannelIcon channel={c.key} className="size-3.5" />
                  <span className="flex-1 truncate text-muted">{c.name}</span>
                  <span className="tabular font-medium">{c.pct.toFixed(0)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card>
          <CardHeader title="Order status" desc={`${orders.length} orders in period`} action={<Button size="xs" variant="ghost" onClick={() => navigate('orders')}>View all<ChevronRight /></Button>} />
          <div className="space-y-2.5 px-5 pb-5">
            {statusData.map((s) => (
              <button key={s.s} onClick={() => navigate('orders', `status:${s.s}`)} className="group flex w-full cursor-pointer items-center gap-3 text-left">
                <span className="w-20 text-xs text-muted group-hover:text-fg">{s.label}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <span className={cn('block h-full rounded-full', { pending: 'bg-warning', confirmed: 'bg-info', processing: 'bg-primary/70', shipped: 'bg-primary', delivered: 'bg-success', cancelled: 'bg-subtle', returned: 'bg-danger' }[s.s])} style={{ width: `${(s.n / orders.length) * 100}%` }} />
                </span>
                <span className="tabular w-6 text-right text-xs font-medium">{s.n}</span>
              </button>
            ))}
          </div>
        </Card>
        <Card className="md:col-span-2 xl:col-span-1">
          <CardHeader title="Top-selling products" desc="Units sold, all channels" action={<Button size="xs" variant="ghost" onClick={() => navigate('products')}>Catalog<ChevronRight /></Button>} />
          <ul className="px-2 pb-3">
            {top.map((p, i) => (
              <li key={p.id}>
                <button onClick={() => navigate('products', p.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-ui px-3 py-2 text-left hover:bg-surface-2">
                  <span className="tabular w-3 text-xs text-subtle">{i + 1}</span>
                  <ProductThumb p={p} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{p.name}</span>
                    <span className="block text-[11.5px] text-muted">{fmtBDT(p.discountPrice ?? p.price)} · {productStock(p)} in stock</span>
                  </span>
                  <span className="tabular text-[13px] font-medium">{p.sold}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden xl:col-span-2">
          <CardHeader title="Recent orders" desc="Latest activity across all channels" action={<Button size="xs" variant="ghost" onClick={() => navigate('orders')}>All orders<ChevronRight /></Button>} />
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Source</th><th className={th}>Payment</th><th className={th}>Status</th><th className={cn(th, 'text-right')}>Total</th></tr></thead>
              <tbody>
                {orders.slice(0, 6).map((o) => (
                  <tr key={o.id} className={cn(tr, 'cursor-pointer')} onClick={() => navigate('orders', o.id)}>
                    <td className={cn(td, 'font-medium')}>{o.id}<div className="text-[11px] font-normal text-muted">{timeAgo(o.date)} ago</div></td>
                    <td className={td}><div className="flex items-center gap-2"><Avatar name={L.customer(o.customerId).name} hue={L.customer(o.customerId).hue} size="xs" />{L.customer(o.customerId).name}</div></td>
                    <td className={td}><span className="flex items-center gap-1.5 text-muted"><ChannelIcon channel={o.source} className="size-3.5" />{channelLabel[o.source]}</span></td>
                    <td className={td}><PayBadge s={o.payment} /></td>
                    <td className={td}><OrderBadge s={o.status} /></td>
                    <td className={cn(td, 'tabular text-right font-medium')}>{fmtBDT(orderTotal(o))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <div className="grid gap-4">
          <Card>
            <CardHeader title="Inventory alerts" desc="Low or out-of-stock variants" action={<Badge tone="warning">{alerts.length}</Badge>} />
            <ul className="px-2 pb-3">
              {alerts.map(({ p, v }) => (
                <li key={v.id}>
                  <button onClick={() => navigate('inventory')} className="flex w-full cursor-pointer items-center gap-3 rounded-ui px-3 py-1.5 text-left hover:bg-surface-2">
                    <span className={cn('grid size-6 place-items-center rounded-md [&_svg]:size-3.5', v.stock === 0 ? 'bg-danger-subtle text-danger' : 'bg-warning-subtle text-warning')}>{v.stock === 0 ? <PackageX /> : <AlertTriangle />}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-[13px]">{p.name}</span><span className="block text-[11px] text-muted">{[v.color, v.size].filter(Boolean).join(' / ')}</span></span>
                    <span className={cn('tabular text-xs font-semibold', v.stock === 0 ? 'text-danger' : 'text-warning')}>{v.stock === 0 ? 'Out' : `${v.stock} left`}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Recent conversations" action={<Button size="xs" variant="ghost" onClick={() => navigate('inbox')}>Inbox<ChevronRight /></Button>} />
            <ul className="px-2 pb-3">
              {conversations.filter((c) => c.status === 'open').slice(0, 4).map((c) => {
                const cu = L.customer(c.customerId)
                return (
                  <li key={c.id}>
                    <button onClick={() => navigate('inbox', c.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-ui px-3 py-1.5 text-left hover:bg-surface-2">
                      <span className="relative"><Avatar name={cu.name} hue={cu.hue} size="sm" /><ChannelIcon channel={c.channel} className="absolute -right-0.5 -bottom-0.5 size-3.5 ring-2 ring-surface rounded-full" /></span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{cu.name}</span><span className="block truncate text-[11.5px] text-muted">{c.messages.at(-1)!.text}</span></span>
                      {c.unread > 0 && <span className="tabular grid size-4.5 place-items-center rounded-full bg-primary text-[10px] font-semibold text-white">{c.unread}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
