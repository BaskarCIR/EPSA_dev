import { useLocation, useParams, useNavigate } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { useUser } from "@/contexts/UserContext";
import { useEffect, useRef, useState } from "react";
import { hasPendingOrgRequest } from "@/lib/org-pending";
import { Timestamp } from "firebase/firestore";
import { Building2, Clock, Loader2, LogOut, RefreshCw } from "lucide-react";

const messages: Record<string, string> = {
    "no-organization-account":
        "You need to create an organization and choose a plan to get started. Let's set that up for you!",
    "no-subscription":
        "It looks like your organization does not have a subscription. Please contact your administrator.",
    "inactive-subscription":
        "It looks like your organization's subscription is not active. Please contact your administrator to resolve the issue.",
    "expired-subscription":
        "It looks like your organization's subscription has expired. Please renew your subscription to regain access.",
    "trial-expired":
        "Your trial period has ended. Please subscribe to a plan to continue using EPSA.",
    "cancelled-subscription":
        "Your subscription has been cancelled. Please renew your subscription to regain access.",
    "payment-required":
        "Your subscription payment is required. Please update your payment method to continue using EPSA.",
    "account-inactive":
        "Your account isn't fully active just yet. Just ping the EPSA team they're around almost all the time!",
    "unassigned-role":
        "Your account is almost ready! Please contact the EPSA team to complete the setup.",
    "api-error":
        "Unable to fetch your user information. Please try again later or contact support if the issue persists.",
    "enterprise-only":
        "This page is only available for Enterprise plan organizations. Please upgrade to Enterprise plan to access organization management features.",
    "pending-org-approval":
        "Your request to join an existing organization is waiting for approval from your organization's administrator.",
};

const UPGRADE_REDIRECT_REASONS = [
    "unassigned-role",
    "no-subscription",
    "no-organization-account",
    "trial-expired",
    "expired-subscription",
    "cancelled-subscription",
];

const pageBackgroundStyle = {
    backgroundImage: 'url("/img/Login-bg.png")',
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
} as const;

export default function NoAccessPage() {
    const { reason: paramReason } = useParams<{ reason: string }>();
    const location = useLocation();
    const navigate = useNavigate();
    const stateReason = (location.state as { reason?: string })?.reason;
    const reason = stateReason || paramReason || "";
    const { user, reloadUser, loading: userLoading } = useUser();
    const { logout } = useAuth();
    const checkIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const hasCheckedRef = useRef(false);
    const [refreshing, setRefreshing] = useState(false);

    const isPendingOrgPage =
        reason === "pending-org-approval" || hasPendingOrgRequest(user);

    const requestedOrgName =
        user?.requestedOrganizationName ||
        user?.organizationName ||
        (location.state as { message?: string })?.message ||
        "your organization";

    const checkUserAccess = () => {
        if (!user || userLoading) return false;
        if (hasPendingOrgRequest(user)) return false;

        if (user.status !== "active") return false;
        if (user.role === "default") return false;
        if (!user.phoneNumber) return false;
        if (!user.organization) return false;

        const subscription = user.subscription || (user.organization as { subscription?: unknown }).subscription;
        const now = new Date();

        if (!subscription) {
            return true;
        }

        const endRaw = (subscription as { currentPeriodEnd?: unknown; endDate?: unknown }).currentPeriodEnd
            ?? (subscription as { endDate?: unknown }).endDate;
        const endDate = endRaw instanceof Timestamp
            ? endRaw.toDate()
            : endRaw
                ? new Date(endRaw as string)
                : null;

        if (endDate && endDate < now) {
            return false;
        }

        const validStatuses = ["active", "trialing"];
        if (!validStatuses.includes((subscription as { billingStatus?: string }).billingStatus || "")) {
            return false;
        }

        return true;
    };

    useEffect(() => {
        if (isPendingOrgPage) return;
        if (UPGRADE_REDIRECT_REASONS.includes(reason)) {
            navigate("/upgrade", { replace: true });
        }
    }, [reason, navigate, isPendingOrgPage]);

    useEffect(() => {
        if (!hasCheckedRef.current) {
            hasCheckedRef.current = true;
            void reloadUser();
        }

        checkIntervalRef.current = setInterval(async () => {
            await reloadUser();
            if (checkUserAccess()) {
                navigate("/dashboard", { replace: true });
            }
        }, 5000);

        return () => {
            if (checkIntervalRef.current) {
                clearInterval(checkIntervalRef.current);
            }
        };
    }, [reloadUser, navigate]);

    useEffect(() => {
        if (user && !userLoading && checkUserAccess()) {
            navigate("/dashboard", { replace: true });
        }
    }, [user, userLoading, navigate]);

    if (!isPendingOrgPage && UPGRADE_REDIRECT_REASONS.includes(reason)) {
        return null;
    }

    const customMessage = (location.state as { message?: string })?.message;
    const message = customMessage || (reason && messages[reason]
        ? messages[reason]
        : "You do not have access to this page.");

    const showDemoButton = [
        "no-organization-account",
        "inactive-subscription",
        "expired-subscription",
        "trial-expired",
        "cancelled-subscription",
        "payment-required",
    ].includes(reason);

    const handleRetry = async () => {
        setRefreshing(true);
        try {
            await reloadUser();
            setTimeout(() => {
                if (checkUserAccess()) {
                    navigate("/dashboard", { replace: true });
                } else if (!isPendingOrgPage) {
                    navigate("/map", { replace: true });
                }
            }, 500);
        } finally {
            setRefreshing(false);
        }
    };

    const handleLogout = async () => {
        try {
            await logout();
            window.location.href = "/auth/login";
        } catch (error) {
            console.error("Logout error:", error);
        }
    };

    if (isPendingOrgPage) {
        return (
            <div
                className="flex min-h-svh flex-col items-center justify-center p-4 md:p-6"
                style={pageBackgroundStyle}
            >
                <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 max-w-3xl w-full">
                    <CardContent className="grid p-0 md:grid-cols-2">
                        <div className="p-6 md:p-8 flex flex-col justify-between gap-6 bg-black/40 md:rounded-l-lg">
                            <div className="space-y-4">
                                <div className="inline-flex items-center gap-2 rounded-full bg-amber-500/20 border border-amber-400/30 px-3 py-1 text-amber-100 text-xs font-medium">
                                    <Clock className="h-3.5 w-3.5" />
                                    Pending approval
                                </div>
                                <h1 className="text-2xl md:text-3xl font-extrabold text-white drop-shadow">
                                    Waiting for your organization
                                </h1>
                                <p className="text-gray-100 leading-relaxed">
                                    {messages["pending-org-approval"]}
                                </p>
                                <div className="rounded-lg border border-white/15 bg-white/5 p-4 space-y-2">
                                    <div className="flex items-start gap-3">
                                        <Building2 className="h-5 w-5 text-blue-200 mt-0.5 shrink-0" />
                                        <div className="min-w-0">
                                            <p className="text-xs uppercase tracking-wide text-gray-400">Requested organization</p>
                                            <p className="text-white font-semibold truncate">{requestedOrgName}</p>
                                        </div>
                                    </div>
                                    {user?.email ? (
                                        <p className="text-sm text-gray-300 pl-8">
                                            Signed in as <span className="text-white">{user.email}</span>
                                        </p>
                                    ) : null}
                                </div>
                                <p className="text-sm text-gray-300">
                                    Your organization&apos;s administrator has been notified. You&apos;ll get access once they approve your request. This page will update automatically.
                                </p>
                                <p className="text-sm text-gray-400">
                                    Questions? Email{" "}
                                    <a href="mailto:support@epsa.app" className="underline text-blue-200 hover:text-blue-100">
                                        support@epsa.app
                                    </a>
                                </p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-3">
                                <Button
                                    variant="outline"
                                    className="text-base font-semibold bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                                    onClick={handleRetry}
                                    disabled={refreshing || userLoading}
                                >
                                    {refreshing || userLoading ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                        <RefreshCw className="h-4 w-4 mr-2" />
                                    )}
                                    Check approval status
                                </Button>
                                <Button
                                    variant="ghost"
                                    className="text-base text-red-300 hover:text-red-200 hover:bg-white/10"
                                    onClick={handleLogout}
                                >
                                    <LogOut className="h-4 w-4 mr-2" />
                                    Log out
                                </Button>
                            </div>
                        </div>
                        <div className="hidden md:block">
                            <img
                                src="/img/error-img.webp"
                                alt=""
                                className="w-full object-cover md:h-full md:max-w-md md:rounded-none"
                            />
                        </div>
                    </CardContent>
                </Card>
                <footer className="mt-6 text-center text-gray-400 text-xs w-full">
                    © {new Date().getFullYear()} CIR Inc. All rights reserved.
                    <br />
                    <a href="/privacy-policy" className="text-blue-200 hover:underline">Privacy Policy</a>
                    {" | "}
                    <a href="/terms-and-conditions" className="text-blue-200 hover:underline">Terms of Service</a>
                </footer>
            </div>
        );
    }

    return (
        <div
            className="flex min-h-svh flex-col items-center justify-center p-4 md:p-6"
            style={pageBackgroundStyle}
        >
            <Card className="overflow-hidden p-0 bg-black/30 backdrop-blur-md border-0 max-w-3xl w-full">
                <CardContent className="grid p-0 md:grid-cols-2">
                    <div className="p-4 md:p-8 flex flex-col justify-between items-start h-full bg-black/40 rounded-l-lg">
                        <div>
                            <h1 className="text-3xl font-extrabold mb-4 text-white drop-shadow">Almost There!</h1>
                            <p className="text-lg text-gray-100 mb-4 font-medium leading-relaxed">{message}</p>
                            <p className="text-gray-300 mb-4 text-base">
                                If you think this is a mistake, please reach out at{" "}
                                <a href="mailto:support@epsa.app" className="underline text-blue-200">support@epsa.app</a>
                            </p>
                        </div>
                        <div className="w-full flex flex-col gap-3 mt-6">
                            <Button
                                variant="outline"
                                className="w-full md:w-auto text-base font-semibold shadow-lg bg-white/10 border-white/20 text-white hover:bg-white/20 hover:text-white"
                                onClick={handleRetry}
                                disabled={refreshing}
                            >
                                {refreshing ? (
                                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                ) : null}
                                Retry
                            </Button>
                            {showDemoButton ? (
                                <Button
                                    className="w-full md:w-auto text-base font-semibold shadow-lg"
                                    onClick={() => {
                                        window.open(
                                            "https://outlook.office.com/bookwithme/user/37baed6fcd8d4018b26b0dd2bfec5996%40cleantechir.com/meetingtype/zMmsP_8SzUy67gQJGZi81A2?anonymous&ismsaljsauthenabled",
                                            "_blank"
                                        );
                                    }}
                                >
                                    Book a Demo
                                </Button>
                            ) : null}
                        </div>
                    </div>
                    <div className="hidden md:block">
                        <img
                            src="/img/error-img.webp"
                            alt=""
                            className="w-full object-cover rounded-lg shadow-lg md:h-full md:w-auto md:max-w-md md:rounded-none md:shadow-none"
                        />
                    </div>
                </CardContent>
            </Card>
            <footer className="mt-6 text-center text-gray-400 text-xs w-full">
                © {new Date().getFullYear()} CIR Inc. All rights reserved.
                <br />
                <a href="/privacy-policy" className="text-blue-200 hover:underline">Privacy Policy</a> |{" "}
                <a href="/terms-and-conditions" className="text-blue-200 hover:underline">Terms of Service</a>
                <Button
                    variant="ghost"
                    className="ml-2 text-xs text-red-400 hover:text-red-600"
                    onClick={handleLogout}
                >
                    Logout
                </Button>
            </footer>
        </div>
    );
}
