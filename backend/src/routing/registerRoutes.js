import { requireAuth, requirePermission, resolveBusinessMembership } from '../middleware/auth.js';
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
]);

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const BUSINESS_PREFIX = '/businesses/:businessId';

/**
 * @typedef {object} RouteDefinition
 * @property {'get'|'post'|'put'|'patch'|'delete'} method
 * @property {string} path  Relative to /api/v1.
 * @property {'public'|'authenticated'|'business'} access
 * @property {string} [capability]  Required (and only allowed) when access is 'business'.
 * @property {import('express').RequestHandler[]} [limits]  Route rate limiters.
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
    case 'business':
      if (!isBusinessPath)
        throw new Error(`Route ${label}: business routes must start with ${BUSINESS_PREFIX}`);
      if (!CAPABILITIES.has(route.capability)) {
        throw new Error(`Route ${label}: business routes need a known capability`);
      }
      break;
    default:
      throw new Error(`Route ${label}: access must be 'public', 'authenticated' or 'business'`);
  }
  if (isBusinessPath && route.access !== 'business') {
    throw new Error(`Route ${label}: tenant paths must use access 'business'`);
  }
  if (route.access !== 'business' && route.capability) {
    throw new Error(`Route ${label}: capability is only valid for business routes`);
  }
}

/**
 * Mounts route definitions with the middleware their access level requires, in a fixed order:
 * authentication → membership → permission → rate limits → validation → handler.
 * @param {import('express').Router} router
 * @param {RouteDefinition[]} definitions
 * @param {{ db: import('mysql2/promise').Pool, config: import('../config/env.js').AppConfig }} deps
 * @returns {{ method: string, path: string, access: string, capability?: string }[]} inventory
 */
export function registerRoutes(router, definitions, deps) {
  const authenticate = requireAuth(deps);
  const loadMembership = resolveBusinessMembership(deps);
  const seen = new Set();

  return definitions.map((route) => {
    assertRoutePolicy(route);
    const label = `${route.method.toUpperCase()} ${route.path}`;
    if (seen.has(label)) throw new Error(`Route ${label}: registered twice`);
    seen.add(label);

    const chain = [];
    if (route.access !== 'public') chain.push(authenticate);
    if (route.access === 'business')
      chain.push(loadMembership, requirePermission(route.capability));
    chain.push(...(route.limits ?? []));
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
