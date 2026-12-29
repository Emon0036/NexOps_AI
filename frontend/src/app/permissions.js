/**
 * Role → section access, mirroring the role policy in docs/SECURITY.md.
 *
 * UX ONLY: this decides what the interface shows. It is not a security boundary: the server
 * verifies membership and capabilities on every request, and the UI must never be the thing
 * that protects data.
 */

export const ROLE_LABELS = {
  owner: 'Owner',
  manager: 'Manager',
  agent: 'Agent',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS = {
  owner: 'Manages the business, team, channels, AI and all operations.',
  manager:
    'Manages operations, inbox and AI suggestions. Can view the team but not change it; no channel secrets.',
  agent:
    'Reads customer, product and order summaries; reads and replies in the inbox; uses AI suggestions.',
  viewer: 'Reads approved, non-sensitive dashboard data only.',
};

const EVERYONE = ['owner', 'manager', 'agent', 'viewer'];
const OPERATIONS = ['owner', 'manager', 'agent'];

/** Sections a role may open. */
export const SECTION_ACCESS = {
  overview: EVERYONE,
  inbox: OPERATIONS,
  ai: OPERATIONS,
  customers: OPERATIONS,
  orders: OPERATIONS,
  products: OPERATIONS,
  storefront: ['owner', 'manager'],
  inventory: ['owner', 'manager'],
  finance: ['owner', 'manager'],
  analytics: ['owner', 'manager', 'viewer'],
  team: ['owner', 'manager'],
  integrations: ['owner'],
  settings: ['owner'],
};

/**
 * @param {string} role
 * @param {keyof typeof SECTION_ACCESS} section
 */
export function canOpen(role, section) {
  return SECTION_ACCESS[section]?.includes(role) ?? false;
}
