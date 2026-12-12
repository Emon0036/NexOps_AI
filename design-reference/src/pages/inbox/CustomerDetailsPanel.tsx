import { useState } from 'react'
import { ChevronDown, Clock, Eye, Mail, MapPin, MessageCircle, Package, Phone, Plus, ShoppingBag, ShoppingCart, StickyNote, Tag, Truck, UserPlus, X } from 'lucide-react'
import { Avatar, Badge, Button, Drawer, Input, Tone } from '../../components/ui'
import { AccountAvatar } from './AccountNavigation'
import { ModeratorAssignmentDropdown } from './Chat'
import { type Account, type IConversation, type ICustomer, type IOrder, type IProduct } from '../../data/inbox'
import { cn, fmtBDT, fmtDate, timeAgo } from '../../lib/utils'
import { useInboxActions } from './useInbox'

const orderTone: Record<IOrder['status'], Tone> = { pending: 'warning', confirmed: 'info', shipped: 'primary', delivered: 'success', cancelled: 'neutral' }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function useStats(orders: IOrder[]) {
  const live = orders.filter((o) => o.status !== 'cancelled')
  return { total: orders.length, spent: live.reduce((a, o) => a + o.total, 0), pending: orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length, last: [...orders].sort((a, b) => b.date.localeCompare(a.date))[0] }
}

/** Collapsible section — keeps the panel calm: only what you open is visible. */
function Section({ title, children, action, hint, defaultOpen = true, forceOpen }: { title: string; children: React.ReactNode; action?: React.ReactNode; hint?: React.ReactNode; defaultOpen?: boolean; forceOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const shown = open || !!forceOpen
  return (
    <section className="border-b border-line/60 last:border-0">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen(!shown)} aria-expanded={shown} className="group flex min-h-11 flex-1 cursor-pointer items-center gap-2 text-left text-[13px] font-medium">
          <ChevronDown className={cn('size-3.5 text-subtle transition-transform group-hover:text-muted', !shown && '-rotate-90')} />
          {title}{hint !== undefined && <span className="text-xs font-normal text-subtle">{hint}</span>}
        </button>
        {action}
      </div>
      {shown && <div className="animate-fade-in pb-4 pl-[22px]">{children}</div>}
    </section>
  )
}

export function CustomerDetailsPanel({ conv, customer, account, orders, catalog, canAssign, onCreateOrder, onAddNote, onClose, className }: {
  conv: IConversation; customer: ICustomer; account: Account; orders: IOrder[]; catalog: IProduct[]; canAssign: boolean; onCreateOrder: () => void; onAddNote: () => void; onClose: () => void; className?: string
}) {
  const { patchCustomer, patchConv, toast } = useInboxActions()
  const [tag, setTag] = useState('')
  const [adding, setAdding] = useState(false)
  const [profile, setProfile] = useState(false)
  const stats = useStats(orders)
  const mine = [...orders].sort((a, b) => b.date.localeCompare(a.date))
  const productName = (id: string) => catalog.find((p) => p.id === id)?.name ?? 'Product'
  const timeline = [
    ...conv.messages.filter((m) => m.from === 'customer').slice(-2).map((m) => ({ icon: <MessageCircle />, text: m.attachment && !m.text ? 'Sent a photo' : m.productId ? 'Asked about a product' : 'Sent a message', at: m.at })),
    ...mine.slice(0, 3).map((o) => ({ icon: o.status === 'delivered' ? <Truck /> : <ShoppingBag />, text: o.status === 'delivered' ? `Delivery completed · ${o.id}` : `Order ${o.status} · ${o.id}`, at: o.date })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4)

  return (
    <aside className={cn('quiet-scroll flex min-h-0 flex-col overflow-y-auto border-l border-line/60 bg-surface', className)} aria-label="Customer details">
      <div className="relative px-5 pt-5 pb-1">
        <Button variant="ghost" size="icon-sm" className="absolute top-3 right-3" aria-label="Close customer details" onClick={onClose}><X /></Button>
        <div className="flex items-center gap-3 pr-8">
          <Avatar name={customer.name} hue={customer.hue} size="lg" />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-medium">{customer.name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted"><AccountAvatar account={account} size="xs" />{account.name}</div>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <Button size="md" variant="subtle" className="flex-1" icon={<ShoppingCart />} onClick={onCreateOrder} disabled={account.status === 'error'}>Create order</Button>
          <Button size="md" variant="ghost" icon={<Eye />} onClick={() => setProfile(true)}>Profile</Button>
        </div>
      </div>
      <div className="px-5 pb-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 py-4">
          {[['Orders', String(stats.total)], ['Lifetime spend', fmtBDT(stats.spent)], ['Pending', String(stats.pending)], ['Last purchase', stats.last ? fmtDate(stats.last.date) : '—']].map(([l, v]) => (
            <div key={l}><dt className="text-[11px] text-muted">{l}</dt><dd className="tabular mt-0.5 text-[14px] font-medium">{v}</dd></div>
          ))}
        </dl>
        <div className="flex items-center justify-between gap-2 border-y border-line/60 py-2.5 text-[13px]">
          <span className="text-muted">Assigned to</span>
          <ModeratorAssignmentDropdown conv={conv} accountId={account.id} canAssign={canAssign} onAssign={(id) => { patchConv(conv.id, { assigneeId: id }); toast({ title: id ? 'Moderator assigned' : 'Unassigned' }) }} />
        </div>
        <Section title="Contact" defaultOpen={false}>
          <ul className="space-y-2 text-[13px]">
            <li className="flex items-center gap-2"><Phone className="size-3.5 text-subtle" />{customer.phone}</li>
            <li className="flex items-center gap-2"><MapPin className="size-3.5 text-subtle" />{customer.area}, {customer.city}</li>
            <li className="flex items-center gap-2 text-muted"><Clock className="size-3.5 text-subtle" />Last interaction {timeAgo(conv.messages.at(-1)!.at)} ago</li>
          </ul>
        </Section>
        <Section title="Recent orders" hint={mine.length}>
          <ul className="space-y-2.5">
            {mine.slice(0, 3).map((o) => (
              <li key={o.id} className="animate-fade-in border-b border-line/60 pb-2.5 last:border-0 last:pb-0">
                <div className="flex items-center gap-2"><span className="text-[13px] font-medium">{o.id}</span><Badge tone={orderTone[o.status]} dot>{cap(o.status)}</Badge><span className="tabular ml-auto text-[13px] font-medium">{fmtBDT(o.total)}</span></div>
                <div className="mt-0.5 truncate text-xs text-muted">{o.items.map((i) => `${productName(i.productId)} (${i.variant})`).join(', ')}</div>
              </li>
            ))}
            {mine.length === 0 && <li className="py-1 text-xs text-muted">No orders yet — create the first one from this chat.</li>}
          </ul>
        </Section>
        <Section title="Tags" hint={customer.tags.length} defaultOpen={false} forceOpen={adding} action={<button onClick={() => setAdding(true)} className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-primary hover:underline"><Plus className="size-3" />Add</button>}>
          <div className="flex flex-wrap gap-1.5">
            {customer.tags.map((t) => <Badge key={t}><Tag className="size-3" />{t}<button aria-label={`Remove ${t}`} className="cursor-pointer" onClick={() => patchCustomer(customer.id, { tags: customer.tags.filter((x) => x !== t) })}><X className="size-3" /></button></Badge>)}
            {customer.tags.length === 0 && !adding && <span className="text-xs text-muted">No tags</span>}
          </div>
          {adding && (
            <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); const t = tag.trim(); if (t) { patchCustomer(customer.id, { tags: [...new Set([...customer.tags, t])] }); setTag(''); setAdding(false) } }}>
              <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="New tag" aria-label="New tag" className="h-7 text-xs" autoFocus /><Button type="submit" size="xs" aria-label="Save tag"><Plus /></Button>
            </form>
          )}
        </Section>
        <Section title="Notes" hint={customer.notes.length} defaultOpen={false} action={<button onClick={onAddNote} className="flex cursor-pointer items-center gap-1 text-[11px] font-medium text-primary hover:underline"><StickyNote className="size-3" />Add</button>}>
          {customer.notes.length ? <div className="space-y-1.5">{customer.notes.map((n, i) => <p key={i} className="rounded-ui bg-warning-subtle/60 px-3 py-2 text-[13px]">{n}</p>)}</div> : <p className="text-xs text-muted">No notes yet.</p>}
        </Section>
        <Section title="Activity" defaultOpen={false}>
          <ol className="relative space-y-3 border-l border-line pl-4">
            {timeline.map((t, i) => (
              <li key={i} className="relative"><span className="absolute top-0.5 -left-[22px] grid size-4 place-items-center rounded-full bg-surface-2 text-muted ring-4 ring-surface [&_svg]:size-2.5">{t.icon}</span><div className="text-xs font-medium">{t.text}</div><div className="text-[11px] text-muted">{timeAgo(t.at)} ago</div></li>
            ))}
          </ol>
        </Section>
      </div>
      {profile && <CustomerProfileDrawer customer={customer} account={account} orders={mine} catalog={catalog} onClose={() => setProfile(false)} />}
    </aside>
  )
}

function CustomerProfileDrawer({ customer, account, orders, catalog, onClose }: { customer: ICustomer; account: Account; orders: IOrder[]; catalog: IProduct[]; onClose: () => void }) {
  const { patchCustomer } = useInboxActions()
  const [note, setNote] = useState('')
  const s = useStats(orders)
  return (
    <Drawer open onClose={onClose} width="max-w-lg" title={customer.name} subtitle={`${customer.handle} · ${account.name} · customer since ${new Date(customer.joined).getFullYear()}`}>
      <div className="grid grid-cols-3 gap-px border-b border-line bg-line">{[['Lifetime value', fmtBDT(s.spent)], ['Orders', String(s.total)], ['Avg. order', fmtBDT(s.total ? s.spent / Math.max(1, orders.filter((o) => o.status !== 'cancelled').length) : 0)]].map(([l, v]) => <div key={l} className="bg-surface px-5 py-4"><div className="text-[11px] text-muted">{l}</div><div className="tabular mt-0.5 text-lg font-semibold">{v}</div></div>)}</div>
      <div className="space-y-6 p-5">
        <Section title="Contact"><div className="space-y-1.5 text-[13px]"><div className="flex items-center gap-2"><Phone className="size-3.5 text-subtle" />{customer.phone}</div><div className="flex items-center gap-2"><MapPin className="size-3.5 text-subtle" />{customer.area}, {customer.city}</div><div className="flex items-center gap-2 text-muted"><Mail className="size-3.5 text-subtle" />Email not shared on {account.platform === 'facebook' ? 'Messenger' : 'Instagram'}</div></div><p className="mt-2 text-[11px] text-subtle">Phone numbers are partially masked for privacy.</p></Section>
        <Section title="Order history">
          <ul className="space-y-2">{orders.map((o) => <li key={o.id} className="rounded-ui border border-line p-3"><div className="flex items-center gap-2"><span className="text-[13px] font-medium">{o.id}</span><Badge tone={orderTone[o.status]} dot>{cap(o.status)}</Badge><span className="tabular ml-auto text-[13px] font-medium">{fmtBDT(o.total)}</span></div><div className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Package className="size-3" />{o.items.map((i) => `${catalog.find((p) => p.id === i.productId)?.name ?? 'Product'} (${i.variant})`).join(', ')}</div><div className="mt-0.5 text-[11px] text-subtle">{fmtDate(o.date)} · {o.payment}{o.courier ? ` · ${o.courier}` : ''}</div></li>)}{orders.length === 0 && <li className="text-xs text-muted">No orders yet.</li>}</ul>
        </Section>
        <Section title="Internal notes">
          <div className="space-y-1.5">{customer.notes.map((n, i) => <p key={i} className="rounded-ui bg-warning-subtle/60 px-3 py-2 text-[13px]">{n}</p>)}</div>
          <div className="mt-2 flex gap-1.5"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a private note" aria-label="Customer note" className="h-8" /><Button size="sm" icon={<StickyNote />} disabled={!note.trim()} onClick={() => { patchCustomer(customer.id, { notes: [...customer.notes, note.trim()] }); setNote('') }}>Add</Button></div>
        </Section>
      </div>
    </Drawer>
  )
}
