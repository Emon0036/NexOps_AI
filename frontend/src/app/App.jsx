import { Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider } from '../features/auth/AuthProvider.jsx';
import { PageSkeleton } from '../shared/ui/states.jsx';
import { ToastProvider } from '../shared/ui/Toast.jsx';
import { routes } from './routes.jsx';

const router = createBrowserRouter(routes);

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Suspense
          fallback={
            <div className="p-8">
              <PageSkeleton />
            </div>
          }
        >
          <RouterProvider router={router} />
        </Suspense>
      </AuthProvider>
    </ToastProvider>
  );
}
