import { useEffect, useMemo, useState } from 'react'
import { PackageOpen, Truck, CircleCheck, CircleX, RotateCcw, MapPin, Phone, Check, Loader2 } from 'lucide-react'
import { useStore, useLookup } from '../store'
import { Avatar, Badge, Button, Card, Checkbox, Drawer, Field, Input, Modal, PageHeader, Segmented, Stat, td, th, tr, SearchInput, EmptyState, OrderBadge, DemoNote } from '../components/ui'
import { ProviderTile } from '../components/brand'
import { orderTotal, type Courier, type Order } from '../data/mock'
import { cn, fmtBDT, fmtDate, sleep } from '../lib/utils'

type DStatus = 'pending' | 'transit' | 'delivered' | 'failed' | 'returned'
const dstatus = (o: Order): DStatus | null =>
  ['confirmed', 'processing'].includes(o.status) ? 'pending' : o.status === 'shipped' ? 'transit' : o.status === 'delivered' ? 'delivered' : o.status === 'returned' ? 'returned' : null
const couriers: { id: Courier; color: string; label: string; eta: string; base: number }[] = [
  { id: 'Steadfast', color: '#0F9D58', label: 'SF', eta: '1–2 days', base: 70 },
  { id: 'Pathao', color: '#E8202A', label: 'P', eta: 'Same/next day', base: 80 },
  { id: 'REDX', color: '#D61F26', label: 'RX', eta: '2–3 days', base: 65 },
]

export default function DeliveriesPage() {
  const { orders, param, navigate, integrations } = useStore()
  const L = useLookup()
  const [f, setF] = useState<'all' | DStatus>('all')
  const [q, setQ] = useState('')
  const [book, setBook] = useState<string[] | null>(null)
  const [track, setTrack] = useState<string | null>(null)
  useEffect(() => {
    if (param?.startsWith('book:')) setBook(param.slice(5).split(','))
  }, [param])
  const rows = useMemo(() => orders.map((o) => ({ o, s: o.id === 'NX-10507' ? ('failed' as DStatus) : dstatus(o) })).filter((r) => r.s), [orders])
  const count = (s: DStatus) => rows.filter((r) => r.s === s).length
  const list = rows.filter((r) => (f === 'all' || r.s === f) && `${r.o.id} ${L.customer(r.o.customerId).name} ${r.o.tracking ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const sLabel: Record<DStatus, string> = { pending: 'Pending dispatch', transit: 'In transit', delivered: 'Delivered', failed: 'Failed delivery', returned: 'Returned' }
  const sTone = { pending: 'warning', transit: 'primary', delivered: 'success', failed: 'danger', returned: 'neutral' } as const

  return (
    <div>
      <PageHeader title="Deliveries" desc="Book couriers, track parcels and reconcile COD." actions={<Button size="sm" variant="primary" icon={<Truck />} onClick={() => setBook(rows.filter((r) => r.s === 'pending').map((r) => r.o.id))}>Book pending ({count('pending')})</Button>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Pending dispatch" value={count('pending')} icon={<PackageOpen />} foot="ready to book" />
        <Stat label="In transit" value={count('transit')} icon={<Truck />} foot="with couriers" />
        <Stat label="Delivered" value={count('delivered')} icon={<CircleCheck />} trend={5.2} foot="success rate 91%" />
        <Stat label="Failed delivery" value={count('failed')} icon={<CircleX />} foot="re-attempt needed" />
        <Stat label="Returned" value={count('returned')} icon={<RotateCcw />} trend={-1.1} invert foot="return rate" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
          <Segmented value={f} onChange={setF} size="sm" options={[{ value: 'all', label: 'All' }, ...(['pending', 'transit', 'delivered', 'failed', 'returned'] as DStatus[]).map((s) => ({ value: s, label: sLabel[s].split(' ')[0] === 'Pending' ? 'Pending' : sLabel[s].replace(' delivery', ''), count: count(s) }))]} />
          <span className="flex-1" />
          <SearchInput value={q} onChange={setQ} placeholder="Order, customer or tracking ID" className="w-full sm:w-64" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Order</th><th className={th}>Recipient</th><th className={th}>Courier</th><th className={th}>Tracking</th><th className={cn(th, 'text-right')}>COD</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {list.map(({ o, s }) => {
                const c = L.customer(o.customerId)
                return (
                  <tr key={o.id} className={tr}>
                    <td className={cn(td, 'font-medium')}>{o.id}<div className="text-[11px] font-normal text-muted">{fmtDate(o.date)}</div></td>
                    <td className={td}><div className="flex items-center gap-2"><Avatar name={c.name} hue={c.hue} size="xs" /><div><div>{c.name}</div><div className="text-[11px] text-muted">{c.city}</div></div></div></td>
                    <td className={td}>{o.courier ?? <span className="text-muted">—</span>}</td>
                    <td className={cn(td, 'font-mono text-xs')}>{o.tracking ?? '—'}</td>
                    <td className={cn(td, 'tabular text-right')}>{o.method === 'COD' ? fmtBDT(orderTotal(o)) : <span className="text-muted">Prepaid</span>}</td>
                    <td className={td}><Badge tone={sTone[s!]} dot>{sLabel[s!]}</Badge></td>
                    <td className={cn(td, 'text-right')}>{s === 'pending' ? <Button size="xs" variant="primary" onClick={() => setBook([o.id])}>Book courier</Button> : <Button size="xs" onClick={() => setTrack(o.id)}>Track</Button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {list.length === 0 && <EmptyState icon={<Truck />} title="No shipments" body="Nothing matches this filter." />}
        </div>
      </Card>
      {book && <BookingModal ids={book} onClose={() => { setBook(null); if (param) navigate('deliveries') }} connected={integrations} />}
      {track && <TrackingDrawer id={track} onClose={() => setTrack(null)} />}
    </div>
  )
}

function BookingModal({ ids, onClose, connected }: { ids: string[]; onClose: () => void; connected: { id: string; status: string }[] }) {
  const { orders, updateOrder, toast } = useStore()
  const L = useLookup()
  const eligible = orders.filter((o) => ids.includes(o.id))
  const [sel, setSel] = useState(eligible.map((o) => o.id))
  const [courier, setCourier] = useState<Courier>('Steadfast')
  const [weight, setWeight] = useState('0.5')
  const [phase, setPhase] = useState<'form' | 'booking' | 'done'>('form')
  const chosen = eligible.filter((o) => sel.includes(o.id))
  const cInfo = couriers.find((c) => c.id === courier)!
  const cost = chosen.reduce((a, o) => a + (L.customer(o.customerId).city === 'Dhaka' ? cInfo.base : cInfo.base + 60), 0)
  const cod = chosen.filter((o) => o.method === 'COD').reduce((a, o) => a + orderTotal(o), 0)
  const isConn = (c: Courier) => connected.find((x) => x.id === c.toLowerCase())?.status === 'connected'
  const confirm = async () => {
    setPhase('booking')
    await sleep(1400)
    chosen.forEach((o) => updateOrder(o.id, { status: 'shipped', courier, tracking: `${courier.slice(0, 2).toUpperCase()}${Math.floor(1e6 + Math.random() * 9e6)}` }, `Courier booked · ${courier}`))
    setPhase('done')
    toast({ title: `${chosen.length} parcel${chosen.length > 1 ? 's' : ''} booked with ${courier}`, body: 'Demo booking — no real pickup was requested.' })
  }
  return (
    <Modal open onClose={onClose} size="lg" title="Book courier" desc="Select orders, choose a courier and confirm pickup."
      footer={phase === 'done' ? <Button variant="primary" onClick={onClose}>Done</Button> : <><span className="mr-auto text-xs text-muted">Delivery cost <span className="tabular font-semibold text-fg">{fmtBDT(cost)}</span> · COD to collect <span className="tabular font-semibold text-fg">{fmtBDT(cod)}</span></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!chosen.length || !isConn(courier)} loading={phase === 'booking'} onClick={confirm}>Confirm booking</Button></>}>
      {phase === 'done' ? (
        <div className="py-8 text-center"><div className="mx-auto grid size-12 animate-pop-in place-items-center rounded-full bg-success-subtle text-success"><Check className="size-6" /></div><div className="mt-3 font-medium">Booking confirmed</div><p className="text-[13px] text-muted">{chosen.length} parcel(s) marked as shipped with {courier}. Tracking IDs added to each order.</p></div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="mb-2 text-[12.5px] font-medium">Courier</div>
            <div className="grid gap-2 sm:grid-cols-3">
              {couriers.map((c) => (
                <button key={c.id} onClick={() => setCourier(c.id)} className={cn('flex cursor-pointer items-center gap-2.5 rounded-ui border p-3 text-left transition-colors', courier === c.id ? 'border-primary bg-primary-subtle/50 ring-1 ring-primary' : 'border-line hover:border-line-strong')}>
                  <ProviderTile label={c.label} color={c.color} className="size-8 text-[10px]" />
                  <span className="min-w-0"><span className="block text-[13px] font-medium">{c.id}</span><span className="block text-[11px] text-muted">{isConn(c.id) ? `${c.eta} · from ৳${c.base}` : 'Not connected'}</span></span>
                </button>
              ))}
            </div>
            {!isConn(courier) && <p className="mt-2 text-xs text-warning">Connect {courier} in Integrations to book parcels.</p>}
          </div>
          <div className="rounded-ui border border-line">
            {eligible.map((o) => {
              const c = L.customer(o.customerId)
              return (
                <label key={o.id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 last:border-0">
                  <Checkbox label={`Select ${o.id}`} checked={sel.includes(o.id)} onChange={(v) => setSel(v ? [...sel, o.id] : sel.filter((x) => x !== o.id))} />
                  <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-[13px] font-medium">{o.id}<OrderBadge s={o.status} /></span><span className="flex items-center gap-1 truncate text-xs text-muted"><MapPin className="size-3" />{c.name} · {o.address}</span></span>
                  <span className="flex items-center gap-1 text-xs text-muted"><Phone className="size-3" />{c.phone}</span>
                  <span className="tabular w-20 text-right text-[13px]">{o.method === 'COD' ? fmtBDT(orderTotal(o)) : 'Prepaid'}</span>
                </label>
              )
            })}
            {eligible.length === 0 && <p className="p-4 text-[13px] text-muted">No orders selected.</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Parcel weight (kg)"><Input value={weight} onChange={(e) => setWeight(e.target.value)} type="number" step="0.1" /></Field>
            <Field label="Pickup"><Input value="Tomorrow, 10 AM – 1 PM" readOnly /></Field>
            <Field label="Pickup address"><Input value="Dhaka Threads, Mirpur 1" readOnly /></Field>
          </div>
          <DemoNote>Booking is simulated. No pickup request is sent to {courier}.</DemoNote>
        </div>
      )}
      {phase === 'booking' && <div className="sr-only"><Loader2 /></div>}
    </Modal>
  )
}

function TrackingDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { orders } = useStore()
  const L = useLookup()
  const o = orders.find((x) => x.id === id)!
  const c = L.customer(o.customerId)
  const steps = ['Order confirmed', 'Courier booked', 'Picked up', 'In transit', 'Delivered']
  const reached = o.status === 'delivered' || o.status === 'returned' ? 5 : o.status === 'shipped' ? 4 : 1
  return (
    <Drawer open onClose={onClose} title={`Tracking ${o.tracking ?? o.id}`} subtitle={`${o.courier ?? 'No courier'} · ${o.id}`}>
      <div className="space-y-5 p-5">
        <Card className="p-4"><div className="flex items-center gap-3"><Avatar name={c.name} hue={c.hue} /><div><div className="text-[13px] font-medium">{c.name}</div><div className="text-xs text-muted">{o.address}</div></div></div></Card>
        <ol className="relative ml-2 space-y-5 border-l-2 border-line pl-6">
          {steps.map((s, i) => {
            const done = i < reached
            const t = new Date(new Date(o.date).getTime() + i * 3.6e6 * 7)
            return (
              <li key={s} className="relative">
                <span className={cn('absolute top-0 -left-[33px] grid size-5 place-items-center rounded-full ring-4 ring-surface', done ? 'bg-primary text-white' : 'border-2 border-line bg-surface')}>{done && <Check className="size-3" strokeWidth={3} />}</span>
                <div className={cn('text-[13px] font-medium', !done && 'text-muted')}>{s}</div>
                <div className="text-xs text-muted">{done ? fmtDate(t.toISOString(), true) : 'Pending'}{s === 'In transit' && done ? ' · Sorting hub, Tejgaon' : ''}</div>
              </li>
            )
          })}
          {o.status === 'returned' && <li className="relative"><span className="absolute top-0 -left-[33px] grid size-5 place-items-center rounded-full bg-danger text-white ring-4 ring-surface"><RotateCcw className="size-3" /></span><div className="text-[13px] font-medium text-danger">Returned to merchant</div><div className="text-xs text-muted">Customer refused delivery</div></li>}
        </ol>
      </div>
    </Drawer>
  )
}
