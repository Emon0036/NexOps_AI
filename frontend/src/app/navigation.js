import {
  Boxes,
  ChartColumn,
  Inbox,
  LayoutDashboard,
  Package,
  Plug,
  Settings,
  ShoppingCart,
  Sparkles,
  Store,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';

/**
 * Sidebar structure. Each item's `section` is also its URL segment under /app/:businessId
 * and its key in SECTION_ACCESS. Group names follow the design's sidebar.
 */
export const NAV_GROUPS = [
  {
    title: 'Workspace',
    items: [
      { section: 'overview', label: 'Overview', icon: LayoutDashboard },
      { section: 'inbox', label: 'Unified Inbox', icon: Inbox },
      { section: 'ai', label: 'AI Assistant', icon: Sparkles },
    ],
  },
  {
    title: 'Commerce',
    items: [
      { section: 'orders', label: 'Orders', icon: ShoppingCart },
      { section: 'products', label: 'Products', icon: Package },
      { section: 'storefront', label: 'Storefront', icon: Store },
      { section: 'inventory', label: 'Inventory', icon: Boxes },
      { section: 'customers', label: 'Customers', icon: Users },
      { section: 'finance', label: 'Finance', icon: Wallet },
    ],
  },
  {
    title: 'Insights',
    items: [{ section: 'analytics', label: 'Analytics', icon: ChartColumn }],
  },
  {
    title: 'Management',
    items: [
      { section: 'team', label: 'Team', icon: UsersRound },
      { section: 'integrations', label: 'Integrations', icon: Plug },
      { section: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ITEMS = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => ({ ...item, group: group.title })),
);

/** @param {string} section */
export function findNavItem(section) {
  return ITEMS.find((item) => item.section === section) ?? null;
}

export const SECTIONS = ITEMS.map((item) => item.section);

export const businessPath = (businessId, section = 'overview') => `/app/${businessId}/${section}`;
