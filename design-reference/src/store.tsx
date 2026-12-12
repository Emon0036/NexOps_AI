import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import * as M from './data/mock'
import { initialInbox, type InboxState } from './data/inbox'
import { uid } from './lib/utils'

export type Route =
  | 'overview' | 'assistant' | 'inbox'
  | 'orders' | 'products' | 'inventory' | 'customers' | 'payments' | 'deliveries'
  | 'website' | 'builder' | 'integrations'
  | 'marketing' | 'calendar' | 'ads' | 'analytics'
  | 'team' | 'reports' | 'settings'

export type Stage = 'login' | 'signup' | 'forgot' | 'onboarding' | 'app'
export type Toast = { id: string; title: string; body?: string; tone?: 'success' | 'error' | 'info' }
export type StockMove = { id: string; productId: string; variant: string; delta: number; reason: string; by: string; at: string }
export type StoreConfig = {
  template: 'fashion' | 'electronics' | 'general'
  name: string
  accent: string
  subdomain: string
  published: boolean
  sections: { id: string; type: string; label: string; visible: boolean }[]
  heroTitle: string
  heroSubtitle: string
  cod: boolean
  online: boolean
  deliveryDhaka: number
  deliveryOutside: number
}
export type AISettings = {
  enabled: boolean
  language: 'Auto' | 'Bangla' | 'Banglish' | 'English'
  tone: 'Friendly' | 'Professional' | 'Warm & local' | 'Concise'
  suggestions: boolean
  approval: boolean
  escalateAfter: number
  knowledgeSync: boolean
}

type Ctx = ReturnType<typeof useProvideStore>
const StoreCtx = createContext<Ctx | null>(null)

const readHash = (): { route: Route; param?: string } => {
  const [r, p] = window.location.hash.replace('#/', '').split('/')
  return { route: (r as Route) || 'overview', param: p }
}

function useProvideStore() {
  const initial = readHash()
  const [route, setRoute] = useState<Route>(initial.route)
  const [param, setParam] = useState<string | undefined>(initial.param)
  const [stage, setStageRaw] = useState<Stage>(() => (localStorage.getItem('nx-stage') as Stage) || 'app')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('nx-theme') as 'light' | 'dark') || 'light')
  const [collapsed, setCollapsed] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [workspace, setWorkspace] = useState(M.workspaces[0])
  const [products, setProducts] = useState(M.initialProducts)
  const [orders, setOrders] = useState(M.initialOrders)
  const [customers, setCustomers] = useState(M.initialCustomers)
  const [conversations, setConversations] = useState(M.initialConversations)
  const [inbox, setInbox] = useState<InboxState>(() => initialInbox())
  const [posts, setPosts] = useState(M.initialPosts)
  const [campaigns, setCampaigns] = useState(M.initialCampaigns)
  const [integrations, setIntegrations] = useState(M.initialIntegrations)
  const [notices, setNotices] = useState(M.initialNotices)
  const [members, setMembers] = useState(M.team)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [createOrderOpen, setCreateOrderOpen] = useState<false | { customerId?: string; productId?: string; variant?: string }>(false)
  const [stockMoves, setStockMoves] = useState<StockMove[]>([
    { id: 's1', productId: 'p9', variant: 'Black / Free', delta: 40, reason: 'Restock from supplier', by: 'Mitu Akter', at: M.initialOrders[6].date },
    { id: 's2', productId: 'p1', variant: 'Black / L', delta: -1, reason: 'Order NX-10517', by: 'System', at: M.initialOrders[3].date },
    { id: 's3', productId: 'p3', variant: 'Olive / XL', delta: -3, reason: 'Damaged in storage', by: 'Sohel Rana', at: M.initialOrders[10].date },
    { id: 's4', productId: 'p7', variant: 'Rose / M', delta: 12, reason: 'Restock from supplier', by: 'Mitu Akter', at: M.initialOrders[14].date },
  ])
  const [store, setStore] = useState<StoreConfig>({
    template: 'fashion',
    name: 'Dhaka Threads',
    accent: '#3B3F9E',
    subdomain: 'dhakathreads',
    published: false,
    sections: [
      { id: 'hero', type: 'hero', label: 'Hero banner', visible: true },
      { id: 'cats', type: 'categories', label: 'Shop by category', visible: true },
      { id: 'feat', type: 'products', label: 'Featured products', visible: true },
      { id: 'trust', type: 'trust', label: 'Trust badges', visible: true },
      { id: 'news', type: 'newsletter', label: 'Newsletter', visible: false },
    ],
    heroTitle: 'Handcrafted for everyday Dhaka',
    heroSubtitle: 'Block-printed kurtis, fine cotton panjabis and Jamdani — delivered nationwide with Cash on Delivery.',
    cod: true,
    online: true,
    deliveryDhaka: 70,
    deliveryOutside: 130,
  })
  const [ai, setAI] = useState<AISettings>({
    enabled: true,
    language: 'Auto',
    tone: 'Warm & local',
    suggestions: true,
    approval: true,
    escalateAfter: 2,
    knowledgeSync: true,
  })

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem('nx-theme', theme)
  }, [theme])
  useEffect(() => {
    const onHash = () => {
      const h = readHash()
      setRoute(h.route)
      setParam(h.param)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = useCallback((r: Route, p?: string) => {
    window.location.hash = `/${r}${p ? `/${p}` : ''}`
    setRoute(r)
    setParam(p)
    setMobileNav(false)
    document.getElementById('main-scroll')?.scrollTo({ top: 0 })
  }, [])
  const setStage = useCallback((s: Stage) => {
    localStorage.setItem('nx-stage', s)
    setStageRaw(s)
  }, [])

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = uid()
    setToasts((x) => [...x, { id, tone: 'success', ...t }])
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 4200)
  }, [])

  const updateOrder = useCallback((id: string, patch: Partial<M.Order>, event?: string) => {
    setOrders((os) =>
      os.map((o) =>
        o.id === id
          ? { ...o, ...patch, timeline: event ? [...o.timeline, { status: event, at: new Date().toISOString(), by: 'Rafiq Islam' }] : o.timeline }
          : o,
      ),
    )
  }, [])

  const adjustStock = useCallback((productId: string, variantId: string, delta: number, reason: string) => {
    let label = ''
    setProducts((ps) =>
      ps.map((p) =>
        p.id !== productId
          ? p
          : {
              ...p,
              variants: p.variants.map((v) => {
                if (v.id !== variantId) return v
                label = [v.color, v.size].filter(Boolean).join(' / ')
                return { ...v, stock: Math.max(0, v.stock + delta) }
              }),
            },
      ),
    )
    setStockMoves((s) => [{ id: uid(), productId, variant: label || variantId, delta, reason, by: 'Rafiq Islam', at: new Date().toISOString() }, ...s])
  }, [])

  const addOrder = useCallback(
    (o: M.Order) => {
      setOrders((os) => [o, ...os])
      // decrement synced inventory for each line
      o.items.forEach((it) => {
        const p = M.initialProducts.find((x) => x.id === it.productId)
        const v = p?.variants.find((v) => [v.color, v.size].filter(Boolean).join(' / ') === it.variant)
        if (p && v) adjustStock(p.id, v.id, -it.qty, `Order ${o.id}`)
      })
    },
    [adjustStock],
  )

  const unread = useMemo(() => inbox.conversations.reduce((a, c) => a + (c.archived || c.status === 'resolved' ? 0 : c.unread), 0), [inbox.conversations])
  const pendingOrders = useMemo(() => orders.filter((o) => o.status === 'pending').length, [orders])

  return {
    route, param, navigate, stage, setStage, theme, setTheme, collapsed, setCollapsed, mobileNav, setMobileNav,
    workspace, setWorkspace, products, setProducts, orders, setOrders, updateOrder, addOrder, customers, setCustomers,
    conversations, setConversations, inbox, setInbox, posts, setPosts, campaigns, setCampaigns, integrations, setIntegrations,
    notices, setNotices, members, setMembers, toasts, setToasts, toast, paletteOpen, setPaletteOpen,
    createOrderOpen, setCreateOrderOpen, stockMoves, adjustStock, store, setStore, ai, setAI, unread, pendingOrders,
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const v = useProvideStore()
  return <StoreCtx.Provider value={v}>{children}</StoreCtx.Provider>
}
export function useStore() {
  const c = useContext(StoreCtx)
  if (!c) throw new Error('StoreProvider missing')
  return c
}

export const useLookup = () => {
  const { products, customers } = useStore()
  return useMemo(
    () => ({
      product: (id: string) => products.find((p) => p.id === id)!,
      customer: (id: string) => customers.find((c) => c.id === id)!,
    }),
    [products, customers],
  )
}
