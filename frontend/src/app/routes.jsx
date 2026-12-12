import { Navigate } from 'react-router';
import { AuthLayout } from '../layouts/AuthLayout.jsx';
import { GuestOnly, RequireAuth } from './AuthGuards.jsx';
import { BusinessLayout } from '../layouts/BusinessLayout.jsx';
import {
  BusinessesPage,
  ForgotPasswordPage,
  LoginPage,
  MetaOAuthCallbackPage,
  OnboardingPage,
  RegisterPage,
  sectionPages,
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
          {
            path: 'app/:businessId',
            element: <BusinessLayout />,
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
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
