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

// The dashboard shell (sidebar, topbar, switcher) is its own chunk too, so store visitors never
// download it (Commerce E08 bundle check).
export const BusinessLayout = lazy(() =>
  import('../layouts/BusinessLayout.jsx').then((m) => ({ default: m.BusinessLayout })),
);

export const sectionPages = {
  overview: lazy(() => import('../features/overview/OverviewPage.jsx')),
  inbox: lazy(() => import('../features/inbox/InboxPage.jsx')),
  ai: lazy(() => import('../features/ai/AiPage.jsx')),
  customers: lazy(() => import('../features/customers/CustomersPage.jsx')),
  orders: lazy(() => import('../features/orders/OrdersPage.jsx')),
  products: lazy(() => import('../features/products/ProductsPage.jsx')),
  storefront: lazy(() => import('../features/storefront/StorefrontPage.jsx')),
  inventory: lazy(() => import('../features/inventory/InventoryPage.jsx')),
  finance: lazy(() => import('../features/finance/FinancePage.jsx')),
  analytics: lazy(() => import('../features/analytics/AnalyticsPage.jsx')),
  team: lazy(() => import('../features/team/TeamPage.jsx')),
  integrations: lazy(() => import('../features/integrations/IntegrationsPage.jsx')),
  settings: lazy(() => import('../features/settings/SettingsPage.jsx')),
};

// Public storefront (no sign-in). Named exports, so each is mapped to a default.
const storePage = (load, name) => lazy(() => load().then((m) => ({ default: m[name] })));
export const storePages = {
  Layout: storePage(() => import('../features/store/StoreLayout.jsx'), 'StoreLayout'),
  Home: storePage(() => import('../features/store/StoreHome.jsx'), 'StoreHome'),
  Catalog: storePage(() => import('../features/store/StoreCatalog.jsx'), 'StoreCatalog'),
  Product: storePage(() => import('../features/store/StoreProduct.jsx'), 'StoreProduct'),
  Cart: storePage(() => import('../features/store/CartPage.jsx'), 'CartPage'),
  Wishlist: storePage(() => import('../features/store/WishlistPage.jsx'), 'WishlistPage'),
  Checkout: storePage(() => import('../features/store/CheckoutPage.jsx'), 'CheckoutPage'),
  Track: storePage(() => import('../features/store/OrderTrackingPage.jsx'), 'OrderTrackingPage'),
  Policy: storePage(() => import('../features/store/StoreInfoPages.jsx'), 'StorePolicy'),
  Contact: storePage(() => import('../features/store/StoreInfoPages.jsx'), 'StoreContact'),
  About: storePage(() => import('../features/store/StoreContentPages.jsx'), 'StoreAbout'),
  Faq: storePage(() => import('../features/store/StoreContentPages.jsx'), 'StoreFaq'),
  Journal: storePage(() => import('../features/store/StoreContentPages.jsx'), 'StoreJournal'),
  JournalPost: storePage(
    () => import('../features/store/StoreContentPages.jsx'),
    'StoreJournalPost',
  ),
  Newsletter: storePage(() => import('../features/store/StoreContentPages.jsx'), 'StoreNewsletter'),
  Missing: storePage(() => import('../features/store/StoreStates.jsx'), 'StorePageMissing'),
  // Customer accounts (Commerce 2.2 E01C).
  SignIn: storePage(() => import('../features/store/account/AccountAuthPages.jsx'), 'SignInPage'),
  Register: storePage(
    () => import('../features/store/account/AccountAuthPages.jsx'),
    'RegisterPage',
  ),
  ForgotPassword: storePage(
    () => import('../features/store/account/AccountAuthPages.jsx'),
    'ForgotPasswordPage',
  ),
  ResetPassword: storePage(
    () => import('../features/store/account/AccountAuthPages.jsx'),
    'ResetPasswordPage',
  ),
  VerifyEmail: storePage(
    () => import('../features/store/account/AccountAuthPages.jsx'),
    'VerifyEmailPage',
  ),
  Account: storePage(() => import('../features/store/account/AccountPages.jsx'), 'AccountLayout'),
  AccountOverview: storePage(
    () => import('../features/store/account/AccountPages.jsx'),
    'AccountOverview',
  ),
  AccountOrders: storePage(
    () => import('../features/store/account/AccountOrders.jsx'),
    'AccountOrders',
  ),
  AccountOrder: storePage(
    () => import('../features/store/account/AccountOrders.jsx'),
    'AccountOrderPage',
  ),
  AccountProfile: storePage(
    () => import('../features/store/account/AccountPages.jsx'),
    'AccountProfile',
  ),
  AccountAddresses: storePage(
    () => import('../features/store/account/AccountPages.jsx'),
    'AccountAddresses',
  ),
  AccountSecurity: storePage(
    () => import('../features/store/account/AccountPages.jsx'),
    'AccountSecurity',
  ),
  // The store editor's preview frame (signed-in, Commerce 2.2 E01B).
  Preview: storePage(() => import('../features/store/StorePreview.jsx'), 'StorePreview'),
};
