import { Check, ChevronsUpDown, LayoutGrid, Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { ROLE_LABELS } from '../app/permissions.js';
import { businessPath } from '../app/navigation.js';
import { listBusinesses, withMark } from '../features/businesses/businessApi.js';
import { useResource } from '../shared/lib/useResource.js';
import { cn } from '../shared/lib/cn.js';
import { Menu, MenuDivider, MenuItem, MenuLabel } from '../shared/ui/Menu.jsx';

function BusinessMark({ business, size = 'md' }) {
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center font-bold text-white',
        size === 'md'
          ? 'size-8 -rotate-3 rounded-[9px_9px_9px_3px] text-[11px]'
          : 'size-5 rounded-[6px_6px_6px_2px] text-[9px]',
      )}
      style={{ background: business.color }}
      aria-hidden="true"
    >
      {business.initials}
    </span>
  );
}

/** Switches between the businesses the user belongs to (the real membership list). */
export function BusinessSwitcher({ business, compact = false }) {
  const navigate = useNavigate();
  const list = useResource(`businesses:${business.id}`, (signal) => listBusinesses(signal));
  const businesses = (list.data ?? []).map(withMark);
  return (
    <Menu
      align="left"
      width="w-64"
      label="Switch business"
      trigger={({ buttonProps }) => (
        <button
          type="button"
          {...buttonProps}
          aria-label={`Current business: ${business.name}. Switch business`}
          className={cn(
            'flex w-full cursor-pointer items-center gap-2.5 rounded-[14px_14px_14px_6px] border-[1.5px] border-edge bg-bg p-2 text-left transition-colors hover:border-line-strong hover:bg-surface-2',
            compact && 'justify-center border-transparent bg-transparent',
          )}
        >
          <BusinessMark business={business} />
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{business.name}</span>
                <span className="block text-[11px] text-muted">{ROLE_LABELS[business.role]}</span>
              </span>
              <ChevronsUpDown className="size-4 text-muted" aria-hidden="true" />
            </>
          )}
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuLabel>Your businesses</MenuLabel>
          {list.status === 'loading' && <p className="px-3 py-2 text-xs text-muted">Loading…</p>}
          {list.status === 'error' && (
            <p className="px-3 py-2 text-xs text-danger">Couldn’t load your businesses.</p>
          )}
          {businesses.map((item) => (
            <MenuItem
              key={item.id}
              icon={<BusinessMark business={item} size="sm" />}
              active={item.id === business.id}
              hint={
                item.id === business.id ? (
                  <Check className="size-4 text-primary" aria-label="Current" />
                ) : (
                  <span className="text-[11px] text-muted">{ROLE_LABELS[item.role]}</span>
                )
              }
              onClick={() => {
                close({ restoreFocus: false });
                navigate(businessPath(item.id));
              }}
            >
              {item.name}
            </MenuItem>
          ))}
          <MenuDivider />
          <MenuItem
            icon={<LayoutGrid />}
            onClick={() => {
              close({ restoreFocus: false });
              navigate('/businesses');
            }}
          >
            All businesses
          </MenuItem>
          <MenuItem
            icon={<Plus />}
            onClick={() => {
              close({ restoreFocus: false });
              navigate('/businesses?create=1');
            }}
          >
            Create business
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
