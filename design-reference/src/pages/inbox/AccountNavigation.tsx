import { useMemo, useState } from 'react'
import { Inbox, UserX, UserCheck, Star, Archive, ChevronDown, Plus, Search, AlertTriangle, Lock, ShieldCheck, Check, Loader2 } from 'lucide-react'
import { Badge, Button, Field, Input, Menu, MenuItem, Modal, Avatar, Segmented } from '../../components/ui'
import { FacebookMark, InstagramMark } from '../../components/brand'
import { canAccess, type Account, type Platform } from '../../data/inbox'
import { team } from '../../data/mock'
import { cn, sleep, uid } from '../../lib/utils'
import { useInboxActions } from './useInbox'

export type Scope = { kind: 'folder'; id: 'all' | 'unassigned' | 'mine' | 'starred' | 'archived' } | { kind: 'account'; id: string }

export function AccountAvatar({ account, size = 'md', badge = true }: { account: Pick<Account, 'name' | 'hue' | 'platform'>; size?: 'xs' | 'sm' | 'md' | 'lg'; badge?: boolean }) {
  const dim = { xs: 'size-4 rounded text-[7px]', sm: 'size-6 rounded-md text-[9px]', md: 'size-8 rounded-lg text-[11px]', lg: 'size-10 rounded-[10px] text-sm' }[size]
  const ini = account.name.replace(/ IG$/, '').split(' ').map((w) => w[0]).join('').slice(0, 2)
  return (
    <span className="relative inline-flex shrink-0">
      <span className={cn('grid place-items-center font-bold', dim)} style={{ background: `hsl(${account.hue} 65% 92%)`, color: `hsl(${account.hue} 50% 30%)` }} aria-hidden>{ini}</span>
      {badge && <span className="absolute -right-1 -bottom-1 grid rounded-full bg-surface p-px ring-1 ring-surface">{account.platform === 'facebook' ? <FacebookMark className={size === 'xs' ? 'size-2.5' : 'size-3'} /> : <InstagramMark className={size === 'xs' ? 'size-2.5' : 'size-3'} />}</span>}
    </span>
  )
}

const Count = ({ n, tone = 'primary' }: { n: number; tone?: 'primary' | 'muted' }) =>
  n > 0 ? <span className={cn('tabular text-[11px]', tone === 'primary' ? 'font-medium text-primary' : 'text-subtle')}>{n > 99 ? '99+' : n}</span> : null

function AccountListItem({ account, active, unread, locked, onClick }: { account: Account; active: boolean; unread: number; locked: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-current={active ? 'true' : undefined} title={locked ? 'You do not have access to this Page' : account.name}
      className={cn('group relative flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-ui px-2 text-left text-[13px] transition-colors', active ? 'bg-surface-2 font-medium text-fg' : 'text-muted hover:bg-surface-2/60 hover:text-fg', locked && 'opacity-60')}>
      <AccountAvatar account={account} size="sm" badge={false} />
      <span className={cn('min-w-0 flex-1 truncate', active && 'text-fg')}>{account.name}</span>
      {locked ? <Lock className="size-3.5 text-subtle" /> : account.status === 'error' ? <AlertTriangle className="size-3.5 text-danger" aria-label="Connection problem" /> : <Count n={unread} />}
    </button>
  )
}

function AccountGroup({ title, platform, accounts, scope, setScope, unread, allowed, open, onToggle, searching }: { title: string; platform: Platform; accounts: Account[]; scope: Scope; setScope: (s: Scope) => void; unread: Record<string, number>; allowed: (id: string) => boolean; open: boolean; onToggle: () => void; searching: boolean }) {
  const total = accounts.reduce((a, x) => a + (allowed(x.id) ? unread[x.id] ?? 0 : 0), 0)
  if (searching && accounts.length === 0) return null
  return (
    <div className="mt-3">
      <button onClick={onToggle} aria-expanded={open} className="group flex w-full cursor-pointer items-center gap-1.5 px-2 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase hover:text-muted">
        <ChevronDown className={cn('size-3 transition-transform', !open && '-rotate-90')} />
        {platform === 'facebook' ? <FacebookMark className="size-3" /> : <InstagramMark className="size-3" />}
        <span className="flex-1 text-left">{title} ({accounts.length})</span>
        {!open && <Count n={total} tone="muted" />}
      </button>
      {open && <div className="space-y-0.5 animate-fade-in">{accounts.map((a) => <AccountListItem key={a.id} account={a} active={scope.kind === 'account' && scope.id === a.id} unread={unread[a.id] ?? 0} locked={!allowed(a.id)} onClick={() => setScope({ kind: 'account', id: a.id })} />)}</div>}
    </div>
  )
}

export function AccountNavigation({ accounts, scope, setScope, unread, folderCounts, className }: { accounts: Account[]; scope: Scope; setScope: (s: Scope) => void; unread: Record<string, number>; folderCounts: Record<string, number>; className?: string }) {
  const { inbox, setViewAs } = useInboxActions()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState({ facebook: true, instagram: false })
  const [add, setAdd] = useState(false)
  const allowed = (id: string) => canAccess(inbox.viewAs, id, inbox.access)
  const filtered = useMemo(() => accounts.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())), [accounts, q])
  const me = team.find((m) => m.id === inbox.viewAs)!
  const folders = [
    { id: 'all', label: 'All Messages', icon: <Inbox /> },
    { id: 'unassigned', label: 'Unassigned', icon: <UserX /> },
    { id: 'mine', label: 'Assigned to Me', icon: <UserCheck /> },
    { id: 'starred', label: 'Starred', icon: <Star /> },
    { id: 'archived', label: 'Archived', icon: <Archive /> },
  ] as const
  const fb = filtered.filter((a) => a.platform === 'facebook')
  const ig = filtered.filter((a) => a.platform === 'instagram')

  return (
    <nav className={cn('flex min-h-0 flex-col bg-bg', className)} aria-label="Inbox accounts">
      <div className="space-y-3 px-3 pt-3.5 pb-3">
        <div className="flex items-center justify-between px-1">
          <h1 className="text-[15px] font-medium tracking-tight">Inbox</h1>
          <Menu width="w-64" trigger={({ toggle }) => (
            <button onClick={toggle} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pr-2 pl-0.5 text-[11px] text-muted hover:bg-surface-2" aria-label="View inbox as another team member">
              <Avatar name={me.name} hue={me.hue} size="xs" />{me.name.split(' ')[0]}<ChevronDown className="size-3" />
            </button>
          )}>
            {(close) => (
              <>
                <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">View inbox as (access demo)</div>
                {['u1', 'u4', 'u5'].map((id) => { const m = team.find((x) => x.id === id)!; return (
                  <MenuItem key={id} icon={<Avatar name={m.name} hue={m.hue} size="xs" />} hint={inbox.viewAs === id ? <Check className="size-4 text-primary" /> : undefined} onClick={() => { setViewAs(id); setScope({ kind: 'folder', id: 'all' }); close() }}>
                    <span className="block leading-tight">{m.name}<span className="block text-[11px] text-muted">{m.role}{inbox.access[id] === 'all' ? ' · All Pages' : ` · ${(inbox.access[id] as string[]).length} Pages`}</span></span>
                  </MenuItem>) })}
              </>
            )}
          </Menu>
        </div>
        <div className="space-y-0.5">
          {folders.map((f) => {
            const active = scope.kind === 'folder' && scope.id === f.id
            return (
              <button key={f.id} onClick={() => setScope({ kind: 'folder', id: f.id })} aria-current={active ? 'true' : undefined}
                className={cn('relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-ui px-2 text-left text-[13px] transition-colors [&_svg]:size-4', active ? 'bg-surface-2 font-medium text-fg' : 'text-muted hover:bg-surface-2/60 hover:text-fg')}>
                <span className={active ? 'text-primary' : 'text-subtle'}>{f.icon}</span>
                <span className="flex-1">{f.label}</span>
                <Count n={folderCounts[f.id] ?? 0} tone="muted" />
              </button>
            )
          })}
        </div>
      </div>
      <div className="px-3 pt-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a Page or account" aria-label="Search connected accounts" className="h-8 w-full rounded-ui border border-transparent bg-surface-2 pr-2 pl-8 text-[12.5px] outline-none placeholder:text-subtle focus:border-line-strong focus:bg-surface" />
        </div>
      </div>
      <div className="quiet-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <AccountGroup title="Facebook Pages" platform="facebook" accounts={fb} scope={scope} setScope={setScope} unread={unread} allowed={allowed} open={open.facebook || !!q} onToggle={() => setOpen((o) => ({ ...o, facebook: !o.facebook }))} searching={!!q} />
        <AccountGroup title="Instagram Accounts" platform="instagram" accounts={ig} scope={scope} setScope={setScope} unread={unread} allowed={allowed} open={open.instagram || !!q || (scope.kind === 'account' && accounts.find((a) => a.id === scope.id)?.platform === 'instagram')} onToggle={() => setOpen((o) => ({ ...o, instagram: !o.instagram }))} searching={!!q} />
        {q && filtered.length === 0 && <p className="px-2 py-6 text-center text-xs text-muted">No connected account matches “{q}”.</p>}
      </div>
      <div className="p-3 pt-1">
        <Button variant="ghost" size="sm" className="w-full justify-start text-muted" icon={<Plus />} onClick={() => setAdd(true)}>Add account</Button>
      </div>
      {add && <AddAccountModal onClose={() => setAdd(false)} onAdded={(a) => setScope({ kind: 'account', id: a.id })} />}
    </nav>
  )
}

function AddAccountModal({ onClose, onAdded }: { onClose: () => void; onAdded: (a: Account) => void }) {
  const { addAccount, toast } = useInboxActions()
  const [platform, setPlatform] = useState<Platform>('facebook')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    await sleep(1300)
    const a: Account = { id: uid('acct-').toLowerCase(), platform, name: name.trim(), handle: platform === 'facebook' ? `facebook.com/${name.toLowerCase().replace(/\s/g, '')}` : `@${name.toLowerCase().replace(/\s/g, '.')}`, businessId: uid('biz-').toLowerCase(), hue: Math.floor(Math.random() * 360), status: 'connected', lastSynced: new Date().toISOString() }
    addAccount(a)
    toast({ title: `${a.name} connected (demo)`, body: 'No real Meta authorization was requested.' })
    onAdded(a)
    onClose()
  }
  return (
    <Modal open onClose={onClose} size="sm" title="Add a connected account" desc="Connect another Facebook Page or Instagram business account."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={name.trim().length < 2} loading={busy} onClick={submit}>{busy ? 'Connecting…' : 'Connect (demo)'}</Button></>}>
      <div className="space-y-4">
        <Segmented value={platform} onChange={setPlatform} className="flex w-full [&>button]:flex-1 [&>button]:justify-center" options={[{ value: 'facebook', label: <><FacebookMark className="size-3.5" />Facebook Page</> }, { value: 'instagram', label: <><InstagramMark className="size-3.5" />Instagram</> }]} />
        <Field label="Page / account name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dhaka Threads Outlet" autoFocus /></Field>
        <p className="flex items-start gap-2 rounded-ui bg-surface-2/60 p-2.5 text-xs text-muted">{busy ? <Loader2 className="mt-0.5 size-3.5 animate-spin" /> : <ShieldCheck className="mt-0.5 size-3.5" />}Simulated connection. In production this opens Meta’s authorization flow and subscribes to webhooks.</p>
        <Badge>New accounts start with an empty catalog</Badge>
      </div>
    </Modal>
  )
}
