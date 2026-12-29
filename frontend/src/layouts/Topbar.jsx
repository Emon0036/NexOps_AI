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
      <ol className="flex min-w-0 items-center gap-1.5 text-[14px] font-semibold">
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
            <li className="truncate font-bold" aria-current="page">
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
          <Avatar name={name} size="md" />
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2">
            <div className="text-[14px] font-bold">{name}</div>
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
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b-[1.5px] border-line bg-bg px-4 md:px-6">
      <Button
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        aria-label="Open navigation"
        onClick={onOpenMobileNav}
      >
        <MenuIcon aria-hidden="true" />
      </Button>
      {collapsed && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="hidden lg:inline-flex"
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
          to={businessPath(business.id, 'ai') + '?tab=ask&context=' + section}
          className="hidden h-9 items-center gap-1.5 rounded-full border-[1.5px] border-line-strong bg-primary-subtle px-4 text-[13px] font-bold text-primary hover:border-primary sm:inline-flex"
        >
          <Sparkles className="size-4" aria-hidden="true" />
          Ask AI
        </Link>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        onClick={onToggleTheme}
      >
        {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      </Button>
      <AccountMenu business={business} />
    </header>
  );
}
