import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router';
import { safeNextPath, useAuth } from '../features/auth/authContext.js';
import { NexLogo } from '../shared/ui/brand.jsx';

/** Full-screen placeholder while the session is being checked, so nothing flashes. */
export function SessionSplash() {
  return (
    <div className="grid min-h-full place-items-center p-8">
      <div className="flex flex-col items-center gap-3" role="status" aria-live="polite">
        <NexLogo />
        <p className="text-[13px] text-muted">Checking your session…</p>
      </div>
    </div>
  );
}

/**
 * UX guard for pages that need a signed-in user. It is not a security boundary: the API
 * authenticates every request on its own.
 */
export function RequireAuth() {
  const { status, endedBy } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <SessionSplash />;
  if (status === 'anonymous' && endedBy === 'signout') return <Navigate to="/login" replace />;
  if (status === 'anonymous') {
    const next = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

/** Sign-in and sign-up pages: a signed-in user goes straight to a safe destination. */
export function GuestOnly() {
  const { status } = useAuth();
  const [params] = useSearchParams();
  if (status === 'loading') return <SessionSplash />;
  if (status === 'authenticated') return <Navigate to={safeNextPath(params.get('next'))} replace />;
  return <Outlet />;
}
