import { Compass, ShieldX } from 'lucide-react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { EmptyState, ErrorState } from '../shared/ui/states.jsx';
import { useBusiness } from './businessContext.js';
import { businessPath } from './navigation.js';
import { canOpen, ROLE_LABELS } from './permissions.js';

const linkButton =
  'inline-flex h-8 items-center rounded-full border-[1.5px] border-line-strong bg-surface px-3.5 text-[13px] font-bold hover:border-fg hover:bg-primary-subtle hover:text-primary';

/** Shown when the current role may not open a section. UX only: the API enforces access. */
export function ForbiddenState() {
  const { business } = useBusiness();
  return (
    <EmptyState
      headingLevel="h1"
      icon={<ShieldX />}
      title="You don't have access to this page"
      body={`Your role in ${business.name} is ${ROLE_LABELS[business.role]}. Ask an owner if you need access.`}
      action={
        <Link to={businessPath(business.id)} className={linkButton}>
          Back to overview
        </Link>
      }
    />
  );
}

/** Renders the section only if the current role may open it. */
export function RequireAccess({ section, children }) {
  const { role } = useBusiness();
  return canOpen(role, section) ? children : <ForbiddenState />;
}

/** Unknown path inside a business. */
export function BusinessNotFound() {
  const { business } = useBusiness();
  return (
    <EmptyState
      headingLevel="h1"
      icon={<Compass />}
      title="Page not found"
      body="This page doesn't exist in NexOps."
      action={
        <Link to={businessPath(business.id)} className={linkButton}>
          Back to overview
        </Link>
      }
    />
  );
}

/** Unknown top-level path. */
export function NotFoundPage() {
  return (
    <main className="grid min-h-full place-items-center bg-bg p-6">
      <EmptyState
        headingLevel="h1"
        icon={<Compass />}
        title="Page not found"
        body="The page you are looking for doesn't exist."
        action={
          <Link to="/businesses" className={linkButton}>
            Go to your businesses
          </Link>
        }
      />
    </main>
  );
}

/** Router error boundary: shows a safe message, never the error details. */
export function RouteErrorPage() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  if (notFound) return <NotFoundPage />;
  return (
    <main className="grid min-h-full place-items-center bg-bg p-6">
      <ErrorState
        body="This page failed to load. Try again, or go back to your businesses."
        action={
          <Link to="/businesses" className={linkButton}>
            Go to your businesses
          </Link>
        }
      />
    </main>
  );
}
