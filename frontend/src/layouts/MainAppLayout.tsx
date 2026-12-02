import { AppSidebar } from "@/components/app-sidebar"
import { SidebarProvider } from "@/components/ui/sidebar"
import { useLocation, useNavigate } from "react-router-dom"
import { SuspenseOutlet } from "@/components/SuspenseOutlet"
import { ProtectedRoute } from "@/components/protected-route"
import { LoadingScreen } from "@/components/loading-screen"
import { LoadErrorCard } from "@/components/LoadErrorCard"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/contexts/auth-context"
import { useUser } from "@/contexts/UserContext";
import { useEffect, useState } from "react"
import { Timestamp } from "firebase/firestore"
import usePageView from '@/hooks/usePageView'
import { hasPendingOrgRequest } from '@/lib/org-pending'

export default function MainAppLayout() {
  usePageView();
  const { loading } = useAuth();
  const { user, loading: userLoading, error, reloadUser } = useUser();
  const location = useLocation();
  const isMapPage = location.pathname === "/map" || location.pathname === "/sentiment-map";
  const isHomePage = location.pathname === "/";
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const navigate = useNavigate();
  const isUpgradePage = location.pathname === "/upgrade";
  const isCheckoutSuccessPage = location.pathname === "/checkout/success";

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail && e.detail.projectNo) {
        navigate(`/report/view/${e.detail.projectNo}`);
      }
    };
    window.addEventListener('navigate-to-report', handler);
    return () => window.removeEventListener('navigate-to-report', handler);
  }, [navigate]);

  useEffect(() => {
    // Skip authentication checks for home page, upgrade page, and checkout success
    if (isHomePage || isUpgradePage || isCheckoutSuccessPage) {
      return;
    }
    
    if (userLoading || error || !user) {
      return;
    }

    if (user) {
      if (!user.phoneNumber) {
        navigate("/auth/login/form", {
          replace: true,
          state: { from: location }
        });
        return;
      }

      if (hasPendingOrgRequest(user)) {
        navigate("/no-access/pending-org-approval", {
          replace: true,
          state: { reason: "pending-org-approval" }
        });
        return;
      }

      if (user.status !== "active") {
        navigate("/no-access/inactive-account", {
          replace: true,
          state: { reason: "account-inactive" }
        });
        return;
      }

      if (user.role === "default") {
        navigate("/no-access/unassigned-role", {
          replace: true,
          state: { reason: "unassigned-role" }
        });
        return;
      }

      if (!user.organization) {
        navigate("/no-access/no-organization-account", { replace: true, state: { reason: "no-organization-account" } });
        return;
      }
      
      const subscription = (user as any).subscription || (user.organization as any).subscription;
      const now = new Date();
      
      // Strict mode: no active subscription => send user to Upgrade page
      if (!subscription) {
        navigate("/upgrade", { replace: true, state: { reason: "no-active-subscription" } });
        return;
      }

      // Check subscription expiration (prefer currentPeriodEnd; fallback to legacy endDate)
      const endRaw = (subscription as any).currentPeriodEnd ?? subscription.endDate;
      const endDate = endRaw instanceof Timestamp 
        ? endRaw.toDate() 
        : endRaw 
          ? new Date(endRaw) 
          : null;

      // Check if subscription is expired
      if (endDate && endDate < now) {
        // Check if it's a trial
        if (subscription.isTrial || subscription.is_trial) {
          navigate("/no-access/trial-expired", { replace: true, state: { reason: "trial-expired" } });
        } else {
          navigate("/no-access/expired-subscription", { replace: true, state: { reason: "expired-subscription" } });
        }
        return;
      }

      // Check billing status - only "active" and "trialing" are valid
      const validStatuses = ["active", "trialing"];
      if (!validStatuses.includes(subscription.billingStatus)) {
        const reason = subscription.billingStatus === "cancelled"
          ? "cancelled-subscription"
          : subscription.billingStatus === "past_due" || subscription.billingStatus === "unpaid"
          ? "payment-required"
          : "inactive-subscription";
        navigate("/no-access/no-organization-subscription", { replace: true, state: { reason } });
        return;
      }
    }
  }, [user, userLoading, error, navigate, isHomePage, isUpgradePage, isCheckoutSuccessPage, location]);

  const profileErrorScreen = (
    <ProtectedRoute>
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full space-y-4">
          <LoadErrorCard
            message="Could not load your profile. Subscription and account checks are paused until your profile loads."
            onRetry={() => void reloadUser()}
          />
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => navigate('/auth/login')}
          >
            Return to sign in
          </Button>
        </div>
      </div>
    </ProtectedRoute>
  );

  // For home page, render without authentication protection
  if (isHomePage) {
    return (
      <>
        <LoadingScreen isLoading={loading || userLoading} />
        <SuspenseOutlet />
      </>
    );
  }

  if (!isHomePage && !userLoading && error && !user) {
    return profileErrorScreen;
  }

  if (isMapPage) {
    return (
      <ProtectedRoute>
        <LoadingScreen isLoading={loading || userLoading} />
        <div className="fixed inset-0 overflow-hidden">
          <SuspenseOutlet />
        </div>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute>
      <LoadingScreen isLoading={loading || userLoading} />
      <div className="h-screen w-screen overflow-hidden">
        <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen} className="flex h-full">
          <div className="flex flex-1">
            <AppSidebar />
            <div className="flex flex-col flex-1 overflow-auto">
              <div className="flex h-16 items-center gap-4 border-b px-4 md:hidden">
                {/* Mobile trigger remains */}
              </div>
              <SuspenseOutlet />
            </div>
          </div>
        </SidebarProvider>
      </div>
    </ProtectedRoute>
  );
}
