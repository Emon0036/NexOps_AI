import { lazy } from 'react';

// Route-level code splitting: each page is its own chunk.
export const LoginPage = lazy(() => import('../features/auth/LoginPage.jsx'));
export const RegisterPage = lazy(() => import('../features/auth/RegisterPage.jsx'));
export const ForgotPasswordPage = lazy(() => import('../features/auth/ForgotPasswordPage.jsx'));
export const OnboardingPage = lazy(() => import('../features/onboarding/OnboardingPage.jsx'));
export const BusinessesPage = lazy(() => import('../features/businesses/BusinessesPage.jsx'));
export const MetaOAuthCallbackPage = lazy(
  () => import('../features/integrations/MetaOAuthCallbackPage.jsx'),
);

export const sectionPages = {
  overview: lazy(() => import('../features/overview/OverviewPage.jsx')),
  inbox: lazy(() => import('../features/inbox/InboxPage.jsx')),
  ai: lazy(() => import('../features/ai/AiPage.jsx')),
  customers: lazy(() => import('../features/customers/CustomersPage.jsx')),
  orders: lazy(() => import('../features/orders/OrdersPage.jsx')),
  products: lazy(() => import('../features/products/ProductsPage.jsx')),
  inventory: lazy(() => import('../features/inventory/InventoryPage.jsx')),
  finance: lazy(() => import('../features/finance/FinancePage.jsx')),
  analytics: lazy(() => import('../features/analytics/AnalyticsPage.jsx')),
  team: lazy(() => import('../features/team/TeamPage.jsx')),
  integrations: lazy(() => import('../features/integrations/IntegrationsPage.jsx')),
  settings: lazy(() => import('../features/settings/SettingsPage.jsx')),
};
