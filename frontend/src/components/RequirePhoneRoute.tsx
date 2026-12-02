import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { LoadingScreen } from '@/components/loading-screen';

export function RequirePhoneRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading, user  } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingScreen isLoading={loading} />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/auth/login" state={{ from: location }} replace />;
  }

  if (user && !user.phoneNumber) {
  // no phone on file → send to the details page
  return (
    <Navigate
      to="/auth/login/form"
      state={{ from: location }}
      replace
    />
  );
}

  return <>{children}</>;
} 