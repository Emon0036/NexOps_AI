/**
 * The single role → capability policy, from the role policy in docs/SECURITY.md. Every business route
 * names one capability; anything not listed here is denied. There is no admin or fallback role.
 *
 * - owner: manages the business, team, channels, AI and all operations.
 * - manager: operations, inbox and AI suggestions; sees the team list but cannot change it; not
 *   ownership or channel secrets.
 * - agent: reads customer/product/order summaries, reads and replies in the inbox, uses AI
 *   suggestions.
 * - viewer: explicitly approved, non-sensitive dashboard and business data only.
 */

const VIEWER = ['business.read', 'overview.read', 'analytics.read'];

const AGENT = [
  'business.read',
  'overview.read',
  'customers.read',
  'products.read',
  'orders.read',
  'inbox.read',
  'inbox.reply',
  'ai.suggest',
];

const MANAGER = [
  ...AGENT,
  'analytics.read',
  'customers.write',
  'products.write',
  'inventory.read',
  'inventory.adjust',
  'orders.write',
  'finance.read',
  'finance.write',
  'inbox.manage',
  'channels.read',
  'team.read',
];

const OWNER = [
  ...MANAGER,
  'business.update',
  'team.manage',
  'channels.manage',
  'ai.configure',
  'audit.read',
  'settings.manage',
];

/** @type {Readonly<Record<string, ReadonlySet<string>>>} */
export const ROLE_CAPABILITIES = Object.freeze({
  owner: new Set(OWNER),
  manager: new Set(MANAGER),
  agent: new Set(AGENT),
  viewer: new Set(VIEWER),
});

/** Every capability a route may require. */
export const CAPABILITIES = Object.freeze(new Set(OWNER.concat(VIEWER)));

/**
 * Deny-by-default check: unknown roles and unknown capabilities are never allowed.
 * @param {string} role
 * @param {string} capability
 */
export function hasCapability(role, capability) {
  if (!Object.hasOwn(ROLE_CAPABILITIES, role)) return false;
  return ROLE_CAPABILITIES[role].has(capability);
}
