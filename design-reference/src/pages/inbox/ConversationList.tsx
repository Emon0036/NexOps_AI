import { useState } from 'react'
import { ChevronDown, Filter, UserPlus, Menu as MenuIcon, RefreshCw, Search, Star, Inbox as InboxIcon, Lock, ShieldAlert, Paperclip } from 'lucide-react'
import { Avatar, Button, EmptyState, Menu, Segmented, Select, Skeleton, Toggle } from '../../components/ui'
import { AccountAvatar } from './AccountNavigation'
import { FacebookMark, InstagramMark } from '../../components/brand'
import { type Account, type IConversation, type ICustomer } from '../../data/inbox'
import { cn, timeAgo } from '../../lib/utils'
import { team } from '../../data/mock'

export type Tab = 'all' | 'unread' | 'pending' | 'resolved'
export type Sort = 'newest' | 'oldest' | 'unread'
export type Filters = { platform: 'any' | 'facebook' | 'instagram'; assignee: 'any' | 'me' | 'none'; starred: boolean }
export const noFilters: Filters = { platform: 'any', assignee: 'any', starred: false }

const statusDot: Record<IConversation['status'], string> = { open: 'bg-info', pending: 'bg-warning', resolved: 'bg-success' }
const statusLabel: Record<IConversation['status'], string> = { open: 'Open', pending: 'Pending', resolved: 'Resolved' }

export function InboxFilters({ filters, setFilters, sort, setSort }: { filters: Filters; setFilters: (f: Filters) => void; sort: Sort; setSort: (s: Sort) => void }) {
  const active = (filters.platform !== 'any' ? 1 : 0) + (filters.assignee !== 'any' ? 1 : 0) + (filters.starred ? 1 : 0) + (sort !== 'newest' ? 1 : 0)
  return (
    <Menu width="w-72" trigger={({ toggle }) => (
      <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label={`Filter and sort${active ? `, ${active} active` : ''}`} title="Filter & sort" className="relative"><Filter />{active > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />}</Button>
    )}>
      {() => (
        <div className="space-y-4 p-3">
          <div><div className="mb-1.5 text-xs font-medium">Sort by</div>
            <Segmented value={sort} onChange={setSort} size="sm" className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }, { value: 'unread', label: 'Unread' }]} /></div>
          <div><div className="mb-1.5 text-xs font-medium">Platform</div>
            <Segmented value={filters.platform} onChange={(v) => setFilters({ ...filters, platform: v })} size="sm" className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'any', label: 'Any' }, { value: 'facebook', label: 'Facebook' }, { value: 'instagram', label: 'Instagram' }]} /></div>
          <div><div className="mb-1.5 text-xs font-medium">Assignee</div>
            <Select value={filters.assignee} onChange={(e) => setFilters({ ...filters, assignee: e.target.value as Filters['assignee'] })} aria-label="Assignee filter"><option value="any">Anyone</option><option value="me">Assigned to me</option><option value="none">Unassigned</option></Select></div>
          <div className="flex items-center justify-between text-[13px]">Starred only<Toggle checked={filters.starred} onChange={(v) => setFilters({ ...filters, starred: v })} label="Starred only" /></div>
          {active > 0 && <Button size="xs" variant="ghost" onClick={() => { setFilters(noFilters); setSort('newest') }}>Reset</Button>}
        </div>
      )}
    </Menu>
  )
}

function ConversationItem({ conv, customer, account, active, showAccount, onClick, onStar }: { conv: IConversation; customer: ICustomer; account: Account; active: boolean; showAccount: boolean; onClick: () => void; onStar: () => void }) {
  const last = [...conv.messages].reverse().find((m) => m.from !== 'note' && m.from !== 'system') ?? conv.messages.at(-1)!
  const unread = conv.unread > 0
  const preview = last.text || (last.attachment ? `Photo · ${last.attachment.name}` : '')
  const asg = team.find((m) => m.id === conv.assigneeId)
  return (
    <div role="button" tabIndex={0} onClick={onClick} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick())} aria-current={active ? 'true' : undefined}
      className={cn('group relative flex w-full cursor-pointer gap-3 border-b border-line/60 px-4 py-3.5 text-left transition-colors', active ? 'bg-surface-2' : 'hover:bg-surface-2/50')}>
      <span className="relative mt-0.5 h-fit shrink-0"><Avatar name={customer.name} hue={customer.hue} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-[13.5px]', unread ? 'font-medium text-fg' : 'text-fg/80')}>{customer.name}</span>
          {conv.starred && <Star className="size-3 shrink-0 fill-warning text-warning" />}
          <span className={cn('shrink-0 text-[11px]', unread ? 'text-primary' : 'text-subtle')}>{timeAgo(last.at)}</span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-[12.5px]', unread ? 'text-fg/90' : 'text-muted')}>{last.from === 'agent' && <span className="text-subtle">You: </span>}{preview}</span>
          {unread && <span className="tabular grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-primary-subtle px-1 text-[10.5px] font-medium text-primary">{conv.unread}</span>}
        </div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-subtle">
          {account.platform === 'facebook' ? <FacebookMark className="size-3" /> : <InstagramMark className="size-3" />}
          <span className="truncate">{showAccount ? account.name : account.platform === 'facebook' ? 'Messenger' : 'Instagram DM'}</span>
          <span className="flex-1" />
          {conv.status !== 'open' && <span className={cn('shrink-0', conv.status === 'pending' ? 'text-warning' : 'text-success')}>{statusLabel[conv.status]}</span>}
          {asg && <Avatar name={asg.name} hue={asg.hue} size="xs" className="!size-4 !text-[7px]" />}
        </div>
      </div>
      <button aria-label={conv.starred ? 'Unstar conversation' : 'Star conversation'} onClick={(e) => { e.stopPropagation(); onStar() }} className="absolute top-2.5 right-12 hidden size-6 cursor-pointer place-items-center rounded text-subtle hover:text-warning group-hover:grid"><Star className={cn('size-3.5', conv.starred && 'fill-warning text-warning')} /></button>
    </div>
  )
}

export function ConversationList(p: {
  title: string; account?: Account; items: IConversation[]; customers: ICustomer[]; accounts: Account[]; activeId?: string; tab: Tab; setTab: (t: Tab) => void; counts: Record<Tab, number>
  q: string; setQ: (q: string) => void; filters: Filters; setFilters: (f: Filters) => void; sort: Sort; setSort: (s: Sort) => void; loading: boolean; onRefresh: () => void
  onSelect: (id: string) => void; onStar: (id: string) => void; onOpenNav: () => void; restricted: boolean; viewAs: string; accessAll: boolean; showAccount: boolean; onClearFilters: () => void; navInline: boolean
}) {
  const cust = (id: string) => p.customers.find((c) => c.id === id)!
  const acct = (id: string) => p.accounts.find((a) => a.id === id)!
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  // Group only the default view so busy inboxes read as two calm sections
  const needsReply = (c: IConversation) => c.status === 'open' && ([...c.messages].reverse().find((m) => m.from === 'customer' || m.from === 'agent')?.from === 'customer')
  const split = p.tab === 'all' && p.sort === 'newest' && p.items.some(needsReply) && p.items.some((c) => !needsReply(c))
  const groups = split ? [{ key: 'new', label: 'Needs reply', items: p.items.filter(needsReply) }, { key: 'rest', label: 'Earlier', items: p.items.filter((c) => !needsReply(c)) }] : [{ key: 'all', label: '', items: p.items }]
  return (
    <section className="flex min-h-0 w-full shrink-0 flex-col border-r border-line bg-surface md:w-[340px]" aria-label="Conversations">
      <div className="space-y-3 border-b border-line/60 px-4 pt-4">
        <div className="flex items-center gap-2">
          {!p.navInline && <Button variant="ghost" size="icon-sm" className="-ml-1.5" aria-label="Open accounts" onClick={p.onOpenNav}><MenuIcon /></Button>}
          {p.account && <AccountAvatar account={p.account} size="md" badge={false} />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] leading-tight font-medium">{p.title}</h2>
            <p className="mt-0.5 truncate text-xs text-muted">{p.account ? (p.account.status === 'error' ? 'Connection problem' : p.account.platform === 'facebook' ? 'Facebook Page' : 'Instagram') : `${p.items.length} conversations`}</p>
          </div>
          <InboxFilters filters={p.filters} setFilters={p.setFilters} sort={p.sort} setSort={p.setSort} />
          <Button variant="ghost" size="icon-sm" aria-label="Refresh conversations" title="Refresh" onClick={p.onRefresh}><RefreshCw className={p.loading ? 'animate-spin' : ''} /></Button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
          <input value={p.q} onChange={(e) => p.setQ(e.target.value)} placeholder="Search customers or messages" aria-label="Search conversations" className="h-9 w-full rounded-ui border border-transparent bg-surface-2 pr-3 pl-9 text-[13px] outline-none placeholder:text-subtle focus:border-line-strong focus:bg-surface" />
        </div>
        <div role="tablist" className="flex gap-5">
          {(['all', 'unread', 'pending', 'resolved'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={p.tab === t} onClick={() => p.setTab(t)} className={cn('-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-[13px] font-medium capitalize transition-colors', p.tab === t ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg')}>
              {t}{t === 'unread' && p.counts.unread > 0 && <span className="tabular text-[11px] text-primary">{p.counts.unread}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto">
        {p.restricted ? (
          <EmptyState icon={<Lock />} title="Access restricted" body={`${p.account?.name ?? 'This Page'} isn’t assigned to your role. Ask an owner or manager to grant Page access.`} />
        ) : p.loading ? (
          Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex gap-3 border-b border-line px-3.5 py-3"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-5/6" /><Skeleton className="h-3 w-2/3" /></div></div>
          ))
        ) : p.items.length === 0 ? (
          <EmptyState icon={<InboxIcon />} title={p.q ? 'No matches' : 'Nothing here'} body={p.q ? `No conversations match “${p.q}”.` : 'No conversations match these filters.'} action={<Button size="sm" onClick={p.onClearFilters}>Clear filters</Button>} />
        ) : (
          <div key={p.title + p.tab} className="animate-fade-in">
            {groups.map((g) => (
              <div key={g.key}>
                {groups.length > 1 && (
                  <button onClick={() => setClosed((c) => ({ ...c, [g.key]: !c[g.key] }))} aria-expanded={!closed[g.key]} className="flex w-full cursor-pointer items-center gap-1.5 px-4 pt-3 pb-1.5 text-[11px] text-subtle hover:text-muted">
                    <ChevronDown className={cn('size-3 transition-transform', closed[g.key] && '-rotate-90')} />{g.label}<span className="tabular">· {g.items.length}</span>
                  </button>
                )}
                {!closed[g.key] && g.items.map((c) => <ConversationItem key={c.id} conv={c} customer={cust(c.customerId)} account={acct(c.accountId)} active={c.id === p.activeId} showAccount={p.showAccount} onClick={() => p.onSelect(c.id)} onStar={() => p.onStar(c.id)} />)}
              </div>
            ))}
          </div>
        )}
      </div>
      {!p.accessAll && !p.restricted && <div className="flex items-center gap-1.5 border-t border-line bg-surface-2/50 px-3.5 py-2 text-[11px] text-muted"><ShieldAlert className="size-3.5" />Showing only Pages you can access</div>}
    </section>
  )
}
