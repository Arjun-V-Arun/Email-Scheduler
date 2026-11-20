import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, BrowserRouter, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ApiError } from './api/client';
import { queryKeys } from './api/hooks';
import { ComposePage } from './pages/ComposePage';
import { EmailDetailPage } from './pages/EmailDetailPage';
import { EmailsPage } from './pages/EmailsPage';
import { LoginPage } from './pages/LoginPage';
import { ProtectedLayout } from './routes/ProtectedRoute';

// Any 401 (expired session) drops the cached user, which sends the app back to /login.
const onAuthError = (err: unknown) => {
  if (err instanceof ApiError && err.status === 401) queryClient.setQueryData(queryKeys.me, null);
};

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: onAuthError }),
  mutationCache: new MutationCache({ onError: onAuthError }),
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<ProtectedLayout />}>
            <Route path="/dashboard" element={<EmailsPage key="scheduled" tab="scheduled" />} />
            <Route path="/dashboard/sent" element={<EmailsPage key="sent" tab="sent" />} />
            <Route path="/compose" element={<ComposePage />} />
            <Route path="/emails/:id" element={<EmailDetailPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster position="top-right" richColors closeButton />
    </QueryClientProvider>
  );
}
