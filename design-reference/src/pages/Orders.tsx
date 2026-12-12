import { useEffect, useMemo, useState } from 'react'
import {
  Plus, Download, ChevronDown, Truck, MapPin, Phone, StickyNote, Printer, Copy, ShoppingCart, Search, Check, Minus, UserPlus, Wallet,
  CircleCheck, AlertTriangle, Banknote, CreditCard, PackageCheck, ArrowRight, Calendar, X,
} from 'lucide-react'
import { useStore, useLookup } from '../store'
import {
  Avatar, Badge, Button, Card, Checkbox, Drawer, Field, Input, Menu, MenuItem, Modal, OrderBadge, PageHeader, PayBadge, ProductThumb,
  Select, Stepper, Tabs, Textarea, td, th, tr, EmptyState, Confirm, cap, DemoNote,
} from '../components/ui'
import { ChannelIcon, channelLabel } from '../components/brand'
import { memberName, orderTotal, productPrice, type Courier, type Order, type OrderStatus, type PaymentMethod } from '../data/mock'
import { cn, fmtBDT, fmtDate, timeAgo, sleep, NOW } from '../lib/utils'

const statuses: OrderStatus[] = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned']
const nextStatus: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  pending: { to: 'confirmed', label: 'Confirm order' },
  confirmed: { to: 'processing', label: 'Start processing' },
  processing: { to: 'shipped', label: 'Mark shipped' },
  shipped: { to: 'delivered', label: 'Mark delivered' },
}

export default function OrdersPage() {
  const { orders, param, navigate, setCreateOrderOpen, updateOrder, toast } = useStore()
  const L = useLookup()
  const [filter, setFilter] = useState<'all' | OrderStatus>('all')
  const [q, setQ] = useState('')
  const [days, setDays] = useState('all')
  const [sel, setSel] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const openId = param && !param.startsWith('status:') ? param : undefined

  useEffect(() => {
    if (param?.startsWith('status:')) setFilter(param.slice(7) as OrderStatus)
  }, [param])

  const filtered = useMemo(() => {
    const s = q.toLowerCase()
    const cutoff = days === 'all' ? 0 : NOW.getTime() - Number(days) * 864e5
    return orders.filter((o) => {
      if (filter !== 'all' && o.status !== filter) return false
      if (cutoff && new Date(o.date).getTime() < cutoff) return false
      if (!s) return true
      const c = L.customer(o.customerId)
      return o.id.toLowerCase().includes(s) || c.name.toLowerCase().includes(s) || o.items.some((i) => L.product(i.productId).name.toLowerCase().includes(s))
    })
  }, [orders, filter, q, days, L])
  const per = 12
  const pageRows = filtered.slice(page * per, page * per + per)
  useEffect(() => setPage(0), [filter, q, days])

  const allSel = pageRows.length > 0 && pageRows.every((o) => sel.includes(o.id))
  const bulk = (to: OrderStatus) => {
    sel.forEach((id) => updateOrder(id, { status: to }, cap(to)))
    toast({ title: `${sel.length} orders marked ${to}` })
    setSel([])
  }

  return (
    <div>
      <PageHeader
        title="Orders"
        desc="Every order from Messenger, Instagram, your website and manual entry — in one place."
        actions={
          <>
            <Button size="sm" icon={<Download />} onClick={() => toast({ title: `Exported ${filtered.length} orders`, body: 'orders.csv prepared (demo).' })}>Export</Button>
            <Button size="sm" variant="primary" icon={<Plus />} onClick={() => setCreateOrderOpen({})}>Create order</Button>
          </>
        }
      />
      <Card className="overflow-hidden">
        <Tabs
          className="px-5 pt-2"
          value={filter}
          onChange={setFilter}
          options={[{ value: 'all' as const, label: 'All', count: orders.length }, ...statuses.map((s) => ({ value: s, label: cap(s), count: orders.filter((o) => o.status === s).length }))]}
        />
        <div className="flex flex-wrap items-center gap-2 px-5 py-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order ID, customer, product" className="pl-8" aria-label="Search orders" />
          </div>
          <Select value={days} onChange={(e) => setDays(e.target.value)} className="w-40" aria-label="Date range">
            <option value="all">All time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
          </Select>
          <span className="flex-1" />
          {sel.length > 0 && (
            <div className="flex animate-fade-in items-center gap-2 rounded-ui bg-primary-subtle py-1 pr-1 pl-3 text-[13px] text-primary">
              <span className="font-medium">{sel.length} selected</span>
              <Menu trigger={({ toggle }) => <Button size="xs" variant="primary" onClick={toggle}>Bulk actions<ChevronDown /></Button>}>
                {(close) => (
                  <>
                    <MenuItem icon={<CircleCheck />} onClick={() => { bulk('confirmed'); close() }}>Mark confirmed</MenuItem>
                    <MenuItem icon={<PackageCheck />} onClick={() => { bulk('processing'); close() }}>Mark processing</MenuItem>
                    <MenuItem icon={<Truck />} onClick={() => { close(); navigate('deliveries', `book:${sel.join(',')}`) }}>Book courier</MenuItem>
                    <MenuItem icon={<Printer />} onClick={() => { close(); toast({ title: 'Invoices ready to print (demo)' }) }}>Print invoices</MenuItem>
                    <div className="my-1 h-px bg-line" />
                    <MenuItem icon={<X />} danger onClick={() => { close(); setConfirmCancel(true) }}>Cancel orders</MenuItem>
                  </>
                )}
              </Menu>
              <Button size="icon-sm" variant="ghost" aria-label="Clear selection" onClick={() => setSel([])} className="!size-6"><X /></Button>
            </div>
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden max-h-[calc(100vh-330px)] min-h-[300px] overflow-auto md:block">
          <table className="w-full">
            <thead>
              <tr>
                <th className={cn(th, 'w-10')}><Checkbox label="Select all" checked={allSel} indeterminate={!allSel && pageRows.some((o) => sel.includes(o.id))} onChange={(v) => setSel(v ? [...new Set([...sel, ...pageRows.map((o) => o.id)])] : sel.filter((id) => !pageRows.some((o) => o.id === id)))} /></th>
                <th className={th}>Order</th><th className={th}>Customer</th><th className={th}>Source</th><th className={th}>Products</th>
                <th className={cn(th, 'text-right')}>Total</th><th className={th}>Payment</th><th className={th}>Fulfillment</th><th className={th}>Assigned</th><th className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((o) => {
                const c = L.customer(o.customerId)
                const p0 = L.product(o.items[0].productId)
                return (
                  <tr key={o.id} className={cn(tr, 'cursor-pointer', sel.includes(o.id) && 'bg-primary-subtle/40')} onClick={() => navigate('orders', o.id)}>
                    <td className={td}><Checkbox label={`Select ${o.id}`} checked={sel.includes(o.id)} onChange={(v) => setSel(v ? [...sel, o.id] : sel.filter((x) => x !== o.id))} /></td>
                    <td className={td}><div className="font-medium">{o.id}</div><div className="text-[11px] text-muted">{fmtDate(o.date, true)}</div></td>
                    <td className={td}><div className="flex items-center gap-2"><Avatar name={c.name} hue={c.hue} size="xs" /><span>{c.name}</span></div></td>
                    <td className={td}><span className="flex items-center gap-1.5 text-muted"><ChannelIcon channel={o.source} className="size-3.5" />{channelLabel[o.source]}</span></td>
                    <td className={td}><div className="flex items-center gap-2"><ProductThumb p={p0} size="sm" className="!size-7" /><span className="max-w-44 truncate">{p0.name}</span>{o.items.length > 1 && <Badge>+{o.items.length - 1}</Badge>}</div></td>
                    <td className={cn(td, 'tabular text-right font-medium')}>{fmtBDT(orderTotal(o))}</td>
                    <td className={td}><PayBadge s={o.payment} /><div className="mt-0.5 text-[11px] text-muted">{o.method}</div></td>
                    <td className={td}><OrderBadge s={o.status} /></td>
                    <td className={td}><span className="text-muted">{memberName(o.assignee).split(' ')[0]}</span></td>
                    <td className={td} onClick={(e) => e.stopPropagation()}>
                      <Menu trigger={({ toggle }) => <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${o.id}`} onClick={toggle}><ChevronDown /></Button>}>
                        {(close) => (
                          <>
                            <MenuItem onClick={() => { close(); navigate('orders', o.id) }}>View details</MenuItem>
                            {nextStatus[o.status] && <MenuItem onClick={() => { const n = nextStatus[o.status]!; updateOrder(o.id, { status: n.to }, cap(n.to)); toast({ title: `${o.id} → ${cap(n.to)}` }); close() }}>{nextStatus[o.status]!.label}</MenuItem>}
                            <MenuItem onClick={() => { close(); navigate('deliveries', `book:${o.id}`) }}>Book courier</MenuItem>
                          </>
                        )}
                      </Menu>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState icon={<ShoppingCart />} title="No orders match" body="Adjust filters or create a new order." action={<Button size="sm" onClick={() => { setFilter('all'); setQ(''); setDays('all') }}>Clear filters</Button>} />}
        </div>

        {/* Mobile cards */}
        <ul className="divide-y divide-line border-t border-line md:hidden">
          {pageRows.map((o) => {
            const c = L.customer(o.customerId)
            return (
              <li key={o.id}>
                <button onClick={() => navigate('orders', o.id)} className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left">
                  <Avatar name={c.name} hue={c.hue} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between"><span className="text-[13px] font-medium">{c.name}</span><span className="tabular text-[13px] font-semibold">{fmtBDT(orderTotal(o))}</span></span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted"><ChannelIcon channel={o.source} className="size-3" />{o.id} · {timeAgo(o.date)}</span>
                    <span className="mt-1.5 flex gap-1.5"><OrderBadge s={o.status} /><PayBadge s={o.payment} /></span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        <div className="flex items-center justify-between border-t border-line px-5 py-2.5 text-xs text-muted">
          <span>Showing {filtered.length ? page * per + 1 : 0}–{Math.min(filtered.length, page * per + per)} of {filtered.length}</span>
          <div className="flex gap-1.5">
            <Button size="xs" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="xs" disabled={(page + 1) * per >= filtered.length} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </Card>

      <OrderDrawer id={openId} onClose={() => navigate('orders')} />
      <Confirm open={confirmCancel} onClose={() => setConfirmCancel(false)} danger title={`Cancel ${sel.length} orders?`} body="Customers won’t be notified automatically in this prototype. Reserved stock will be released." confirmLabel="Cancel orders" onConfirm={() => bulk('cancelled')} />
    </div>
  )
}

export function OrderDrawer({ id, onClose }: { id?: string; onClose: () => void }) {
  const { orders, updateOrder, toast, navigate, members } = useStore()
  const L = useLookup()
  const o = orders.find((x) => x.id === id)
  const [note, setNote] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  if (!o) return null
  const c = L.customer(o.customerId)
  const sub = o.items.reduce((a, i) => a + i.price * i.qty, 0)
  const n = nextStatus[o.status]
  return (
    <Drawer
      open
      onClose={onClose}
      width="max-w-2xl"
      title={<span className="flex items-center gap-2">{o.id}<OrderBadge s={o.status} /><PayBadge s={o.payment} /></span>}
      subtitle={<span className="flex items-center gap-1.5"><ChannelIcon channel={o.source} className="size-3" />{channelLabel[o.source]} · placed {fmtDate(o.date, true)}</span>}
      footer={
        <>
          {!['cancelled', 'delivered', 'returned'].includes(o.status) && <Button variant="ghost" className="mr-auto text-danger" onClick={() => setConfirmCancel(true)}>Cancel order</Button>}
          <Select value={o.status} onChange={(e) => { updateOrder(o.id, { status: e.target.value as OrderStatus }, cap(e.target.value)); toast({ title: `Status changed to ${e.target.value}` }) }} className="w-40" aria-label="Change status">
            {statuses.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
          </Select>
          {o.status === 'processing' || o.status === 'confirmed' ? (
            <Button variant="primary" icon={<Truck />} onClick={() => { onClose(); navigate('deliveries', `book:${o.id}`) }}>Book courier</Button>
          ) : n ? (
            <Button variant="primary" icon={<Check />} onClick={() => { updateOrder(o.id, { status: n.to }, cap(n.to)); toast({ title: `${o.id} → ${cap(n.to)}` }) }}>{n.label}</Button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-px bg-line sm:grid-cols-2">
        <div className="bg-surface p-5">
          <div className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Customer</div>
          <button onClick={() => { onClose(); navigate('customers', c.id) }} className="flex cursor-pointer items-center gap-2.5 text-left hover:underline"><Avatar name={c.name} hue={c.hue} /><span><span className="block text-[13px] font-medium">{c.name}</span><span className="block text-xs text-muted">{c.status === 'vip' ? 'VIP · ' : ''}{orders.filter((x) => x.customerId === c.id).length} orders</span></span></button>
          <div className="mt-3 space-y-1 text-[13px] text-muted"><div className="flex gap-2"><Phone className="mt-0.5 size-3.5" />{c.phone}</div><div className="flex gap-2"><MapPin className="mt-0.5 size-3.5 shrink-0" />{o.address}</div></div>
        </div>
        <div className="bg-surface p-5">
          <div className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Payment & delivery</div>
          <dl className="space-y-1.5 text-[13px]">
            <div className="flex justify-between"><dt className="text-muted">Method</dt><dd className="font-medium">{o.method}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Status</dt><dd><PayBadge s={o.payment} /></dd></div>
            <div className="flex justify-between"><dt className="text-muted">Courier</dt><dd className="font-medium">{o.courier ?? '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Tracking</dt><dd className="flex items-center gap-1 font-mono text-xs">{o.tracking ?? '—'}{o.tracking && <button aria-label="Copy tracking" className="cursor-pointer text-subtle hover:text-fg" onClick={() => toast({ title: 'Tracking ID copied' })}><Copy className="size-3" /></button>}</dd></div>
            <div className="flex items-center justify-between"><dt className="text-muted">Assigned</dt><dd>
              <Select value={o.assignee} onChange={(e) => updateOrder(o.id, { assignee: e.target.value })} className="w-36 [&_select]:h-7 [&_select]:text-xs" aria-label="Assign employee">
                {members.filter((m) => m.status === 'active').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </Select>
            </dd></div>
          </dl>
        </div>
      </div>
      <div className="border-t border-line p-5">
        <div className="mb-3 text-[11px] font-medium tracking-wide text-subtle uppercase">Items</div>
        <ul className="space-y-3">
          {o.items.map((i, k) => {
            const p = L.product(i.productId)
            return (
              <li key={k} className="flex items-center gap-3">
                <ProductThumb p={p} />
                <div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-xs text-muted">{i.variant} · {p.sku}</div></div>
                <div className="tabular text-xs text-muted">{i.qty} × {fmtBDT(i.price)}</div>
                <div className="tabular w-20 text-right text-[13px] font-medium">{fmtBDT(i.qty * i.price)}</div>
              </li>
            )
          })}
        </ul>
        <dl className="tabular mt-4 space-y-1.5 border-t border-dashed border-line pt-3 text-[13px]">
          <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd>{fmtBDT(sub)}</dd></div>
          <div className="flex justify-between text-muted"><dt>Discount</dt><dd>{o.discount ? `−${fmtBDT(o.discount)}` : '—'}</dd></div>
          <div className="flex justify-between text-muted"><dt>Delivery charge</dt><dd>{fmtBDT(o.delivery)}</dd></div>
          <div className="flex justify-between pt-1 text-sm font-semibold"><dt>Total</dt><dd>{fmtBDT(orderTotal(o))}</dd></div>
          {o.payment === 'cod' && <div className="flex justify-between text-xs text-info"><dt>To collect on delivery</dt><dd>{fmtBDT(orderTotal(o))}</dd></div>}
        </dl>
      </div>
      <div className="grid gap-px border-t border-line bg-line sm:grid-cols-2">
        <div className="bg-surface p-5">
          <div className="mb-3 text-[11px] font-medium tracking-wide text-subtle uppercase">Timeline</div>
          <ol className="relative space-y-3 border-l border-line pl-4">
            {[...o.timeline].reverse().map((t, i) => (
              <li key={i} className="relative">
                <span className={cn('absolute top-1 -left-[21px] size-2.5 rounded-full ring-4 ring-surface', i === 0 ? 'bg-primary' : 'bg-line-strong')} />
                <div className="text-[13px] font-medium">{t.status}</div>
                <div className="text-[11px] text-muted">{fmtDate(t.at, true)}{t.by ? ` · ${t.by}` : ''}</div>
              </li>
            ))}
          </ol>
        </div>
        <div className="bg-surface p-5">
          <div className="mb-3 text-[11px] font-medium tracking-wide text-subtle uppercase">Internal notes</div>
          <div className="space-y-2">
            {o.notes.map((n, i) => <div key={i} className="rounded-ui bg-warning-subtle/60 px-2.5 py-2 text-xs"><div>{n.text}</div><div className="mt-1 text-[11px] text-muted">{n.by} · {timeAgo(n.at)} ago</div></div>)}
            {o.notes.length === 0 && <p className="text-xs text-muted">No notes on this order.</p>}
          </div>
          <div className="mt-2 flex gap-1.5">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" aria-label="New note" className="h-8" />
            <Button size="sm" icon={<StickyNote />} disabled={!note.trim()} onClick={() => { updateOrder(o.id, { notes: [...o.notes, { by: 'Rafiq Islam', text: note, at: new Date().toISOString() }] }); setNote('') }}>Add</Button>
          </div>
        </div>
      </div>
      <Confirm open={confirmCancel} onClose={() => setConfirmCancel(false)} danger title={`Cancel ${o.id}?`} body="Reserved stock will be released back to inventory. This can be undone by changing the status." confirmLabel="Cancel order" onConfirm={() => { updateOrder(o.id, { status: 'cancelled' }, 'Cancelled'); toast({ title: `${o.id} cancelled` }) }} />
    </Drawer>
  )
}

/* ---------------- Create Order wizard ---------------- */
type Line = { productId: string; variantId: string; qty: number }
const STEPS = ['Customer', 'Products', 'Availability', 'Delivery', 'Payment', 'Review']

export function CreateOrderModal() {
  const { createOrderOpen, setCreateOrderOpen, customers, setCustomers, products, addOrder, toast, navigate, orders } = useStore()
  const open = !!createOrderOpen
  const [step, setStep] = useState(0)
  const [custId, setCustId] = useState<string>()
  const [newCust, setNewCust] = useState<{ name: string; phone: string } | null>(null)
  const [cq, setCq] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [pq, setPq] = useState('')
  const [addr, setAddr] = useState({ address: '', city: 'Dhaka', note: '' })
  const [pay, setPay] = useState<PaymentMethod>('COD')
  const [courier, setCourier] = useState<Courier>('Steadfast')
  const [discount, setDiscount] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<Order | null>(null)

  useEffect(() => {
    if (!createOrderOpen) return
    setStep(createOrderOpen.customerId ? 1 : 0)
    setCustId(createOrderOpen.customerId)
    setNewCust(null)
    setDone(null)
    setErrors({})
    setDiscount(0)
    setPay('COD')
    const p = products.find((x) => x.id === createOrderOpen.productId)
    const v = p?.variants.find((x) => [x.color, x.size].filter(Boolean).join(' / ') === createOrderOpen.variant)
    setLines(p && v ? [{ productId: p.id, variantId: v.id, qty: 1 }] : [])
    const c = customers.find((x) => x.id === createOrderOpen.customerId)
    setAddr({ address: c ? `House 12, Road 4, ${c.area}` : '', city: c?.city ?? 'Dhaka', note: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOrderOpen])

  const cust = customers.find((c) => c.id === custId)
  const lineInfo = lines.map((l) => {
    const p = products.find((x) => x.id === l.productId)!
    const v = p.variants.find((x) => x.id === l.variantId)!
    return { ...l, p, v, price: productPrice(p), ok: v.stock >= l.qty }
  })
  const sub = lineInfo.reduce((a, l) => a + l.price * l.qty, 0)
  const delivery = addr.city === 'Dhaka' ? 70 : 130
  const total = sub - discount + delivery

  const validate = () => {
    const e: Record<string, string> = {}
    if (step === 0 && !custId && !(newCust?.name && /^01\d{9}$/.test(newCust.phone.replace(/\D/g, '')))) {
      if (newCust) { if (!newCust.name) e.name = 'Name is required'; if (!/^01\d{9}$/.test(newCust.phone.replace(/\D/g, ''))) e.phone = 'Enter an 11-digit BD mobile number (01XXXXXXXXX)' } else e.cust = 'Select a customer or create a new one'
    }
    if (step === 1 && lines.length === 0) e.lines = 'Add at least one product'
    if (step === 2 && lineInfo.some((l) => !l.ok)) e.stock = 'Some items exceed available stock — reduce quantity or remove them'
    if (step === 3 && addr.address.trim().length < 8) e.address = 'Enter a complete delivery address'
    setErrors(e)
    return Object.keys(e).length === 0
  }
  const next = () => {
    if (!validate()) return
    if (step === 0 && !custId && newCust) {
      const id = `c${customers.length + 1}`
      setCustomers((cs) => [...cs, { id, name: newCust.name, phone: newCust.phone.replace(/(\d{5})(\d{3})(\d{3})/, '$1-•••-$3'), email: '', city: 'Dhaka', area: '', tags: [], status: 'new', assignee: 'u4', joined: new Date().toISOString(), notes: [], hue: 200 }])
      setCustId(id)
    }
    setStep((s) => s + 1)
  }
  const create = async () => {
    setSaving(true)
    await sleep(900)
    const id = `NX-${10521 + orders.length - 38}`
    const o: Order = {
      id,
      customerId: custId!,
      source: 'manual',
      items: lineInfo.map((l) => ({ productId: l.productId, variant: [l.v.color, l.v.size].filter(Boolean).join(' / '), qty: l.qty, price: l.price })),
      discount,
      delivery,
      payment: pay === 'COD' ? 'cod' : 'pending',
      method: pay,
      status: 'confirmed',
      date: new Date().toISOString(),
      assignee: 'u4',
      address: `${addr.address}, ${addr.city}`,
      courier: undefined,
      notes: addr.note ? [{ by: 'Rafiq Islam', text: addr.note, at: new Date().toISOString() }] : [],
      timeline: [{ status: 'Order placed', at: new Date().toISOString(), by: 'Rafiq Islam' }, { status: 'Confirmed', at: new Date().toISOString(), by: 'Rafiq Islam' }],
    }
    addOrder(o)
    setSaving(false)
    setDone(o)
    toast({ title: `Order ${id} created`, body: `${fmtBDT(total)} · stock updated across channels` })
  }
  const close = () => setCreateOrderOpen(false)

  const prodResults = products.filter((p) => p.status === 'active' && p.name.toLowerCase().includes(pq.toLowerCase()))
  const custResults = customers.filter((c) => c.name.toLowerCase().includes(cq.toLowerCase())).slice(0, 6)

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={done ? 'Order created' : 'Create order'}
      desc={done ? undefined : <Stepper steps={STEPS} current={step} className="mt-3" />}
      footer={
        done ? (
          <>
            <Button onClick={() => { close(); navigate('orders', done.id) }}>View order</Button>
            <Button variant="primary" icon={<Truck />} onClick={() => { close(); navigate('deliveries', `book:${done.id}`) }}>Book courier</Button>
          </>
        ) : (
          <>
            <span className="mr-auto text-xs text-muted">{lines.length > 0 && <>Total <span className="tabular font-semibold text-fg">{fmtBDT(total)}</span></>}</span>
            {step > 0 && <Button onClick={() => setStep((s) => s - 1)}>Back</Button>}
            {step < 5 ? <Button variant="primary" onClick={next}>Continue<ArrowRight /></Button> : <Button variant="primary" loading={saving} icon={<Check />} onClick={create}>Confirm & create order</Button>}
          </>
        )
      }
    >
      {done ? (
        <div className="py-6 text-center">
          <div className="mx-auto grid size-12 animate-pop-in place-items-center rounded-full bg-success-subtle text-success"><CircleCheck className="size-6" /></div>
          <div className="mt-3 text-lg font-semibold">{done.id} is confirmed</div>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">{cust?.name} · {fmtBDT(orderTotal(done))} · {done.method}. Inventory has been reserved and synced to Messenger and your website.</p>
        </div>
      ) : (
        <div className="min-h-[300px]">
          {step === 0 && (
            <div className="space-y-3">
              {!newCust ? (
                <>
                  <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" /><Input autoFocus value={cq} onChange={(e) => setCq(e.target.value)} placeholder="Search existing customers" className="pl-8" aria-label="Search customers" /></div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {custResults.map((c) => (
                      <button key={c.id} onClick={() => setCustId(c.id)} className={cn('flex cursor-pointer items-center gap-3 rounded-ui border p-3 text-left transition-colors', custId === c.id ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                        <Avatar name={c.name} hue={c.hue} />
                        <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{c.name}</span><span className="block text-xs text-muted">{c.phone} · {c.city}</span></span>
                        {custId === c.id && <Check className="size-4 text-primary" />}
                      </button>
                    ))}
                  </div>
                  <Button variant="ghost" size="sm" icon={<UserPlus />} onClick={() => { setNewCust({ name: cq, phone: '' }); setCustId(undefined) }}>Create new customer</Button>
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Full name" error={errors.name}><Input autoFocus value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} error={!!errors.name} /></Field>
                  <Field label="Mobile number" error={errors.phone} hint="Used for courier and SMS updates"><Input value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} placeholder="01XXXXXXXXX" inputMode="tel" error={!!errors.phone} /></Field>
                  <Button variant="ghost" size="sm" className="w-fit" onClick={() => setNewCust(null)}>← Choose existing customer</Button>
                </div>
              )}
              {errors.cust && <p className="text-xs text-danger">{errors.cust}</p>}
            </div>
          )}
          {step === 1 && (
            <div className="grid gap-4 md:grid-cols-[1fr_260px]">
              <div>
                <div className="relative mb-2"><Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" /><Input value={pq} onChange={(e) => setPq(e.target.value)} placeholder="Search products" className="pl-8" aria-label="Search products" /></div>
                <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
                  {prodResults.map((p) => (
                    <div key={p.id} className="rounded-ui border border-line p-2.5">
                      <div className="flex items-center gap-3"><ProductThumb p={p} size="sm" /><div className="min-w-0 flex-1"><div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-xs text-muted">{fmtBDT(productPrice(p))}</div></div></div>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.variants.map((v) => {
                          const inCart = lines.some((l) => l.variantId === v.id)
                          return (
                            <button key={v.id} disabled={v.stock === 0} onClick={() => setLines((ls) => (inCart ? ls.filter((l) => l.variantId !== v.id) : [...ls, { productId: p.id, variantId: v.id, qty: 1 }]))}
                              className={cn('h-6 cursor-pointer rounded-md border px-1.5 text-[11px] transition-colors disabled:cursor-not-allowed disabled:line-through disabled:opacity-40', inCart ? 'border-primary bg-primary text-white' : 'border-line hover:border-line-strong')}>
                              {[v.color, v.size].filter(Boolean).join(' / ')} <span className={inCart ? 'opacity-70' : 'text-subtle'}>·{v.stock}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-ui bg-surface-2/60 p-3">
                <div className="mb-2 text-xs font-medium">Cart ({lines.length})</div>
                {lineInfo.map((l) => (
                  <div key={l.variantId} className="flex items-center gap-2 py-1.5 text-xs"><span className="min-w-0 flex-1 truncate">{l.p.name}<span className="block text-muted">{[l.v.color, l.v.size].filter(Boolean).join(' / ')}</span></span><span className="tabular">{fmtBDT(l.price)}</span></div>
                ))}
                {lines.length === 0 && <p className="text-xs text-muted">Select variants to add them.</p>}
                {errors.lines && <p className="mt-2 text-xs text-danger">{errors.lines}</p>}
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="space-y-2">
              {lineInfo.map((l) => (
                <div key={l.variantId} className={cn('flex items-center gap-3 rounded-ui border p-3', l.ok ? 'border-line' : 'border-danger/40 bg-danger-subtle/40')}>
                  <ProductThumb p={l.p} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{l.p.name}</div>
                    <div className="text-xs text-muted">{[l.v.color, l.v.size].filter(Boolean).join(' / ')} · {fmtBDT(l.price)}</div>
                    <div className={cn('mt-1 flex items-center gap-1 text-[11.5px] font-medium', l.ok ? (l.v.stock <= 3 ? 'text-warning' : 'text-success') : 'text-danger')}>
                      {l.ok ? <CircleCheck className="size-3.5" /> : <AlertTriangle className="size-3.5" />}{l.v.stock} available in synced inventory
                    </div>
                  </div>
                  <div className="flex items-center rounded-ui border border-line">
                    <Button variant="ghost" size="icon-sm" aria-label="Decrease" onClick={() => setLines((ls) => ls.map((x) => (x.variantId === l.variantId ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}><Minus /></Button>
                    <span className="tabular w-7 text-center text-[13px] font-medium">{l.qty}</span>
                    <Button variant="ghost" size="icon-sm" aria-label="Increase" onClick={() => setLines((ls) => ls.map((x) => (x.variantId === l.variantId ? { ...x, qty: x.qty + 1 } : x)))}><Plus /></Button>
                  </div>
                  <Button variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))}><X /></Button>
                </div>
              ))}
              {errors.stock && <p className="text-xs text-danger">{errors.stock}</p>}
            </div>
          )}
          {step === 3 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Delivery address" error={errors.address} className="sm:col-span-2"><Textarea value={addr.address} onChange={(e) => setAddr({ ...addr, address: e.target.value })} placeholder="House, road, area" rows={2} /></Field>
              <Field label="City / District">
                <Select value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })}>
                  {['Dhaka', 'Chattogram', 'Gazipur', 'Narayanganj', 'Sylhet', 'Rajshahi', 'Khulna', 'Cumilla', 'Barishal'].map((c) => <option key={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Preferred courier">
                <Select value={courier} onChange={(e) => setCourier(e.target.value as Courier)}><option>Steadfast</option><option>Pathao</option><option>REDX</option></Select>
              </Field>
              <Field label="Delivery note" optional className="sm:col-span-2"><Input value={addr.note} onChange={(e) => setAddr({ ...addr, note: e.target.value })} placeholder="e.g. Call before delivery" /></Field>
              <DemoNote className="sm:col-span-2">Delivery charge: {fmtBDT(delivery)} ({addr.city === 'Dhaka' ? 'inside Dhaka' : 'outside Dhaka'}) based on your delivery settings.</DemoNote>
            </div>
          )}
          {step === 4 && (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {([['COD', 'Cash on Delivery', 'Collect when the parcel arrives', <Banknote key="b" />], ['bKash', 'bKash', 'Send payment link to customer', <Wallet key="w" />], ['Nagad', 'Nagad', 'Send payment link to customer', <Wallet key="n" />], ['SSLCOMMERZ', 'Card / Online (SSLCOMMERZ)', 'Sandbox gateway · test mode', <CreditCard key="c" />]] as const).map(([v, l, d, icon]) => (
                  <button key={v} onClick={() => setPay(v)} className={cn('flex cursor-pointer items-start gap-3 rounded-ui border p-3 text-left transition-colors [&_svg]:size-4', pay === v ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                    <span className={cn('mt-0.5', pay === v ? 'text-primary' : 'text-muted')}>{icon}</span>
                    <span><span className="block text-[13px] font-medium">{l}</span><span className="block text-xs text-muted">{d}</span></span>
                  </button>
                ))}
              </div>
              <Field label="Discount (৳)" optional className="max-w-48"><Input type="number" min={0} value={discount || ''} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))} placeholder="0" /></Field>
              {pay !== 'COD' && <DemoNote>No real payment request will be sent. Online payments stay “Pending” until verified.</DemoNote>}
            </div>
          )}
          {step === 5 && cust && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="p-4">
                <div className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Customer & delivery</div>
                <div className="flex items-center gap-2.5"><Avatar name={cust.name} hue={cust.hue} /><div><div className="text-[13px] font-medium">{cust.name}</div><div className="text-xs text-muted">{cust.phone}</div></div></div>
                <div className="mt-3 flex gap-2 text-[13px] text-muted"><MapPin className="mt-0.5 size-3.5 shrink-0" />{addr.address}, {addr.city}</div>
                <div className="mt-1 flex gap-2 text-[13px] text-muted"><Truck className="mt-0.5 size-3.5 shrink-0" />{courier}</div>
                <div className="mt-1 flex gap-2 text-[13px] text-muted"><Calendar className="mt-0.5 size-3.5 shrink-0" />Estimated {addr.city === 'Dhaka' ? '1–2' : '2–3'} days</div>
              </Card>
              <Card className="p-4">
                <div className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Summary</div>
                {lineInfo.map((l) => <div key={l.variantId} className="flex justify-between py-0.5 text-[13px]"><span className="truncate pr-3">{l.qty}× {l.p.name} <span className="text-muted">({[l.v.color, l.v.size].filter(Boolean).join('/')})</span></span><span className="tabular">{fmtBDT(l.qty * l.price)}</span></div>)}
                <div className="tabular mt-2 space-y-1 border-t border-dashed border-line pt-2 text-[13px]">
                  {discount > 0 && <div className="flex justify-between text-muted"><span>Discount</span><span>−{fmtBDT(discount)}</span></div>}
                  <div className="flex justify-between text-muted"><span>Delivery</span><span>{fmtBDT(delivery)}</span></div>
                  <div className="flex justify-between font-semibold"><span>Total ({pay})</span><span>{fmtBDT(total)}</span></div>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
