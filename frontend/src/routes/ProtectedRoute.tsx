import { Navigate } from 'react-router-dom';
import { useMe } from '@/api/hooks';
import { AppLayout } from '@/components/layout/AppLayout';
import { FullPageSpinner } from '@/components/ui/Spinner';

/** Gate for every logged-in page: no session means back to /login. */
export function ProtectedLayout() {
  const { data: user, isLoading } = useMe();
  if (isLoading) return <FullPageSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  return <AppLayout user={user} />;
}
