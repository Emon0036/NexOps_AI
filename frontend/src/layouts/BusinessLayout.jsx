import { Building2, Info } from 'lucide-react';
import { Suspense, useCallback, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useParams } from 'react-router';
import { BusinessContext } from '../app/businessContext.js';
import { findNavItem } from '../app/navigation.js';
import { getBusiness, withMark } from '../features/businesses/businessApi.js';
import { getSampleData } from '../preview/fixtures.js';
import { Button } from '../shared/ui/Button.jsx';
import { cn } from '../shared/lib/cn.js';
import { useTheme } from '../shared/lib/useTheme.js';
import { Drawer } from '../shared/ui/Dialog.jsx';
import { useResource } from '../shared/lib/useResource.js';
import { EmptyState, ErrorState, PageSkeleton } from '../shared/ui/states.jsx';
import { SidebarContent } from './Sidebar.jsx';
import { Topbar } from './Topbar.jsx';

// Full-height workspaces that manage their own padding and scrolling.
const FULL_BLEED = new Set(['inbox']);

// Sections whose modules are not built yet: they show one fictional sample shop, clearly marked.
// Empty since Phase 08: the AI page uses real settings.
const SAMPLE_SECTIONS = new Set([]);

function SampleDataBanner({ section }) {
  return (
    <div className="flex items-center gap-2 border-b border-warning/25 bg-warning-subtle px-4 py-1.5 text-xs text-warning md:px-6">
      <Info className="size-3.5 shrink-0" aria-hidden="true" />
      <p className="min-w-0">
        <span className="font-semibold">Sample data.</span>{' '}
        {findNavItem(section)?.label ?? 'This page'} isn’t connected to your business yet, so it
        shows a fictional example shop.
      </p>
    </div>
  );
}

function LayoutMessage({ children }) {
  return <main className="grid min-h-full place-items-center bg-bg p-6">{children}</main>;
}

function UnknownBusiness() {
  return (
    <LayoutMessage>
      <EmptyState
        headingLevel="h1"
        icon={<Building2 />}
        title="Business not found"
        body="This business doesn't exist or you are not a member of it."
        action={
          <Link
            to="/businesses"
            className="inline-flex h-8 items-center rounded-ui border border-line bg-surface px-2.5 text-[13px] font-medium hover:bg-surface-2"
          >
            View your businesses
          </Link>
        }
      />
    </LayoutMessage>
  );
}

/** Shell for every /app/:businessId route: resolves the business, then renders the app frame. */
export function BusinessLayout() {
  const { businessId } = useParams();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  // Membership and role come from the server on every load (and on every API call). Keyed by the
  // business ID, so switching businesses never shows the previous one's details.
  const resource = useResource(`business:${businessId}`, (signal) =>
    getBusiness(businessId, signal),
  );
  const { setData } = resource;
  const loaded = resource.status === 'ready' ? resource.data : null;
  const business = useMemo(() => (loaded ? withMark(loaded) : null), [loaded]);
  const updateBusiness = useCallback((next) => setData(next), [setData]);
  const context = useMemo(
    () =>
      business ? { business, role: business.role, data: getSampleData(), updateBusiness } : null,
    [business, updateBusiness],
  );

  if (resource.status === 'error') {
    if (resource.error?.status === 404) return <UnknownBusiness />;
    return (
      <LayoutMessage>
        <ErrorState
          body="This business couldn't be loaded. Check your connection and try again."
          action={<Button onClick={resource.reload}>Try again</Button>}
        />
      </LayoutMessage>
    );
  }
  if (!business) {
    return (
      <div className="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8" aria-busy="true">
        <span className="sr-only" role="status">
          Loading business…
        </span>
        <PageSkeleton />
      </div>
    );
  }

  const section = pathname.split('/')[3] ?? 'overview';
  const fullBleed = FULL_BLEED.has(section);
  const badges = {};

  return (
    <BusinessContext.Provider value={context}>
      <div className="flex h-full overflow-hidden">
        <a
          href="#main-content"
          className="sr-only z-[70] rounded-ui bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <aside
          aria-label="Sidebar"
          className={cn(
            'hidden shrink-0 py-3 pl-3 transition-[width] duration-200 lg:block',
            collapsed ? 'w-[84px]' : 'w-[272px]',
          )}
        >
          <div className="h-full overflow-hidden rounded-[24px] shadow-[0_20px_50px_-24px_rgb(18_20_16/0.6)] dark:ring-1 dark:ring-white/8">
            <SidebarContent
              business={business}
              badges={badges}
              compact={collapsed}
              onCollapse={() => setCollapsed(true)}
            />
          </div>
        </aside>
        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          title="Navigation"
          side="left"
          className="max-w-[280px] bg-side lg:hidden"
        >
          <SidebarContent
            business={business}
            badges={badges}
            onClose={() => setMobileNavOpen(false)}
          />
        </Drawer>
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar
            business={business}
            section={section}
            collapsed={collapsed}
            onExpand={() => setCollapsed(false)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />
          {SAMPLE_SECTIONS.has(section) && <SampleDataBanner section={section} />}
          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              'min-h-0 flex-1 outline-none',
              fullBleed ? 'overflow-hidden' : 'overflow-y-auto',
            )}
          >
            <Suspense
              fallback={
                <div className="mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8">
                  <PageSkeleton />
                </div>
              }
            >
              {fullBleed ? (
                <div key={business.id} className="h-full">
                  <Outlet />
                </div>
              ) : (
                <div
                  key={`${business.id}:${section}`}
                  className="mx-auto w-full max-w-[1400px] animate-rise px-4 pt-2 pb-8 md:px-8"
                >
                  <Outlet />
                </div>
              )}
            </Suspense>
          </main>
        </div>
      </div>
    </BusinessContext.Provider>
  );
}
