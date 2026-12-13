import {
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Moon,
  PanelLeft,
  Settings,
  Sparkles,
  Sun,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { businessPath, findNavItem } from '../app/navigation.js';
import { canOpen } from '../app/permissions.js';
import { useAuth } from '../features/auth/authContext.js';
import { Button } from '../shared/ui/Button.jsx';
import { Avatar } from '../shared/ui/display.jsx';
import { Menu, MenuDivider, MenuItem } from '../shared/ui/Menu.jsx';

function Breadcrumbs({ business, section }) {
  const item = findNavItem(section);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
        <li className="hidden min-w-0 sm:block">
          <Link to={businessPath(business.id)} className="truncate text-muted hover:text-fg">
            {business.name}
          </Link>
        </li>
        {item && (
          <>
            <li className="hidden text-muted md:block" aria-hidden="true">
              /
            </li>
            <li className="hidden text-muted md:block">{item.group}</li>
            <li className="hidden text-muted sm:block" aria-hidden="true">
              /
            </li>
            <li className="truncate font-semibold" aria-current="page">
              {item.label}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

function AccountMenu({ business }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const name = user?.name ?? '';
  return (
    <Menu
      label="Account"
      trigger={({ buttonProps }) => (
        <button
          type="button"
          {...buttonProps}
          className="cursor-pointer rounded-full"
          aria-label="Account menu"
        >
          <Avatar name={name} size="lg" className="ring-2 ring-surface" />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2">
            <div className="text-[13px] font-medium">{name}</div>
            <div className="text-xs text-muted">{user?.email}</div>
          </div>
          <MenuDivider />
          {canOpen(business.role, 'settings') && (
            <MenuItem
              icon={<Settings />}
              onClick={() => {
                close({ restoreFocus: false });
                navigate(businessPath(business.id, 'settings'));
              }}
            >
              Settings
            </MenuItem>
          )}
          <MenuItem
            icon={<LayoutGrid />}
            onClick={() => {
              close({ restoreFocus: false });
              navigate('/businesses');
            }}
          >
            All businesses
          </MenuItem>
          <MenuDivider />
          <MenuItem
            icon={<LogOut />}
            onClick={() => {
              close({ restoreFocus: false });
              // The route guard moves to /login once the session has ended.
              logout().catch(() => {});
            }}
          >
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

export function Topbar({
  business,
  section,
  collapsed,
  onExpand,
  onOpenMobileNav,
  theme,
  onToggleTheme,
}) {
  return (
    <header className="sticky top-0 z-30 flex h-[72px] shrink-0 items-center gap-2.5 px-4 md:px-8">
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full border border-line bg-surface text-fg shadow-[0_1px_2px_rgb(41_24_102/0.06)] hover:bg-surface-2 lg:hidden"
        aria-label="Open navigation"
        onClick={onOpenMobileNav}
      >
        <MenuIcon aria-hidden="true" />
      </Button>
      {collapsed && (
        <Button
          variant="ghost"
          size="icon"
          className="hidden rounded-full border border-line bg-surface text-fg shadow-[0_1px_2px_rgb(41_24_102/0.06)] hover:bg-surface-2 lg:inline-flex"
          aria-label="Expand sidebar"
          onClick={onExpand}
        >
          <PanelLeft aria-hidden="true" />
        </Button>
      )}
      <Breadcrumbs business={business} section={section} />
      <div className="flex-1" />
      {canOpen(business.role, 'ai') && (
        <Link
          to={businessPath(business.id, 'ai')}
          className="hidden h-10 items-center gap-2 rounded-full bg-ink pr-4 pl-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-ink/85 sm:inline-flex dark:bg-white dark:text-ink dark:hover:bg-white/85"
        >
          <span className="grid size-7 place-items-center rounded-full bg-accent text-ink">
            <Sparkles className="size-3.5" aria-hidden="true" />
          </span>
          Ask AI
        </Link>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="rounded-full border border-line bg-surface text-fg shadow-[0_1px_2px_rgb(41_24_102/0.06)] hover:bg-surface-2"
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      </Button>
      <AccountMenu business={business} />
    </header>
  );
}
