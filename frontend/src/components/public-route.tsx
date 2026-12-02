import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { useUser } from '@/contexts/UserContext';
import { Timestamp } from 'firebase/firestore';
import { LoadingScreen } from '@/components/loading-screen';

export function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  const { user, loading: userLoading } = useUser();
  const location = useLocation();

  if (loading || userLoading) {
    return <LoadingScreen isLoading={loading} />;
  }

  if (isAuthenticated) {
    // Ensure we have user info before running checks
    if (!user) {
      return <LoadingScreen isLoading={true} />;
    }
    // Allow onboarding form if we're already on it and phone is missing
    if (location.pathname === "/auth/login/form") {
      if (!user?.phoneNumber) {
        return <>{children}</>;
      }
      // If phone exists and we're on the form, we'll fall through to other checks/redirects
    }

    // 1) Missing phone in our DB record? Route to onboarding (avoid self-redirect)
    if (!user?.phoneNumber && location.pathname !== "/auth/login/form") {
      return <Navigate to="/auth/login/form" state={{ from: location }} replace />;
    }

    // 2) Missing organization?
    if (!user.organization) {
      return (
        <Navigate
          to="/no-access/no-organization-account"
          state={{ reason: "no-organization-account" }}
          replace
        />
      );
    }

    // 3) Check subscription status
    const subscription =
      (user as any).subscription ?? (user.organization as any).subscription;
    
    // Basic plan: No subscription is allowed (pay-per-report model)
    if (subscription) {
      const now = new Date();
      // Prefer currentPeriodEnd; fallback to legacy endDate
      const endRaw = (subscription as any).currentPeriodEnd ?? subscription.endDate;
      const endDate =
        endRaw instanceof Timestamp
          ? endRaw.toDate()
          : endRaw
          ? new Date(endRaw)
          : null;

      // Check if subscription is expired
      if (endDate && endDate < now) {
        // Check if it's a trial
        if (subscription.isTrial || subscription.is_trial) {
          return (
            <Navigate
              to="/no-access/trial-expired"
              state={{ reason: "trial-expired" }}
              replace
            />
          );
        } else {
          return (
            <Navigate
              to="/no-access/expired-subscription"
              state={{ reason: "expired-subscription" }}
              replace
            />
          );
        }
      }

      // Check billing status - only "active" and "trialing" are valid
      const validStatuses = ["active", "trialing"];
      if (!validStatuses.includes(subscription.billingStatus)) {
        const reason = subscription.billingStatus === "cancelled" 
          ? "cancelled-subscription"
          : subscription.billingStatus === "past_due" || subscription.billingStatus === "unpaid"
          ? "payment-required"
          : "inactive-subscription";
        return (
          <Navigate
            to="/no-access/no-organization-subscription"
            state={{ reason }}
            replace
          />
        );
      }
    }

    // 5) Block users whose email is not verified yet
    if ((user as any).emailVerified === false) {
      return (
        <Navigate
          to="/no-access/inactive-account"
          state={{ reason: "account-inactive" }}
          replace
        />
      );
    }

    // 6) Check if user account is active (do not rely on legacy status field)
    if ((user as any).isActive === false) {
      return (
        <Navigate
          to="/no-access/inactive-account"
          state={{ reason: "account-inactive" }}
          replace
        />
      );
    }

    // 7) Block users with default role
    if (user.role === 'default') {
      return (
        <Navigate
          to="/no-access/unassigned-role"
          state={{ reason: "unassigned-role" }}
          replace
        />
      );
    }

    // 8) All checks passed → dashboard
    return <Navigate to="/dashboard" state={{ from: location }} replace />;
  }

  return <>{children}</>;
} 