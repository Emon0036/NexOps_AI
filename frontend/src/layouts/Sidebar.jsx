import { ArrowUpRight, PanelLeftClose, Sparkles, X } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { businessPath, NAV_GROUPS } from '../app/navigation.js';
import { canOpen, ROLE_LABELS } from '../app/permissions.js';
import { useAuth } from '../features/auth/authContext.js';
import { cn } from '../shared/lib/cn.js';
import { NexLogo } from '../shared/ui/brand.jsx';
import { Button } from '../shared/ui/Button.jsx';
import { Avatar } from '../shared/ui/display.jsx';
import { BusinessSwitcher } from './BusinessSwitcher.jsx';

/**
 * Sidebar body shared by the desktop rail and the mobile drawer.
 * Only sections the current role can open are listed (UX only; the server enforces access).
 */
export function SidebarContent({ business, badges, compact = false, onCollapse, onClose }) {
  const { user } = useAuth();
  const userName = user?.name ?? '';
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => canOpen(business.role, item.section)),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="flex h-full flex-col bg-side text-side-fg">
      <div
        className={cn(
          'flex h-16 items-center px-5',
          compact ? 'justify-center px-0' : 'justify-between',
        )}
      >
        <Link
          to={businessPath(business.id)}
          className="rounded-ui"
          aria-label="NexOps AI, go to overview"
        >
          <NexLogo markOnly={compact} />
        </Link>
        {!compact && onCollapse && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-side-muted hover:bg-side-hover hover:text-side-fg"
            aria-label="Collapse sidebar"
            onClick={onCollapse}
          >
            <PanelLeftClose aria-hidden="true" />
          </Button>
        )}
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-side-muted hover:bg-side-hover hover:text-side-fg"
            aria-label="Close navigation"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className={cn('px-4 pb-2', compact && 'px-2')}>
        <BusinessSwitcher business={business} compact={compact} />
      </div>
      <nav
        className={cn('quiet-scroll flex-1 overflow-y-auto px-4 pb-4', compact && 'px-2')}
        aria-label="Main"
      >
        {groups.map((group) => (
          <div key={group.title} className="mt-5 first:mt-3">
            {compact ? (
              <div className="mx-2 mb-2 h-px bg-side-line" aria-hidden="true" />
            ) : (
              <h2 className="px-3 pb-2 text-[11px] font-semibold tracking-[0.12em] text-side-muted uppercase">
                {group.title}
              </h2>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const badge = badges[item.section];
                return (
                  <li key={item.section}>
                    <NavLink
                      to={businessPath(business.id, item.section)}
                      onClick={onClose}
                      title={compact ? item.label : undefined}
                      aria-label={compact ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'group relative flex h-10 w-full items-center gap-3 rounded-ui px-3 text-[13.5px] transition-colors',
                          compact && 'justify-center px-0',
                          isActive
                            ? 'bg-accent font-semibold text-accent-fg shadow-[0_8px_20px_-10px_rgb(210_255_87/0.7)]'
                            : 'text-side-muted hover:bg-side-hover hover:text-side-fg',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              'size-4 shrink-0',
                              isActive
                                ? 'text-accent-fg'
                                : 'text-side-muted group-hover:text-side-fg',
                            )}
                            aria-hidden="true"
                          />
                          {!compact && <span className="flex-1 truncate">{item.label}</span>}
                          {badge ? (
                            compact ? (
                              <span
                                className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-lilac"
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                className={cn(
                                  'tabular grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold',
                                  isActive
                                    ? 'bg-ink text-accent'
                                    : item.section === 'inventory'
                                      ? 'bg-amber-300 text-ink'
                                      : 'bg-primary text-white',
                                )}
                              >
                                {badge}
                                <span className="sr-only"> {badgeMeaning[item.section]}</span>
                              </span>
                            )
                          ) : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {!compact && canOpen(business.role, 'ai') && (
        <div className="px-4 pb-3">
          <Link
            to={businessPath(business.id, 'ai')}
            onClick={onClose}
            className="group relative block overflow-hidden rounded-[18px] bg-gradient-to-br from-[#7c4dff] via-primary to-[#4a1fd1] p-4 text-white"
          >
            <span
              className="absolute -top-10 -right-8 size-28 rounded-full bg-lilac/50 blur-2xl"
              aria-hidden="true"
            />
            <span className="relative flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-full bg-accent text-ink">
                <Sparkles className="size-3.5" aria-hidden="true" />
              </span>
              <span className="text-[13px] font-semibold">NexOps AI</span>
            </span>
            <span className="relative mt-2 block text-[12px] leading-snug text-white/75">
              Draft replies, check stock and get answers about your shop.
            </span>
            <span className="relative mt-3 inline-flex h-8 items-center gap-1 rounded-full bg-accent px-3 text-[12px] font-semibold text-ink transition-transform group-hover:translate-x-0.5">
              Ask AI
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </span>
          </Link>
        </div>
      )}
      <div
        className={cn(
          'mx-3 mb-3 flex items-center gap-2.5 rounded-ui bg-side-hover p-2.5',
          compact && 'mx-2 justify-center p-1.5',
        )}
      >
        <Avatar name={userName} size="md" />
        {!compact && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold">{userName}</span>
            <span className="block truncate text-[11px] text-side-muted">
              {ROLE_LABELS[business.role]}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

const badgeMeaning = {
  inbox: 'unread messages',
  orders: 'pending orders',
  inventory: 'low-stock variants',
};
