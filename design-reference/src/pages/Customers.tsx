import { useEffect, useMemo, useState } from 'react'
import { Download, Phone, Mail, MapPin, ShoppingCart, MessageSquare, Tag, StickyNote, Repeat, Crown, Users, X, Plus } from 'lucide-react'
import { useStore } from '../store'
import { Avatar, Badge, Button, Card, Drawer, Input, OrderBadge, PageHeader, ProductThumb, Select, Stat, Tabs, td, th, tr, SearchInput, EmptyState, type Tone } from '../components/ui'
import { ChannelIcon } from '../components/brand'
import { memberName, orderTotal, type Customer } from '../data/mock'
import { cn, fmtBDT, fmtBDTCompact, fmtDate, timeAgo } from '../lib/utils'

const statusTone: Record<Customer['status'], Tone> = { vip: 'primary', returning: 'success', new: 'info', 'at-risk': 'warning' }
const statusLabel: Record<Customer['status'], string> = { vip: 'VIP', returning: 'Returning', new: 'New', 'at-risk': 'At risk' }

export default function CustomersPage() {
  const { customers, orders, param, navigate, toast } = useStore()
  const [tab, setTab] = useState<'all' | Customer['status']>('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | undefined>(param)
  useEffect(() => setOpen(param), [param])

  const stats = useMemo(() => {
    const m: Record<string, { n: number; total: number; last?: string }> = {}
    orders.forEach((o) => {
      const s = (m[o.customerId] ??= { n: 0, total: 0 })
      s.n++
      if (!['cancelled', 'returned'].includes(o.status)) s.total += orderTotal(o)
      if (!s.last || o.date > s.last) s.last = o.date
    })
    return m
  }, [orders])
  const list = customers.filter((c) => (tab === 'all' || c.status === tab) && `${c.name} ${c.city} ${c.tags.join(' ')}`.toLowerCase().includes(q.toLowerCase()))
  const returning = customers.filter((c) => (stats[c.id]?.n ?? 0) > 1).length

  return (
    <div>
      <PageHeader title="Customers" desc="Everyone who has messaged or ordered, with their full buying history." actions={<Button size="sm" icon={<Download />} onClick={() => toast({ title: 'Customer list exported (demo)', body: 'Phone numbers are masked in exports.' })}>Export</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total customers" value={customers.length} icon={<Users />} trend={6.4} foot="this month" />
        <Stat label="Returning customers" value={returning} icon={<Repeat />} foot={`${Math.round((returning / customers.length) * 100)}% of base`} />
        <Stat label="VIP customers" value={customers.filter((c) => c.status === 'vip').length} icon={<Crown />} foot="top 10% by spend" />
        <Stat label="Avg. lifetime value" value={fmtBDTCompact(Object.values(stats).reduce((a, s) => a + s.total, 0) / customers.length)} icon={<ShoppingCart />} foot="per customer" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <Tabs className="px-5 pt-2" value={tab} onChange={setTab} options={[{ value: 'all' as const, label: 'All', count: customers.length }, ...(['returning', 'vip', 'new', 'at-risk'] as const).map((s) => ({ value: s, label: statusLabel[s], count: customers.filter((c) => c.status === s).length }))]} />
        <div className="px-5 py-3"><SearchInput value={q} onChange={setQ} placeholder="Search name, city or tag" className="w-full sm:w-72" /></div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead><tr><th className={th}>Customer</th><th className={th}>Contact</th><th className={cn(th, 'text-right')}>Orders</th><th className={cn(th, 'text-right')}>Lifetime spend</th><th className={th}>Last purchase</th><th className={th}>Tags</th><th className={th}>Status</th></tr></thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={cn(tr, 'cursor-pointer')} onClick={() => navigate('customers', c.id)}>
                  <td className={td}><div className="flex items-center gap-2.5"><Avatar name={c.name} hue={c.hue} size="sm" /><div><div className="font-medium">{c.name}</div><div className="text-[11px] text-muted">{c.area ? `${c.area}, ` : ''}{c.city}</div></div></div></td>
                  <td className={cn(td, 'text-muted')}>{c.phone}</td>
                  <td className={cn(td, 'tabular text-right')}>{stats[c.id]?.n ?? 0}</td>
                  <td className={cn(td, 'tabular text-right font-medium')}>{fmtBDT(stats[c.id]?.total ?? 0)}</td>
                  <td className={cn(td, 'text-muted')}>{stats[c.id]?.last ? `${timeAgo(stats[c.id].last!)} ago` : '—'}</td>
                  <td className={td}><div className="flex gap-1">{c.tags.slice(0, 2).map((t) => <Badge key={t}>{t}</Badge>)}</div></td>
                  <td className={td}><Badge tone={statusTone[c.status]}>{statusLabel[c.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 && <EmptyState icon={<Users />} title="No customers found" />}
        </div>
      </Card>
      {open && <CustomerDrawer id={open} onClose={() => navigate('customers')} />}
    </div>
  )
}

function CustomerDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { customers, setCustomers, orders, conversations, products, navigate, members, setCreateOrderOpen } = useStore()
  const c = customers.find((x) => x.id === id)
  const [note, setNote] = useState('')
  const [tag, setTag] = useState('')
  if (!c) return null
  const os = orders.filter((o) => o.customerId === c.id)
  const ltv = os.filter((o) => !['cancelled', 'returned'].includes(o.status)).reduce((a, o) => a + orderTotal(o), 0)
  const convs = conversations.filter((cv) => cv.customerId === c.id)
  const prefCount: Record<string, number> = {}
  os.forEach((o) => o.items.forEach((i) => (prefCount[i.productId] = (prefCount[i.productId] ?? 0) + i.qty)))
  const preferred = Object.entries(prefCount).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([pid, n]) => ({ p: products.find((p) => p.id === pid)!, n }))
  const patch = (p: Partial<Customer>) => setCustomers((cs) => cs.map((x) => (x.id === c.id ? { ...x, ...p } : x)))

  return (
    <Drawer open onClose={onClose} width="max-w-2xl" title={<span className="flex items-center gap-2">{c.name}<Badge tone={statusTone[c.status]}>{statusLabel[c.status]}</Badge></span>} subtitle={`Customer since ${fmtDate(c.joined)} ${new Date(c.joined).getFullYear()}`}
      footer={<><Button icon={<MessageSquare />} onClick={() => { const cv = convs[0]; onClose(); navigate('inbox', cv?.id) }}>Message</Button><Button variant="primary" icon={<ShoppingCart />} onClick={() => setCreateOrderOpen({ customerId: c.id })}>Create order</Button></>}>
      <div className="grid grid-cols-3 gap-px border-b border-line bg-line">
        {[['Lifetime value', fmtBDT(ltv)], ['Orders', String(os.length)], ['Avg. order', fmtBDT(os.length ? ltv / os.length : 0)]].map(([l, v]) => <div key={l} className="bg-surface px-5 py-4"><div className="text-[11px] text-muted">{l}</div><div className="tabular mt-0.5 text-lg font-semibold">{v}</div></div>)}
      </div>
      <div className="grid gap-6 p-5 md:grid-cols-[1fr_220px]">
        <div className="space-y-6">
          <section>
            <h4 className="mb-3 text-[11px] font-medium tracking-wide text-subtle uppercase">Order timeline</h4>
            <ol className="relative space-y-3 border-l border-line pl-4">
              {os.map((o) => (
                <li key={o.id} className="relative">
                  <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-line-strong ring-4 ring-surface" />
                  <button onClick={() => { onClose(); navigate('orders', o.id) }} className="flex w-full cursor-pointer items-center gap-2 rounded-ui text-left hover:underline">
                    <span className="text-[13px] font-medium">{o.id}</span><OrderBadge s={o.status} /><span className="flex-1" /><span className="tabular text-[13px]">{fmtBDT(orderTotal(o))}</span>
                  </button>
                  <div className="text-[11.5px] text-muted">{fmtDate(o.date)} · {o.items.map((i) => products.find((p) => p.id === i.productId)!.name).join(', ')}</div>
                </li>
              ))}
              {os.length === 0 && <li className="text-xs text-muted">No orders yet.</li>}
            </ol>
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Conversations</h4>
            {convs.map((cv) => (
              <button key={cv.id} onClick={() => { onClose(); navigate('inbox', cv.id) }} className="flex w-full cursor-pointer items-center gap-2.5 rounded-ui border border-line p-2.5 text-left hover:bg-surface-2">
                <ChannelIcon channel={cv.channel} /><span className="min-w-0 flex-1 truncate text-[13px]">{cv.messages.at(-1)!.text}</span><span className="text-[11px] text-muted">{timeAgo(cv.messages.at(-1)!.at)}</span>
              </button>
            ))}
            {convs.length === 0 && <p className="text-xs text-muted">No conversations.</p>}
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Notes</h4>
            <div className="space-y-1.5">{c.notes.map((n, i) => <p key={i} className="rounded-ui bg-warning-subtle/60 px-3 py-2 text-[13px]">{n}</p>)}</div>
            <div className="mt-2 flex gap-1.5"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a private note" className="h-8" aria-label="Note" /><Button size="sm" icon={<StickyNote />} disabled={!note.trim()} onClick={() => { patch({ notes: [...c.notes, note] }); setNote('') }}>Add</Button></div>
          </section>
        </div>
        <div className="space-y-5">
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Contact</h4>
            <ul className="space-y-1.5 text-[13px]"><li className="flex gap-2"><Phone className="mt-0.5 size-3.5 text-subtle" />{c.phone}</li>{c.email && <li className="flex gap-2"><Mail className="mt-0.5 size-3.5 text-subtle" /><span className="truncate">{c.email}</span></li>}<li className="flex gap-2"><MapPin className="mt-0.5 size-3.5 text-subtle" />{c.area ? `${c.area}, ` : ''}{c.city}</li></ul>
            <p className="mt-2 text-[11px] text-subtle">Phone numbers are partially masked for privacy.</p>
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Preferred products</h4>
            {preferred.map(({ p, n }) => <div key={p.id} className="flex items-center gap-2 py-1"><ProductThumb p={p} size="sm" /><span className="min-w-0 flex-1 truncate text-[13px]">{p.name}</span><span className="text-xs text-muted">×{n}</span></div>)}
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Tags</h4>
            <div className="flex flex-wrap gap-1.5">{c.tags.map((t) => <Badge key={t}><Tag className="size-3" />{t}<button aria-label={`Remove ${t}`} className="cursor-pointer" onClick={() => patch({ tags: c.tags.filter((x) => x !== t) })}><X className="size-3" /></button></Badge>)}</div>
            <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) { patch({ tags: [...c.tags, tag.trim()] }); setTag('') } }}><Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="New tag" className="h-7 text-xs" aria-label="New tag" /><Button size="xs" type="submit" aria-label="Add tag"><Plus /></Button></form>
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Assigned employee</h4>
            <Select value={c.assignee} onChange={(e) => patch({ assignee: e.target.value })} aria-label="Assigned employee">{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
            <p className="mt-1.5 text-[11px] text-muted">Currently {memberName(c.assignee)}</p>
          </section>
          <section>
            <h4 className="mb-2 text-[11px] font-medium tracking-wide text-subtle uppercase">Segment</h4>
            <Select value={c.status} onChange={(e) => patch({ status: e.target.value as Customer['status'] })} aria-label="Customer status">{Object.entries(statusLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
          </section>
        </div>
      </div>
    </Drawer>
  )
}
