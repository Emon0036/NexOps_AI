import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, apiRequest, onSessionExpired } from '../../lib/apiClient.js';
import { AuthContext } from './authContext.js';

const isStorePage = () => window.location.pathname.startsWith('/store/');

/**
 * Holds the signed-in user. On start it asks the server (GET /auth/me, which refreshes the
 * session once if needed) and stays in 'loading' until it knows, so protected pages never flash.
 * The user object is kept in memory only.
 */
export function AuthProvider({ children }) {
  // `endedBy` tells the route guard why there is no session: 'signout' (explicit, go to plain
  // /login) or null (never signed in, or expired: go to /login with a return path).
  // Public storefront pages never use the session: start anonymous there and skip the check,
  // so shoppers make no signed-in requests (and see no 401s). Store pages link to nothing
  // behind sign-in.
  const [state, setState] = useState(() =>
    isStorePage()
      ? { status: 'anonymous', user: null, endedBy: null }
      : { status: 'loading', user: null, endedBy: null },
  );

  useEffect(() => {
    let cancelled = false;
    const stop = onSessionExpired(() =>
      setState({ status: 'anonymous', user: null, endedBy: null }),
    );
    if (isStorePage()) {
      return () => {
        cancelled = true;
        stop();
      };
    }
    apiRequest('/auth/me')
      .then(
        (data) =>
          !cancelled && setState({ status: 'authenticated', user: data.user, endedBy: null }),
      )
      .catch(() => !cancelled && setState({ status: 'anonymous', user: null, endedBy: null }));
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  const login = useCallback(async (input) => {
    const data = await apiRequest('/auth/login', { method: 'POST', body: input });
    setState({ status: 'authenticated', user: data.user, endedBy: null });
  }, []);

  const register = useCallback(async (input) => {
    const data = await apiRequest('/auth/register', { method: 'POST', body: input });
    setState({ status: 'authenticated', user: data.user, endedBy: null });
  }, []);

  const endSession = useCallback(async (path) => {
    try {
      await apiRequest(path, { method: 'POST', body: {} });
    } catch (error) {
      // Already signed out on the server: still clear the local state.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    setState({ status: 'anonymous', user: null, endedBy: 'signout' });
  }, []);

  const changePassword = useCallback(async (input) => {
    const data = await apiRequest('/auth/change-password', { method: 'POST', body: input });
    setState({ status: 'authenticated', user: data.user, endedBy: null });
  }, []);

  const value = useMemo(
    () => ({
      ...state,
      login,
      register,
      logout: () => endSession('/auth/logout'),
      logoutAll: () => endSession('/auth/logout-all'),
      changePassword,
    }),
    [state, login, register, endSession, changePassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
