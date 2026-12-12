import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Inbox as InboxIcon, Lock, X } from 'lucide-react'
import { useStore } from '../../store'
import { Button, EmptyState } from '../../components/ui'
import { AccountNavigation, type Scope } from './AccountNavigation'
import { ConversationList, noFilters, type Filters, type Sort, type Tab } from './ConversationList'
import { ChatWorkspace } from './Chat'
import { CustomerDetailsPanel } from './CustomerDetailsPanel'
import { CreateOrderDrawer } from './CreateOrderDrawer'
import { canAccess, type IProduct } from '../../data/inbox'
import { cn, sleep } from '../../lib/utils'
import { useInboxActions } from './useInbox'

const folderTitle = { all: 'All Messages', unassigned: 'Unassigned', mine: 'Assigned to Me', starred: 'Starred', archived: 'Archived' } as const

function useViewport() {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => {
    const h = () => setW(window.innerWidth)
    window.addEventListener('resize', h)
    return () => window.removeEventListener('resize', h)
  }, [])
  return w
}

export default function UnifiedInboxPage() {
  const { param, collapsed, setCollapsed } = useStore()
  const { inbox, patchConv, markRead, toast } = useInboxActions()
  const vw = useViewport()
  const mobile = vw < 768
  // Space left for the inbox after the global sidebar decides how many panels fit side by side
  const avail = vw - (vw < 1024 ? 0 : collapsed ? 60 : 248)
  const inline = avail >= 1000
  const detailsInline = avail >= 1380

  const [scope, setScope] = useState<Scope>({ kind: 'folder', id: 'all' })
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState<Filters>(noFilters)
  const [sort, setSort] = useState<Sort>('newest')
  const [loading, setLoading] = useState(false)
  const featured = inbox.conversations.find((c) => inbox.customers.find((x) => x.id === c.customerId)?.name === 'Rahim Ahmed')?.id
  const [activeId, setActiveId] = useState<string | undefined>(param && inbox.conversations.some((c) => c.id === param) ? param : mobile ? undefined : featured)
  const [stage, setStage] = useState<'list' | 'chat'>(param ? 'chat' : 'list')
  const [navOpen, setNavOpen] = useState(mobile && !param)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const prevCollapsed = useRef(collapsed)
  // Give the messaging workspace room: collapse the global sidebar while here, then restore it
  useEffect(() => {
    const prev = prevCollapsed.current
    setCollapsed(true)
    return () => setCollapsed(prev)
  }, [setCollapsed])
  useEffect(() => { if (detailsInline) setDetailsOpen(true) }, [detailsInline])
  const [order, setOrder] = useState<{ productId?: string; variant?: string } | null>(null)
  const [noteSignal, setNoteSignal] = useState(0)

  useEffect(() => {
    if (param && inbox.conversations.some((c) => c.id === param)) { setActiveId(param); setStage('chat') }
  }, [param]) // eslint-disable-line react-hooks/exhaustive-deps

  const viewAs = inbox.viewAs
  const allowed = useCallback((accId: string) => canAccess(viewAs, accId, inbox.access), [viewAs, inbox.access])
  const accessAll = inbox.access[viewAs] === 'all'
  const acct = (id: string) => inbox.accounts.find((a) => a.id === id)!
  const cust = (id: string) => inbox.customers.find((c) => c.id === id)!

  const permitted = useMemo(() => inbox.conversations.filter((c) => allowed(c.accountId)), [inbox.conversations, allowed])
  const live = (c: { archived: boolean; status: string }) => !c.archived && c.status !== 'resolved'

  const unreadByAccount = useMemo(() => {
    const m: Record<string, number> = {}
    permitted.forEach((c) => { if (live(c)) m[c.accountId] = (m[c.accountId] ?? 0) + c.unread })
    return m
  }, [permitted])
  const folderCounts = useMemo(() => ({
    all: permitted.filter(live).reduce((a, c) => a + c.unread, 0),
    unassigned: permitted.filter((c) => live(c) && !c.assigneeId).length,
    mine: permitted.filter((c) => live(c) && c.assigneeId === viewAs).reduce((a, c) => a + Math.max(c.unread, 0), 0),
    starred: permitted.filter((c) => c.starred && !c.archived).length,
    archived: permitted.filter((c) => c.archived).length,
  }), [permitted, viewAs])

  const restricted = scope.kind === 'account' && !allowed(scope.id)
  const scoped = useMemo(() => {
    if (scope.kind === 'account') return permitted.filter((c) => c.accountId === scope.id && !c.archived)
    return permitted.filter((c) => ({ all: !c.archived, unassigned: live(c) && !c.assigneeId, mine: !c.archived && c.assigneeId === viewAs, starred: c.starred && !c.archived, archived: c.archived })[scope.id])
  }, [permitted, scope, viewAs])

  const searched = useMemo(() => {
    const s = q.trim().toLowerCase()
    return scoped.filter((c) => {
      const a = acct(c.accountId)
      if (filters.platform !== 'any' && a.platform !== filters.platform) return false
      if (filters.assignee === 'me' && c.assigneeId !== viewAs) return false
      if (filters.assignee === 'none' && c.assigneeId) return false
      if (filters.starred && !c.starred) return false
      if (!s) return true
      return cust(c.customerId).name.toLowerCase().includes(s) || a.name.toLowerCase().includes(s) || c.messages.some((m) => m.text.toLowerCase().includes(s))
    })
  }, [scoped, q, filters, viewAs]) // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => ({
    all: searched.filter((c) => scope.kind === 'folder' && scope.id === 'archived' ? true : c.status !== 'resolved').length,
    unread: searched.filter((c) => c.unread > 0).length,
    pending: searched.filter((c) => c.status === 'pending').length,
    resolved: searched.filter((c) => c.status === 'resolved').length,
  }), [searched, scope])

  const items = useMemo(() => {
    const t = (c: (typeof searched)[number]) => (c.messages.at(-1)?.at ?? '')
    const base = searched.filter((c) => tab === 'all' ? (scope.kind === 'folder' && scope.id === 'archived') || c.status !== 'resolved' : tab === 'unread' ? c.unread > 0 : c.status === tab)
    return [...base].sort((a, b) => sort === 'oldest' ? t(a).localeCompare(t(b)) : sort === 'unread' ? b.unread - a.unread || t(b).localeCompare(t(a)) : t(b).localeCompare(t(a)))
  }, [searched, tab, sort, scope])

  const active = inbox.conversations.find((c) => c.id === activeId && allowed(c.accountId))
  const activeCustomer = active && cust(active.customerId)
  const activeAccount = active && acct(active.accountId)
  const business = activeAccount && inbox.businesses.find((b) => b.id === activeAccount.businessId)!
  const catalog: IProduct[] = business ? inbox.catalogs[business.id] ?? [] : []

  // Opening a conversation marks it read (also for messages that arrive while it is open)
  useEffect(() => {
    if (!active || active.unread === 0 || (mobile && stage !== 'chat')) return
    const t = setTimeout(() => markRead(active.id), 700)
    return () => clearTimeout(t)
  }, [active?.id, active?.unread, mobile, stage]) // eslint-disable-line react-hooks/exhaustive-deps

  const changeScope = async (s: Scope) => {
    setScope(s); setTab('all'); setNavOpen(false); setStage('list'); setLoading(true)
    await sleep(450)
    setLoading(false)
  }
  const refresh = async () => { setLoading(true); await sleep(700); setLoading(false); toast({ title: 'Inbox refreshed', body: 'Demo data — no live Meta sync.', tone: 'info' }) }
  const select = (id: string) => { setActiveId(id); setStage('chat'); if (!detailsInline) setDetailsOpen(false) }

  const scopeAccount = scope.kind === 'account' ? acct(scope.id) : undefined
  const title = scopeAccount ? `${scopeAccount.name} — Inbox` : folderTitle[(scope as { id: keyof typeof folderTitle }).id]
  const navProps = { accounts: inbox.accounts, scope, setScope: changeScope, unread: unreadByAccount, folderCounts }

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-surface">
      {inline && <AccountNavigation {...navProps} className="w-[232px] shrink-0 border-r border-line" />}
      {!inline && navOpen && (
        <div className="absolute inset-0 z-40 flex">
          <AccountNavigation {...navProps} className="w-full max-w-[300px] animate-slide-in border-r border-line shadow-pop" />
          <button aria-label="Close accounts" className="hidden flex-1 animate-fade-in cursor-pointer bg-overlay md:block" onClick={() => setNavOpen(false)} />
          {mobile && <Button variant="ghost" size="icon-sm" className="absolute top-3 right-3" aria-label="Close accounts" onClick={() => setNavOpen(false)}><X /></Button>}
        </div>
      )}
      <div className={cn('min-h-0 w-full md:w-auto', stage === 'chat' ? 'hidden md:flex' : 'flex')}>
        <ConversationList title={title} account={scopeAccount} items={items} customers={inbox.customers} accounts={inbox.accounts} activeId={active?.id} tab={tab} setTab={setTab} counts={counts}
          q={q} setQ={setQ} filters={filters} setFilters={setFilters} sort={sort} setSort={setSort} loading={loading} onRefresh={refresh} onSelect={select} onStar={(id) => { const c = inbox.conversations.find((x) => x.id === id)!; patchConv(id, { starred: !c.starred }) }}
          navInline={inline} onOpenNav={() => setNavOpen(true)} restricted={restricted} viewAs={viewAs} accessAll={accessAll} showAccount={scope.kind !== 'account'} onClearFilters={() => { setFilters(noFilters); setQ(''); setTab('all') }} />
      </div>
      <div className={cn('min-w-0 flex-1 flex-col bg-bg', stage === 'chat' ? 'flex' : 'hidden md:flex')}>
        {active && activeCustomer && activeAccount && business ? (
          <ChatWorkspace key="chat" conv={active} customer={activeCustomer} account={activeAccount} catalog={catalog} detailsOpen={detailsOpen} onToggleDetails={() => setDetailsOpen((o) => !o)} onBack={() => setStage('list')} onCreateOrder={(p, v) => setOrder({ productId: p?.id, variant: v })}
            canAssign={accessAll} noteSignal={noteSignal} />
        ) : restricted ? (
          <div className="grid flex-1 place-items-center"><EmptyState icon={<Lock />} title="You don’t have access to this Page" body="Page-level permissions are set by owners and managers in Team Members." action={<Button size="sm" onClick={() => changeScope({ kind: 'folder', id: 'all' })}>Back to All Messages</Button>} /></div>
        ) : (
          <div className="grid flex-1 place-items-center"><EmptyState icon={<InboxIcon />} title="Select a conversation" body="Choose a customer from the list. Replies are always sent from the Page that received the message." /></div>
        )}
      </div>
      {detailsOpen && active && activeCustomer && activeAccount && (
        detailsInline ? (
          <CustomerDetailsPanel className="w-[320px] shrink-0" conv={active} customer={activeCustomer} account={activeAccount} catalog={catalog} orders={inbox.orders.filter((o) => o.customerId === activeCustomer.id)} canAssign={accessAll} onCreateOrder={() => setOrder({})} onAddNote={() => setNoteSignal((n) => n + 1)} onClose={() => setDetailsOpen(false)} />
        ) : (
          <div className="absolute inset-0 z-30 flex justify-end">
            <button aria-label="Close customer details" className="absolute inset-0 animate-fade-in cursor-pointer bg-overlay" onClick={() => setDetailsOpen(false)} />
            <CustomerDetailsPanel className="relative w-full animate-slide-in shadow-pop md:max-w-[330px]" conv={active} customer={activeCustomer} account={activeAccount} catalog={catalog} orders={inbox.orders.filter((o) => o.customerId === activeCustomer.id)} canAssign={accessAll} onCreateOrder={() => { setDetailsOpen(false); setOrder({}) }} onAddNote={() => { setDetailsOpen(false); setNoteSignal((n) => n + 1) }} onClose={() => setDetailsOpen(false)} />
          </div>
        )
      )}
      {active && activeCustomer && activeAccount && business && (
        <CreateOrderDrawer open={!!order} onClose={() => setOrder(null)} conv={active} customer={activeCustomer} account={activeAccount} business={business} catalog={catalog} initial={order ?? undefined} />
      )}
    </div>
  )
}
