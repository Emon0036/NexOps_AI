import { requireAuth, requirePermission, resolveBusinessMembership } from '../middleware/auth.js';
import { requireCustomer } from '../modules/storeAccounts/customerSession.js';
import { validate } from '../middleware/validate.js';
import { CAPABILITIES } from '../shared/security/permissions.js';

/**
 * The ONLY routes reachable without signing in, as "METHOD /path" under /api/v1. Adding a public
 * route means adding it here on purpose (and to docs/API.md); the registry refuses any other.
 */
export const PUBLIC_ROUTES = Object.freeze([
  'GET /health',
  'GET /health/ready',
  'GET /auth/csrf',
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/refresh',
  'GET /webhooks/meta',
  'POST /webhooks/meta',
  'POST /external/orders',
  'POST /webhooks/woocommerce',
  // Commerce storefront: published stores only, strict public DTOs (modules/storefront).
  'GET /storefronts/:slug',
  'GET /storefronts/:slug/products',
  'GET /storefronts/:slug/facets',
  'GET /storefronts/:slug/products/:productSlug',
  // Guest checkout: Origin + CSRF checked app-wide; tenant from the published slug.
  'POST /storefronts/:slug/checkout/quote',
  'POST /storefronts/:slug/orders',
  'POST /storefronts/:slug/orders/track',
  // Website chat: tenant from the published slug, chat from its random token (modules/webchat).
  'POST /storefronts/:slug/chat',
  'POST /storefronts/:slug/chat/messages',
  'POST /storefronts/:slug/chat/sync',
  'POST /storefronts/:slug/chat/handoff',
  // Saves a guest chat to the signed-in account; answers 401 without a live customer session.
  'POST /storefronts/:slug/chat/attach',
  'POST /storefronts/:slug/chat/delete',
  // Images shown by a published store (modules/media).
  'GET /media/:mediaKey',
  // Customer accounts (modules/storeAccounts): sign-in, registration and single-use email links.
  // Everything else a shopper does in their account uses access 'customer'.
  'GET /storefronts/:slug/account/session',
  'POST /storefronts/:slug/account/register',
  'POST /storefronts/:slug/account/login',
  'POST /storefronts/:slug/account/logout',
  'POST /storefronts/:slug/account/password/forgot',
  'POST /storefronts/:slug/account/password/reset',
  'POST /storefronts/:slug/account/email/verify',
  // Reviews, questions, published content, contact and newsletter (modules/storeContent):
  // published stores only; visitor posts are Origin and CSRF checked, rate limited and
  // moderated before anyone else sees them.
  'GET /storefronts/:slug/products/:productSlug/community',
  'POST /storefronts/:slug/products/:productSlug/questions',
  'POST /storefronts/:slug/reviews/items',
  'POST /storefronts/:slug/reviews',
  'GET /storefronts/:slug/content',
  'GET /storefronts/:slug/content/journal/:entrySlug',
  'POST /storefronts/:slug/contact',
  'POST /storefronts/:slug/newsletter',
  'POST /storefronts/:slug/newsletter/confirm',
  'POST /storefronts/:slug/newsletter/unsubscribe',
]);

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const BUSINESS_PREFIX = '/businesses/:businessId';
/** Customer routes act only on the signed-in shopper's own account in one store. */
const CUSTOMER_PREFIX = '/storefronts/:slug/account/';

/**
 * @typedef {object} RouteDefinition
 * @property {'get'|'post'|'put'|'patch'|'delete'} method
 * @property {string} path  Relative to /api/v1.
 * @property {'public'|'authenticated'|'business'|'customer'} access  'customer' needs a live
 *   customer session of the store in :slug (never a staff session).
 * @property {string} [capability]  Required (and only allowed) when access is 'business'.
 * @property {boolean} [formerStore]  Customer routes only: also answer for a store that has been
 *   unpublished, so its customers keep access to their orders.
 * @property {import('express').RequestHandler[]} [limits]  Route rate limiters.
 * @property {import('express').RequestHandler[]} [parsers]  Body parsers (e.g. raw uploads), run
 *   after access checks and limits so unauthenticated callers never make the server buffer a body.
 * @property {Parameters<typeof validate>[0]} [schemas]
 * @property {import('express').RequestHandler} handler
 */

/**
 * Checks one definition against the policy. Throws at startup, so a misconfigured route can
 * never be served.
 * @param {RouteDefinition} route
 */
function assertRoutePolicy(route) {
  const label = `${String(route.method).toUpperCase()} ${route.path}`;
  if (!METHODS.has(route.method)) throw new Error(`Route ${label}: unsupported method`);
  if (typeof route.handler !== 'function') throw new Error(`Route ${label}: missing handler`);
  const isBusinessPath =
    route.path === BUSINESS_PREFIX || route.path.startsWith(`${BUSINESS_PREFIX}/`);

  switch (route.access) {
    case 'public':
      if (!PUBLIC_ROUTES.includes(label)) {
        throw new Error(`Route ${label}: public but not in PUBLIC_ROUTES`);
      }
      break;
    case 'authenticated':
      break;
    case 'customer':
      if (!route.path.startsWith(CUSTOMER_PREFIX))
        throw new Error(`Route ${label}: customer routes must start with ${CUSTOMER_PREFIX}`);
      break;
    case 'business':
      if (!isBusinessPath)
        throw new Error(`Route ${label}: business routes must start with ${BUSINESS_PREFIX}`);
      if (!CAPABILITIES.has(route.capability)) {
        throw new Error(`Route ${label}: business routes need a known capability`);
      }
      break;
    default:
      throw new Error(
        `Route ${label}: access must be 'public', 'authenticated', 'business' or 'customer'`,
      );
  }
  if (isBusinessPath && route.access !== 'business') {
    throw new Error(`Route ${label}: tenant paths must use access 'business'`);
  }
  if (route.formerStore && route.access !== 'customer') {
    throw new Error(`Route ${label}: formerStore is only valid for customer routes`);
  }
  if (route.access !== 'business' && route.capability) {
    throw new Error(`Route ${label}: capability is only valid for business routes`);
  }
}

/**
 * Mounts route definitions with the middleware their access level requires, in a fixed order:
 * authentication → membership → permission → rate limits → body parsers → validation → handler.
 * @param {import('express').Router} router
 * @param {RouteDefinition[]} definitions
 * @param {{ db: import('../db/pool.js').PgPool, config: import('../config/env.js').AppConfig }} deps
 * @returns {{ method: string, path: string, access: string, capability?: string }[]} inventory
 */
export function registerRoutes(router, definitions, deps) {
  const authenticate = requireAuth(deps);
  const loadMembership = resolveBusinessMembership(deps);
  const authenticateCustomer = requireCustomer(deps);
  const authenticateFormerCustomer = requireCustomer(deps, { formerStore: true });
  const seen = new Set();

  return definitions.map((route) => {
    assertRoutePolicy(route);
    const label = `${route.method.toUpperCase()} ${route.path}`;
    if (seen.has(label)) throw new Error(`Route ${label}: registered twice`);
    seen.add(label);

    const chain = [];
    if (route.access === 'customer')
      chain.push(route.formerStore ? authenticateFormerCustomer : authenticateCustomer);
    else if (route.access !== 'public') chain.push(authenticate);
    if (route.access === 'business')
      chain.push(loadMembership, requirePermission(route.capability));
    chain.push(...(route.limits ?? []));
    chain.push(...(route.parsers ?? []));
    if (route.schemas) chain.push(validate(route.schemas));
    chain.push(route.handler);

    router[route.method](route.path, ...chain);
    return {
      method: route.method.toUpperCase(),
      path: route.path,
      access: route.access,
      ...(route.capability ? { capability: route.capability } : {}),
    };
  });
}
