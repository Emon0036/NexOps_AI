import { Suspense } from 'react';
import { Navigate } from 'react-router';
import { AuthLayout } from '../layouts/AuthLayout.jsx';
import { GuestOnly, RequireAuth } from './AuthGuards.jsx';
import {
  BusinessLayout,
  BusinessesPage,
  ForgotPasswordPage,
  LoginPage,
  MetaOAuthCallbackPage,
  OnboardingPage,
  RegisterPage,
  sectionPages,
  storePages,
} from './pages.js';
import { BusinessNotFound, NotFoundPage, RequireAccess, RouteErrorPage } from './RouteStates.jsx';

/** Route table, shared by the browser router and the tests' memory router. */
export const routes = [
  {
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <Navigate to="/businesses" replace /> },
      {
        element: <GuestOnly />,
        children: [
          {
            element: <AuthLayout />,
            children: [
              { path: 'login', element: <LoginPage /> },
              { path: 'register', element: <RegisterPage /> },
            ],
          },
        ],
      },
      {
        element: <AuthLayout />,
        children: [{ path: 'forgot-password', element: <ForgotPasswordPage /> }],
      },
      {
        // Signed-in area (UX guard only; the API enforces access on every request).
        element: <RequireAuth />,
        children: [
          { path: 'onboarding', element: <OnboardingPage /> },
          { path: 'businesses', element: <BusinessesPage /> },
          // Fixed redirect target for Facebook login (META_OAUTH_REDIRECT_URI).
          { path: 'oauth/meta/callback', element: <MetaOAuthCallbackPage /> },
          // Store editor preview frame; the API checks the business membership on every call.
          {
            path: 'store-preview/:businessId',
            element: (
              <Suspense fallback={null}>
                <storePages.Preview />
              </Suspense>
            ),
          },
          {
            path: 'app/:businessId',
            element: (
              <Suspense fallback={<div className="min-h-dvh bg-bg" />}>
                <BusinessLayout />
              </Suspense>
            ),
            children: [
              { index: true, element: <Navigate to="overview" replace /> },
              ...Object.entries(sectionPages).map(([section, Page]) => ({
                path: section,
                element: (
                  <RequireAccess section={section}>
                    <Page />
                  </RequireAccess>
                ),
              })),
              { path: '*', element: <BusinessNotFound /> },
            ],
          },
        ],
      },
      {
        // Public storefront: outside RequireAuth, light-only, with its own loading screen.
        path: 'store/:slug',
        element: (
          <Suspense fallback={<div style={{ minHeight: '100dvh', background: '#fafaf7' }} />}>
            <storePages.Layout />
          </Suspense>
        ),
        children: [
          { index: true, element: <storePages.Home /> },
          { path: 'products', element: <storePages.Catalog /> },
          { path: 'products/:productSlug', element: <storePages.Product /> },
          { path: 'cart', element: <storePages.Cart /> },
          { path: 'wishlist', element: <storePages.Wishlist /> },
          { path: 'checkout', element: <storePages.Checkout /> },
          { path: 'orders/track', element: <storePages.Track /> },
          { path: 'pages/:policy', element: <storePages.Policy /> },
          { path: 'contact', element: <storePages.Contact /> },
          { path: 'about', element: <storePages.About /> },
          { path: 'faq', element: <storePages.Faq /> },
          { path: 'journal', element: <storePages.Journal /> },
          { path: 'journal/:postSlug', element: <storePages.JournalPost /> },
          { path: 'newsletter', element: <storePages.Newsletter /> },
          { path: 'account/sign-in', element: <storePages.SignIn /> },
          { path: 'account/register', element: <storePages.Register /> },
          { path: 'account/forgot-password', element: <storePages.ForgotPassword /> },
          { path: 'account/reset', element: <storePages.ResetPassword /> },
          { path: 'account/verify', element: <storePages.VerifyEmail /> },
          {
            path: 'account',
            element: <storePages.Account />,
            children: [
              { index: true, element: <storePages.AccountOverview /> },
              { path: 'orders', element: <storePages.AccountOrders /> },
              { path: 'orders/:orderNumber', element: <storePages.AccountOrder /> },
              { path: 'profile', element: <storePages.AccountProfile /> },
              { path: 'addresses', element: <storePages.AccountAddresses /> },
              { path: 'security', element: <storePages.AccountSecurity /> },
            ],
          },
          { path: '*', element: <storePages.Missing /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
