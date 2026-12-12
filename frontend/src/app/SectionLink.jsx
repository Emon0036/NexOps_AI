import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '../shared/lib/cn.js';
import { useBusiness } from './businessContext.js';
import { businessPath } from './navigation.js';
import { canOpen } from './permissions.js';

/**
 * Small "View all"-style link to another section of the current business.
 * Renders nothing when the current role can't open that section (UX only).
 */
export function SectionLink({ section, children, className }) {
  const { business, role } = useBusiness();
  if (!canOpen(role, section)) return null;
  return (
    <Link
      to={businessPath(business.id, section)}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-ui px-2 text-xs font-medium text-muted hover:bg-surface-2 hover:text-fg',
        className,
      )}
    >
      {children}
      <ChevronRight className="size-3.5" aria-hidden="true" />
    </Link>
  );
}
