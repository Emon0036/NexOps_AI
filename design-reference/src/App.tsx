import { StoreProvider, useStore, type Route } from './store'
import { CommandPalette, Sidebar, Topbar } from './components/Shell'
import { Toaster } from './components/ui'
import Overview from './pages/Overview'
import InboxPage from './pages/inbox'
import OrdersPage, { CreateOrderModal } from './pages/Orders'
import AssistantPage from './pages/Assistant'
import { ProductsPage, InventoryPage } from './pages/Products'
import CustomersPage from './pages/Customers'
import PaymentsPage from './pages/Payments'
import DeliveriesPage from './pages/Deliveries'
import IntegrationsPage from './pages/Integrations'
import { MyWebsitePage, BuilderPage } from './pages/Website'
import { MarketingPage, CalendarPage } from './pages/Marketing'
import AdsPage from './pages/Ads'
import { ReportsPage, AnalyticsPage } from './pages/Reports'
import TeamPage from './pages/Team'
import SettingsPage from './pages/Settings'
import AuthFlow from './pages/Auth'
import { cn } from './lib/utils'

const pages: Record<Route, () => React.ReactNode> = {
  overview: Overview,
  assistant: AssistantPage,
  inbox: InboxPage,
  orders: OrdersPage,
  products: ProductsPage,
  inventory: InventoryPage,
  customers: CustomersPage,
  payments: PaymentsPage,
  deliveries: DeliveriesPage,
  website: MyWebsitePage,
  builder: BuilderPage,
  integrations: IntegrationsPage,
  marketing: MarketingPage,
  calendar: CalendarPage,
  ads: AdsPage,
  analytics: AnalyticsPage,
  team: TeamPage,
  reports: ReportsPage,
  settings: SettingsPage,
}
// Full-bleed workspaces manage their own height and padding.
const fullBleed: Route[] = ['inbox', 'builder', 'assistant']

function AppShell() {
  const { route, stage } = useStore()
  if (stage !== 'app') return <AuthFlow />
  const Page = pages[route] ?? Overview
  const bleed = fullBleed.includes(route)
  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main id="main-scroll" className={cn('min-h-0 flex-1', bleed ? 'overflow-hidden' : 'overflow-y-auto')}>
          {bleed ? (
            <Page key={route} />
          ) : (
            <div key={route} className="mx-auto w-full max-w-[1400px] animate-rise px-4 py-6 md:px-8 md:py-7">
              <Page />
            </div>
          )}
        </main>
      </div>
      <CommandPalette />
      <CreateOrderModal />
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <AppShell />
      <Toaster />
    </StoreProvider>
  )
}
