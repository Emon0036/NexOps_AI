import { createContext, useContext } from 'react';

/**
 * @typedef {object} AuthState
 * @property {'loading'|'authenticated'|'anonymous'} status
 * @property {'signout' | null} endedBy  Why there is no session: explicit sign-out, or not known.
 * @property {{ id: string, name: string, email: string } | null} user
 * @property {(input: { email: string, password: string }) => Promise<void>} login
 * @property {(input: { name: string, email: string, password: string }) => Promise<void>} register
 * @property {() => Promise<void>} logout
 * @property {() => Promise<void>} logoutAll
 * @property {(input: { currentPassword: string, newPassword: string }) => Promise<void>} changePassword
 */

export const AuthContext = createContext(/** @type {AuthState | null} */ (null));

/** @returns {AuthState} */
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/**
 * Returns a safe in-app destination from an untrusted `next` value: only same-origin paths,
 * never protocol-relative (//evil.example), backslash or absolute URLs, and never the auth pages.
 * @param {string | null | undefined} next
 * @param {string} [fallback]
 */
export function safeNextPath(next, fallback = '/businesses') {
  if (typeof next !== 'string' || !next.startsWith('/') || /^\/[/\\]/.test(next)) return fallback;
  // eslint-disable-next-line no-control-regex -- deliberately matches control characters to reject them.
  if (/[\u0000-\u001f\\]/.test(next)) return fallback;
  try {
    const base = 'https://nexops.invalid';
    const url = new URL(next, base);
    if (url.origin !== base) return fallback;
    if (['/login', '/register'].includes(url.pathname)) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
