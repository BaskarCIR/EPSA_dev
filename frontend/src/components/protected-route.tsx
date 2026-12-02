import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { LoadingScreen } from '@/components/loading-screen';

export function ProtectedRoute({
  children,
  fallback,
}: {
  children: React.ReactNode;
  /** Shown while auth resolves. Defaults to the app-wide splash. */
  fallback?: React.ReactNode;
}) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <>{fallback ?? <LoadingScreen isLoading={loading} />}</>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/auth/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
