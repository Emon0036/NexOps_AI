import { AppError } from '../../shared/errors.js';
import { hashToken } from '../../shared/security/tokens.js';
import { findOpenOrFormerStore, findPublishedStore } from '../storefront/storefront.repository.js';
import { SLUG_PATTERN } from '../storefront/storefront.schemas.js';
import { findLiveSession, touchSession } from './accounts.repository.js';

/**
 * Customer sign-in cookie (Commerce 2.2 E01C). It is separate from the staff cookies in every way:
 * its own name, an opaque random token (stored hashed in customer_sessions, checked in MySQL on
 * every request), and a Path limited to one store's API (/api/v1/storefronts/<slug>), so the
 * browser never sends it to staff routes or to another store. HttpOnly, SameSite=Lax, and Secure
 * over https. The session row also carries the store business id, which must match the slug.
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** last_seen_at is written at most this often, so reads do not all become writes. */
const TOUCH_AFTER_MS = 5 * 60_000;

export const customerCookieName = (auth) =>
  auth.secureCookies ? '__Secure-nexops_shopper' : 'nexops_shopper';

export const customerCookiePath = (slug) => `/api/v1/storefronts/${slug}`;

function cookieOptions(auth, slug, maxAgeMs) {
  return {
    httpOnly: true,
    secure: auth.secureCookies,
    sameSite: 'lax',
    path: customerCookiePath(slug),
    ...(maxAgeMs === undefined ? {} : { maxAge: maxAgeMs }),
  };
}

/** @param {import('express').Response} res */
export function setCustomerCookie(res, config, slug, { token, expiresAt }) {
  const maxAge = Math.max(0, expiresAt.getTime() - Date.now());
  res.cookie(customerCookieName(config.auth), token, cookieOptions(config.auth, slug, maxAge));
}

/** @param {import('express').Response} res */
export function clearCustomerCookie(res, config, slug) {
  res.clearCookie(customerCookieName(config.auth), cookieOptions(config.auth, slug));
}

/** The well-formed token from the request's customer cookie, or null. */
export function presentedCustomerToken(req, config) {
  const value = req.cookies?.[customerCookieName(config.auth)];
  return typeof value === 'string' && TOKEN_PATTERN.test(value) ? value : null;
}

export const customerUnauthenticated = () =>
  new AppError(401, 'CUSTOMER_UNAUTHENTICATED', 'Sign in to your account to continue.');

const notFound = () => new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

export const accountStore = (row) => ({
  businessId: String(row.business_id),
  slug: row.slug,
  name: row.display_name || row.business_name,
  open: row.status === 'published',
});

/**
 * The published store for `:slug`, or a 404. Sets `req.store`. With `formerStore`, a store that
 * was open once also counts, so its customers can still read their orders.
 */
export function loadStore({ db }, { formerStore = false } = {}) {
  return async function resolveStore(req, res, next) {
    const slug = req.params.slug;
    if (typeof slug !== 'string' || slug.length > 48 || !SLUG_PATTERN.test(slug)) {
      return next(notFound());
    }
    const store = await (formerStore ? findOpenOrFormerStore : findPublishedStore)(db, slug);
    if (!store) return next(notFound());
    req.store = accountStore(store);
    return next();
  };
}

/**
 * Looks up the customer session for this store, or null. Never throws for a missing or dead
 * session.
 */
export async function readCustomerSession(db, config, req) {
  const token = presentedCustomerToken(req, config);
  if (!token || !req.store) return null;
  const row = await findLiveSession(
    db,
    req.store.businessId,
    hashToken(token),
    config.customers.idleSeconds,
  );
  if (!row) return null;
  if (Date.now() - new Date(row.last_seen_at).getTime() > TOUCH_AFTER_MS) {
    await touchSession(db, row.session_id);
  }
  return { sessionId: String(row.session_id), account: row };
}

/**
 * For public routes that also serve guests: the signed-in customer of this published store, or
 * null; `ended` when a cookie was sent but its session no longer works.
 */
export async function currentShopper(db, config, req, slug) {
  if (!presentedCustomerToken(req, config)) return { customer: null, ended: false };
  const store = await findPublishedStore(db, slug);
  if (!store) return { customer: null, ended: false };
  req.store = accountStore(store);
  const session = await readCustomerSession(db, config, req);
  return {
    customer: session && { accountId: String(session.account.id), account: session.account },
    ended: !session,
  };
}

/**
 * Requires a signed-in customer of the store in `:slug`. Answers 401 CUSTOMER_UNAUTHENTICATED
 * (and clears a dead cookie) otherwise. Sets `req.store` and `req.customer`. Responses are never
 * cached: they carry personal data.
 */
export function requireCustomer({ db, config }, options) {
  const resolveStore = loadStore({ db }, options);
  return function authenticateCustomer(req, res, next) {
    res.set('Cache-Control', 'no-store');
    resolveStore(req, res, async (error) => {
      if (error) return next(error);
      try {
        const session = await readCustomerSession(db, config, req);
        if (!session) {
          if (presentedCustomerToken(req, config)) clearCustomerCookie(res, config, req.store.slug);
          return next(customerUnauthenticated());
        }
        req.customer = {
          accountId: String(session.account.id),
          sessionId: session.sessionId,
          account: session.account,
        };
        return next();
      } catch (failure) {
        return next(failure);
      }
    });
  };
}
