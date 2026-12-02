import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { toast } from "sonner";

import { LoadingScreen } from "@/components/loading-screen";
import { useAuth } from "@/contexts/auth-context";
import { isCirOrganization } from "@/lib/cirAccess";

interface CirOrgGuardProps {
  children: React.ReactNode;
  fallbackPath?: string;
}

/** Renders children only for members of the Cleantech Industry Resources organization. */
export function CirOrgGuard({ children, fallbackPath = "/dashboard" }: CirOrgGuardProps) {
  const { loading, user, organizationId } = useAuth();
  const allowed = isCirOrganization(organizationId);

  useEffect(() => {
    if (!loading && user && !allowed) {
      toast.error("This tool is available to Cleantech Industry Resources users only.");
    }
  }, [loading, user, allowed]);

  if (loading) {
    return <LoadingScreen fullScreen={false} />;
  }
  if (!user) {
    return <Navigate to="/auth/login" replace />;
  }
  if (!allowed) {
    return <Navigate to={fallbackPath} replace />;
  }
  return <>{children}</>;
}
