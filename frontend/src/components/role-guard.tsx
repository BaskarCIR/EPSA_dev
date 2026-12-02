import { useAuth } from "@/contexts/auth-context";
import { Navigate } from "react-router-dom";
import { UserRole, hasPermission, isValidRole } from "@/lib/roles";
import { LoadingScreen } from '@/components/loading-screen';
import { toast } from "sonner";

interface RoleGuardProps {
  children: React.ReactNode;
  allowedRoles: UserRole[];
  fallbackPath?: string;
}

export function RoleGuard({ 
  children, 
  allowedRoles, 
  fallbackPath = "/dashboard" 
}: RoleGuardProps) {
  const { userRole, loading } = useAuth();

  if (loading) {
    return <LoadingScreen fullScreen={false} />;
  }

  // Check if user has a valid role and if it's included in allowed roles
  if (!userRole || !isValidRole(userRole) || !allowedRoles.some(role => hasPermission(userRole as UserRole, role))) {
    toast.error("You do not have the necessary permissions to access this page.");
    return <Navigate to={fallbackPath} replace />;
  }

  return <>{children}</>;
} 