import { PanelLeftClose, X } from 'lucide-react';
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
    <div className="flex h-full flex-col">
      <div
        className={cn(
          'flex h-16 shrink-0 items-center px-4',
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
          <Button variant="ghost" size="icon-sm" aria-label="Collapse sidebar" onClick={onCollapse}>
            <PanelLeftClose aria-hidden="true" />
          </Button>
        )}
        {onClose && (
          <Button variant="ghost" size="icon-sm" aria-label="Close navigation" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className={cn('px-3 pb-3', compact && 'px-2')}>
        <BusinessSwitcher business={business} compact={compact} />
      </div>
      <nav className={cn('flex-1 overflow-y-auto px-3 pb-4', compact && 'px-2')} aria-label="Main">
        {groups.map((group) => (
          <div key={group.title} className="mt-4 first:mt-1">
            {compact ? (
              <div className="mx-2 mb-2 h-px bg-line" aria-hidden="true" />
            ) : (
              <h2 className="flex items-center gap-2.5 px-2.5 pb-1.5 text-[11px] font-extrabold tracking-[0.09em] text-muted uppercase after:h-px after:flex-1 after:bg-line">
                {group.title}
              </h2>
            )}
            <ul>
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
                          'group relative flex h-9 w-full items-center gap-3 rounded-ui border px-2.5 text-[14px] transition-colors',
                          compact && 'justify-center px-0',
                          isActive
                            ? 'border-line-strong bg-primary-subtle font-bold text-primary'
                            : 'border-transparent font-semibold text-fg hover:border-line hover:bg-surface-2',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={cn(
                              'size-[17px] shrink-0',
                              isActive ? 'text-primary' : 'text-muted',
                            )}
                            aria-hidden="true"
                          />
                          {!compact && <span className="flex-1 truncate">{item.label}</span>}
                          {badge ? (
                            compact ? (
                              <span
                                className="absolute top-1 right-1.5 size-1.5 rounded-full bg-primary"
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                className={cn(
                                  'tabular rounded-full px-1.5 text-[10.5px] leading-4 font-semibold',
                                  item.section === 'inventory'
                                    ? 'bg-warning-subtle text-warning'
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
      <div
        className={cn(
          'flex items-center gap-2.5 border-t border-dashed border-line-strong p-3',
          compact && 'justify-center px-2',
        )}
      >
        <Avatar name={userName} size="sm" />
        {!compact && (
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-bold">{userName}</span>
            <span className="block truncate text-[11px] text-muted">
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
