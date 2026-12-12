import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  LayoutDashboard, Sparkles, Inbox, ShoppingCart, Package, Boxes, Users, Wallet, Truck, Globe, LayoutTemplate, Plug,
  Megaphone, CalendarDays, Target, ChartColumn, UsersRound, FileText, Settings, ChevronDown, PanelLeftClose, PanelLeft,
  Search, Bell, Moon, Sun, Check, LogOut, User, CreditCard, Plus, ChevronsUpDown, Menu as MenuIcon, X, ArrowRight,
  CornerDownLeft, MessageSquare, AlertTriangle, Bot, Zap,
} from 'lucide-react'
import { useStore, type Route } from '../store'
import { cn, timeAgo, fmtBDT } from '../lib/utils'
import { Avatar, Badge, Button, Menu, MenuItem, ProductThumb } from './ui'
import { NexLogo } from './brand'
import { workspaces, orderTotal } from '../data/mock'

type NavItem = { route: Route; label: string; icon: ReactNode; badge?: number | string }
export const routeMeta: Record<Route, { label: string; group: string }> = {
  overview: { label: 'Overview', group: 'Workspace' },
  assistant: { label: 'AI Assistant', group: 'Workspace' },
  inbox: { label: 'Unified Inbox', group: 'Workspace' },
  orders: { label: 'Orders', group: 'Commerce' },
  products: { label: 'Products', group: 'Commerce' },
  inventory: { label: 'Inventory', group: 'Commerce' },
  customers: { label: 'Customers', group: 'Commerce' },
  payments: { label: 'Payments', group: 'Commerce' },
  deliveries: { label: 'Deliveries', group: 'Commerce' },
  website: { label: 'My Website', group: 'Online Store' },
  builder: { label: 'Website Builder', group: 'Online Store' },
  integrations: { label: 'Integrations', group: 'Online Store' },
  marketing: { label: 'Marketing Studio', group: 'Marketing' },
  calendar: { label: 'Content Calendar', group: 'Marketing' },
  ads: { label: 'Ads Intelligence', group: 'Marketing' },
  analytics: { label: 'Analytics', group: 'Marketing' },
  team: { label: 'Team Members', group: 'Management' },
  reports: { label: 'Reports', group: 'Management' },
  settings: { label: 'Settings', group: 'Management' },
}

function useNavGroups() {
  const { unread, pendingOrders, products } = useStore()
  const low = products.reduce((a, p) => a + p.variants.filter((v) => v.stock <= p.lowStockAt).length, 0)
  return [
    { title: 'Workspace', items: [
      { route: 'overview', label: 'Overview', icon: <LayoutDashboard /> },
      { route: 'assistant', label: 'AI Assistant', icon: <Sparkles /> },
      { route: 'inbox', label: 'Unified Inbox', icon: <Inbox />, badge: unread || undefined },
    ] },
    { title: 'Commerce', items: [
      { route: 'orders', label: 'Orders', icon: <ShoppingCart />, badge: pendingOrders || undefined },
      { route: 'products', label: 'Products', icon: <Package /> },
      { route: 'inventory', label: 'Inventory', icon: <Boxes />, badge: low ? `${low}` : undefined },
      { route: 'customers', label: 'Customers', icon: <Users /> },
      { route: 'payments', label: 'Payments', icon: <Wallet /> },
      { route: 'deliveries', label: 'Deliveries', icon: <Truck /> },
    ] },
    { title: 'Online Store', items: [
      { route: 'website', label: 'My Website', icon: <Globe /> },
      { route: 'builder', label: 'Website Builder', icon: <LayoutTemplate /> },
      { route: 'integrations', label: 'Integrations', icon: <Plug /> },
    ] },
    { title: 'Marketing', items: [
      { route: 'marketing', label: 'Marketing Studio', icon: <Megaphone /> },
      { route: 'calendar', label: 'Content Calendar', icon: <CalendarDays /> },
      { route: 'ads', label: 'Ads Intelligence', icon: <Target /> },
      { route: 'analytics', label: 'Analytics', icon: <ChartColumn /> },
    ] },
    { title: 'Management', items: [
      { route: 'team', label: 'Team Members', icon: <UsersRound /> },
      { route: 'reports', label: 'Reports', icon: <FileText /> },
      { route: 'settings', label: 'Settings', icon: <Settings /> },
    ] },
  ] as { title: string; items: NavItem[] }[]
}

function WorkspaceSwitcher({ compact }: { compact: boolean }) {
  const { workspace, setWorkspace, toast, setStage } = useStore()
  return (
    <Menu
      align="left"
      width="w-60"
      trigger={({ toggle, open }) => (
        <button
          onClick={toggle}
          aria-expanded={open}
          aria-label="Switch workspace"
          className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-ui border border-line bg-surface p-1.5 text-left transition-colors hover:bg-surface-2', compact && 'justify-center border-transparent')}
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md text-[11px] font-bold text-white" style={{ background: workspace.color }}>
            {workspace.initials}
          </span>
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{workspace.name}</span>
                <span className="block text-[11px] text-muted">{workspace.plan} plan</span>
              </span>
              <ChevronsUpDown className="size-4 text-subtle" />
            </>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-subtle">Workspaces</div>
          {workspaces.map((w) => (
            <MenuItem
              key={w.id}
              icon={<span className="grid size-5 place-items-center rounded text-[9px] font-bold text-white" style={{ background: w.color }}>{w.initials}</span>}
              hint={w.id === workspace.id ? <Check className="size-4 text-primary" /> : null}
              onClick={() => {
                setWorkspace(w)
                close()
                toast({ title: `Switched to ${w.name}`, body: 'Demo data is shared across workspaces in this prototype.', tone: 'info' })
              }}
            >
              {w.name}
            </MenuItem>
          ))}
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<Plus />} onClick={() => { close(); setStage('onboarding') }}>Create workspace</MenuItem>
        </>
      )}
    </Menu>
  )
}

function SidebarContent({ compact }: { compact: boolean }) {
  const { route, navigate, setCollapsed, collapsed, setMobileNav } = useStore()
  const groups = useNavGroups()
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex h-14 items-center px-4', compact ? 'justify-center px-0' : 'justify-between')}>
        <button onClick={() => navigate('overview')} className="cursor-pointer" aria-label="NexOps AI home">
          <NexLogo mark={compact} />
        </button>
        {!compact && (
          <>
            <Button variant="ghost" size="icon-sm" className="hidden lg:inline-flex" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}>
              <PanelLeftClose />
            </Button>
            <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Close navigation" onClick={() => setMobileNav(false)}>
              <X />
            </Button>
          </>
        )}
      </div>
      <div className={cn('px-3 pb-3', compact && 'px-2')}>
        <WorkspaceSwitcher compact={compact} />
      </div>
      <nav className={cn('flex-1 overflow-y-auto px-3 pb-4', compact && 'px-2')} aria-label="Main">
        {groups.map((g) => (
          <div key={g.title} className="mt-3 first:mt-1">
            {!compact ? (
              <button
                onClick={() => setClosed((c) => ({ ...c, [g.title]: !c[g.title] }))}
                className="group flex w-full cursor-pointer items-center justify-between px-2 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase hover:text-muted"
                aria-expanded={!closed[g.title]}
              >
                {g.title}
                <ChevronDown className={cn('size-3 opacity-0 transition group-hover:opacity-100', closed[g.title] && '-rotate-90')} />
              </button>
            ) : (
              <div className="mx-2 mb-2 h-px bg-line first:hidden" />
            )}
            {!closed[g.title] &&
              g.items.map((it) => {
                const active = route === it.route
                return (
                  <button
                    key={it.route}
                    onClick={() => navigate(it.route)}
                    title={compact ? it.label : undefined}
                    aria-label={it.label}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-ui px-2 text-[13px] transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
                      compact && 'justify-center px-0',
                      active ? 'bg-surface font-medium text-fg shadow-[0_1px_2px_rgb(15_23_42/0.06)] ring-1 ring-line' : 'text-muted hover:bg-surface-2 hover:text-fg',
                    )}
                  >
                    <span className={cn(active ? 'text-primary' : 'text-subtle group-hover:text-muted')}>{it.icon}</span>
                    {!compact && <span className="flex-1 truncate text-left">{it.label}</span>}
                    {it.badge !== undefined &&
                      (compact ? (
                        <span className="absolute top-1 right-1.5 size-1.5 rounded-full bg-primary" />
                      ) : (
                        <span className={cn('tabular rounded-full px-1.5 text-[10.5px] leading-4 font-semibold', it.route === 'inventory' ? 'bg-warning-subtle text-warning' : 'bg-primary text-white')}>{it.badge}</span>
                      ))}
                  </button>
                )
              })}
          </div>
        ))}
      </nav>
      <div className={cn('border-t border-line p-3', compact && 'px-2')}>
        {collapsed && compact && (
          <Button variant="ghost" size="icon-sm" className="mb-2 hidden w-full lg:inline-flex" aria-label="Expand sidebar" onClick={() => setCollapsed(false)}>
            <PanelLeft />
          </Button>
        )}
        <button onClick={() => navigate('settings')} className={cn('flex w-full cursor-pointer items-center gap-2.5 rounded-ui p-1.5 text-left hover:bg-surface-2', compact && 'justify-center')} aria-label="Account settings">
          <Avatar name="Rafiq Islam" size="sm" />
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">Rafiq Islam</span>
                <span className="block truncate text-[11px] text-muted">Business Owner</span>
              </span>
              <Settings className="size-4 text-subtle" />
            </>
          )}
        </button>
      </div>
    </div>
  )
}

export function Sidebar() {
  const { collapsed, mobileNav, setMobileNav } = useStore()
  return (
    <>
      <aside className={cn('hidden shrink-0 border-r border-line bg-bg transition-[width] duration-200 lg:block', collapsed ? 'w-[60px]' : 'w-[248px]')}>
        <SidebarContent compact={collapsed} />
      </aside>
      {mobileNav && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-overlay" onClick={() => setMobileNav(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] animate-pop-in border-r border-line bg-bg">
            <SidebarContent compact={false} />
          </aside>
        </div>
      )}
    </>
  )
}

function Notifications() {
  const { notices, setNotices, navigate } = useStore()
  const unread = notices.filter((n) => !n.read).length
  const iconFor = (k: string) =>
    ({ order: <ShoppingCart />, inbox: <MessageSquare />, stock: <AlertTriangle />, ai: <Sparkles />, system: <Plug /> })[k]
  return (
    <Menu
      width="w-[min(380px,calc(100vw-1.5rem))]"
      trigger={({ toggle }) => (
        <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label={`Notifications, ${unread} unread`} className="relative">
          <Bell />
          {unread > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger ring-2 ring-bg" />}
        </Button>
      )}
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between px-3 pt-2 pb-2">
            <div className="text-[13px] font-semibold">Notifications</div>
            <button className="cursor-pointer text-xs font-medium text-primary hover:underline" onClick={() => setNotices((n) => n.map((x) => ({ ...x, read: true })))}>
              Mark all read
            </button>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {notices.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  setNotices((ns) => ns.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
                  if (n.route) navigate(n.route as Route)
                  close()
                }}
                className="flex w-full cursor-pointer items-start gap-3 rounded-ui px-3 py-2.5 text-left hover:bg-surface-2"
              >
                <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-md [&_svg]:size-3.5', n.kind === 'stock' ? 'bg-warning-subtle text-warning' : n.kind === 'ai' ? 'bg-primary-subtle text-primary' : n.kind === 'system' ? 'bg-danger-subtle text-danger' : 'bg-surface-2 text-muted')}>
                  {iconFor(n.kind)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium">{n.title}</span>
                    {!n.read && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">{n.body}</span>
                  <span className="mt-1 block text-[11px] text-subtle">{timeAgo(n.at)} ago</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Menu>
  )
}

export function Topbar() {
  const { route, theme, setTheme, navigate, setPaletteOpen, setMobileNav, setStage, collapsed, setCollapsed } = useStore()
  const meta = routeMeta[route] ?? routeMeta.overview
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg/85 px-4 backdrop-blur-md md:px-6">
      <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open navigation" onClick={() => setMobileNav(true)}>
        <MenuIcon />
      </Button>
      {collapsed && (
        <Button variant="ghost" size="icon-sm" className="hidden lg:inline-flex" aria-label="Expand sidebar" onClick={() => setCollapsed(false)}>
          <PanelLeft />
        </Button>
      )}
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <span className="hidden text-muted sm:inline">{meta.group}</span>
        <span className="hidden text-subtle sm:inline">/</span>
        <span className="truncate font-medium">{meta.label}</span>
      </nav>
      <div className="flex-1" />
      <button
        onClick={() => setPaletteOpen(true)}
        className="hidden h-8 w-64 cursor-pointer items-center gap-2 rounded-ui border border-line bg-surface px-2.5 text-[13px] text-subtle transition-colors hover:border-line-strong md:flex"
        aria-label="Search (Ctrl+K)"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search orders, products…</span>
        <kbd className="rounded border border-line bg-surface-2 px-1.5 font-sans text-[10.5px] text-muted">Ctrl K</kbd>
      </button>
      <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Search" onClick={() => setPaletteOpen(true)}>
        <Search />
      </Button>
      <Button variant="subtle" size="sm" icon={<Sparkles />} onClick={() => navigate('assistant')} className="hidden sm:inline-flex">
        Ask AI
      </Button>
      <Notifications />
      <Button variant="ghost" size="icon-sm" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <Sun /> : <Moon />}
      </Button>
      <Menu
        trigger={({ toggle }) => (
          <button onClick={toggle} className="cursor-pointer rounded-full" aria-label="Account menu">
            <Avatar name="Rafiq Islam" size="sm" />
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="px-2.5 py-2">
              <div className="text-[13px] font-medium">Rafiq Islam</div>
              <div className="text-xs text-muted">rafiq@dhakathreads.com</div>
            </div>
            <div className="my-1 h-px bg-line" />
            <MenuItem icon={<User />} onClick={() => { close(); navigate('settings', 'account') }}>Account settings</MenuItem>
            <MenuItem icon={<CreditCard />} onClick={() => { close(); navigate('settings', 'billing') }}>Subscription & billing</MenuItem>
            <MenuItem icon={<Zap />} onClick={() => { close(); setStage('onboarding') }}>Replay onboarding</MenuItem>
            <div className="my-1 h-px bg-line" />
            <MenuItem icon={<LogOut />} danger onClick={() => { close(); setStage('login') }}>Sign out</MenuItem>
          </>
        )}
      </Menu>
    </header>
  )
}

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, navigate, products, orders, customers, inbox, setCreateOrderOpen } = useStore()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [setPaletteOpen])
  useEffect(() => {
    if (paletteOpen) {
      setQ('')
      setIdx(0)
      setTimeout(() => inputRef.current?.focus(), 10)
    }
  }, [paletteOpen])

  const results = useMemo(() => {
    const s = q.toLowerCase().trim()
    const cust = (id: string) => customers.find((c) => c.id === id)!
    type R = { group: string; label: string; sub?: string; icon: ReactNode; run: () => void }
    const out: R[] = []
    const pages = Object.entries(routeMeta)
      .filter(([, m]) => !s || m.label.toLowerCase().includes(s))
      .slice(0, s ? 5 : 6)
    out.push({ group: 'Actions', label: 'Create order', icon: <Plus />, run: () => setCreateOrderOpen({}) })
    out.push({ group: 'Actions', label: 'Ask NexOps AI', sub: s ? `“${q}”` : undefined, icon: <Bot />, run: () => navigate('assistant', s ? encodeURIComponent(q) : undefined) })
    pages.forEach(([r, m]) => out.push({ group: 'Pages', label: m.label, sub: m.group, icon: <ArrowRight />, run: () => navigate(r as Route) }))
    if (s) {
      orders.filter((o) => o.id.toLowerCase().includes(s) || cust(o.customerId).name.toLowerCase().includes(s)).slice(0, 4)
        .forEach((o) => out.push({ group: 'Orders', label: o.id, sub: `${cust(o.customerId).name} · ${fmtBDT(orderTotal(o))}`, icon: <ShoppingCart />, run: () => navigate('orders', o.id) }))
      products.filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)).slice(0, 4)
        .forEach((p) => out.push({ group: 'Products', label: p.name, sub: p.sku, icon: <ProductThumb p={p} size="sm" className="!size-5" />, run: () => navigate('products', p.id) }))
      customers.filter((c) => c.name.toLowerCase().includes(s)).slice(0, 4)
        .forEach((c) => out.push({ group: 'Customers', label: c.name, sub: `${c.area}, ${c.city}`, icon: <Avatar name={c.name} hue={c.hue} size="xs" />, run: () => navigate('customers', c.id) }))
      inbox.conversations.filter((cv) => { const ic = inbox.customers.find((x) => x.id === cv.customerId); return !!ic && (ic.name.toLowerCase().includes(s) || cv.messages.some((m) => m.text.toLowerCase().includes(s))) }).slice(0, 4)
        .forEach((cv) => { const ic = inbox.customers.find((x) => x.id === cv.customerId)!; const ac = inbox.accounts.find((a) => a.id === cv.accountId)!; out.push({ group: 'Conversations', label: ic.name, sub: `${ac.name} · ${cv.messages.at(-1)!.text}`, icon: <MessageSquare />, run: () => navigate('inbox', cv.id) }) })
    }
    return out
  }, [q, orders, products, customers, inbox, navigate, setCreateOrderOpen])

  if (!paletteOpen) return null
  const run = (i: number) => {
    results[i]?.run()
    setPaletteOpen(false)
  }
  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center px-4 pt-[12vh]">
      <div className="absolute inset-0 animate-fade-in bg-overlay backdrop-blur-[2px]" onClick={() => setPaletteOpen(false)} />
      <div role="dialog" aria-label="Command palette" className="relative w-full max-w-xl animate-pop-in overflow-hidden rounded-card border border-line bg-surface shadow-pop">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 text-subtle" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setIdx(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(results.length - 1, i + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
              if (e.key === 'Enter') run(idx)
              if (e.key === 'Escape') setPaletteOpen(false)
            }}
            placeholder="Search products, orders, customers, conversations, pages…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
            aria-label="Command search"
          />
          <kbd className="rounded border border-line px-1.5 text-[10.5px] text-muted">Esc</kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {results.map((r, i) => {
            const header = r.group !== lastGroup ? ((lastGroup = r.group), <div key={`h${r.group}`} className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-subtle">{r.group}</div>) : null
            return (
              <div key={`${r.group}${r.label}${i}`}>
                {header}
                <button
                  onMouseEnter={() => setIdx(i)}
                  onClick={() => run(i)}
                  className={cn('flex w-full cursor-pointer items-center gap-3 rounded-ui px-2.5 py-2 text-left [&_svg]:size-4', i === idx ? 'bg-surface-2' : '')}
                >
                  <span className="grid size-5 place-items-center text-muted">{r.icon}</span>
                  <span className="truncate text-[13px] font-medium">{r.label}</span>
                  {r.sub && <span className="truncate text-xs text-muted">{r.sub}</span>}
                  <span className="flex-1" />
                  {i === idx && <CornerDownLeft className="text-subtle" />}
                </button>
              </div>
            )
          })}
          {results.length === 0 && <div className="py-10 text-center text-[13px] text-muted">No results for “{q}”</div>}
        </div>
        <div className="flex items-center gap-4 border-t border-line bg-surface-2/50 px-4 py-2 text-[11px] text-muted">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span className="flex-1" />
          <Badge tone="primary">NexOps</Badge>
        </div>
      </div>
    </div>
  )
}
