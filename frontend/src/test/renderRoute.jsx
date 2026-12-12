import { render } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { routes } from '../app/routes.jsx';
import { AuthProvider } from '../features/auth/AuthProvider.jsx';
import { ToastProvider } from '../shared/ui/Toast.jsx';

/**
 * Renders the real route table at `path` inside the real AuthProvider, as the app does, using an
 * in-memory history. Tests decide the session by mocking the API (see mockApi.js).
 */
export function renderRoute(path) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const result = render(
    <ToastProvider>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </ToastProvider>,
  );
  return { ...result, router };
}
