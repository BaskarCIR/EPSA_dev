import { createBrowserRouter, Navigate } from "react-router-dom";
import { lazyRoute } from "@/lib/lazyRoute";
import { LayerPacksLoader } from "@/components/LayerPacksLoader";
import MainAppLayout from "@/layouts/MainAppLayout";
import AuthLayout from "@/layouts/AuthLayout";
import { RoleGuard } from "@/components/role-guard";
import { CirOrgGuard } from "@/components/cir-org-guard";
import { UserRole } from "@/lib/roles";
import AdminLayout from "@/layouts/AdminLayout";
import { ProtectedRoute } from "@/components/protected-route";
import { FeatureErrorBoundary } from "@/components/FeatureErrorBoundary";
import { AppNoticeLayout } from "@/components/PlanChangeNoticeHost";

// Each route page is its own chunk; SuspenseOutlet holds the boundary.
const LoginPage = lazyRoute(() => import("@/pages/LoginPage"));
const PasswordResetPage = lazyRoute(() => import("@/pages/PasswordResetPage"));
const RegisterPage = lazyRoute(() => import("@/pages/RegisterPage"));
const UserDetailsPage = lazyRoute(() => import("@/pages/UserDetailsPage"));
const DashboardPage = lazyRoute(() => import("@/pages/DashboardPage"));
const ProjectsPage = lazyRoute(() => import("@/pages/ProjectsPage"));
const MapPage = lazyRoute(() => import("@/pages/MapPage"));
const SentimentMapPage = lazyRoute(() => import("@/pages/SentimentMapPage"));
const HomePage = lazyRoute(() => import("@/pages/HomePage"));
const AccountPage = lazyRoute(() => import("@/pages/AccountPage"));
const MyOrgPage = lazyRoute(() => import("@/pages/MyOrgPage"));
const NoAccessPage = lazyRoute(() => import("@/pages/NoAccessPage"));
const AdminDashboardPage = lazyRoute(() => import("@/pages/AdminDashboardPage"));
const AdminUsersPage = lazyRoute(() => import("@/pages/AdminUsersPage"));
const AdminOrganizationsPage = lazyRoute(() => import("@/pages/AdminOrganizationsPage"));
const AdminOrganizationViewPage = lazyRoute(() => import("@/pages/AdminOrganizationViewPage"));
const AdminSubscriptionsPage = lazyRoute(() => import("@/pages/AdminSubscriptionsPage"));
const AdminPlansPage = lazyRoute(() => import("@/pages/AdminPlansPage"));
const AdminInAppNoticesPage = lazyRoute(() => import("@/pages/AdminInAppNoticesPage"));
const AdminReportsPage = lazyRoute(() => import("@/pages/AdminReportsPage"));
const AdminUpdatesPage = lazyRoute(() => import("@/pages/AdminUpdatesPage"));
const AdminAnalyticsPage = lazyRoute(() => import("@/pages/AdminAnalyticsPage"));
const AdminApiCreditsPage = lazyRoute(() => import("@/pages/AdminApiCreditsPage"));
const AdminFinancePage = lazyRoute(() => import("@/pages/AdminFinancePage"));
const ReportPage = lazyRoute(() => import("@/pages/ReportPage"));
const ReportsListPage = lazyRoute(() => import("@/pages/ReportsListPage"));
const NotFoundPage = lazyRoute(() => import("@/pages/NotFoundPage"));
const ErrorPage = lazyRoute(() => import("@/pages/ErrorPage"));
const TermsAndConditionsPage = lazyRoute(() => import("@/pages/TermsAndConditionsPage"));
const PrivacyPolicyPage = lazyRoute(() => import("@/pages/PrivacyPolicyPage"));
const CheckoutSuccessPage = lazyRoute(() => import("@/pages/CheckoutSuccessPage"));
const CheckoutCancelPage = lazyRoute(() => import("@/pages/CheckoutCancelPage"));
const UpgradePage = lazyRoute(() => import("@/pages/UpgradePage"));
const BillingPlansPage = lazyRoute(() => import("@/pages/BillingPlansPage"));
const LayerPacksPage = lazyRoute(() => import("@/pages/LayerPacksPage"));
const UserGuidePage = lazyRoute(() => import("@/pages/UserGuidePage"));
const ReportBuilderPage = lazyRoute(() => import("@/pages/ReportBuilderPage"));
const ReportBuilderEditorPage = lazyRoute(() => import("@/pages/ReportBuilderEditorPage"));
const ReportTemplatesPage = lazyRoute(() => import("@/pages/ReportTemplatesPage"));
const ReportTemplateEditorPage = lazyRoute(() => import("@/pages/ReportTemplateEditorPage"));

export const router = createBrowserRouter([
    {
        element: <AppNoticeLayout />,
        children: [
    {
        path: "/",
        element: <MainAppLayout />,
        children: [
            {
                index: true,
                element: <HomePage />,
            },
            {
                path: "dashboard",
                element: <DashboardPage />
            },
            {
                path: "projects",
                element: <ProjectsPage />
            },
            {
                path: "reports",
                element: <ReportsListPage />
            },
            {
                path: "map",
                element: (
                    <FeatureErrorBoundary featureName="Map">
                        <MapPage />
                    </FeatureErrorBoundary>
                )
            },
            {
                path: "sentiment-map",
                element: (
                    <FeatureErrorBoundary featureName="County sentiment map">
                        <SentimentMapPage />
                    </FeatureErrorBoundary>
                )
            },
            {
                path: "account",
                element: <AccountPage />
            },
            {
                path: "myorg",
                element: (
                    <RoleGuard allowedRoles={[UserRole.SUPER_ADMIN, UserRole.ORG_ADMIN]}>
                        <MyOrgPage />
                    </RoleGuard>
                )
            },
            {
                path: "billing",
                element: <BillingPlansPage />
            },
            {
                // Cleantech Industry Resources users only (backend enforces the same rule)
                path: "report-builder",
                element: (
                    <CirOrgGuard>
                        <FeatureErrorBoundary featureName="Report Builder">
                            <ReportBuilderPage />
                        </FeatureErrorBoundary>
                    </CirOrgGuard>
                )
            },
            {
                // Declared before :projectId so "templates" is not read as a project id.
                path: "report-builder/templates",
                element: (
                    <CirOrgGuard>
                        <FeatureErrorBoundary featureName="Report templates">
                            <ReportTemplatesPage />
                        </FeatureErrorBoundary>
                    </CirOrgGuard>
                )
            },
            {
                path: "report-builder/templates/:templateId",
                element: (
                    <CirOrgGuard>
                        <FeatureErrorBoundary featureName="Report template">
                            <ReportTemplateEditorPage />
                        </FeatureErrorBoundary>
                    </CirOrgGuard>
                )
            },
            {
                path: "report-builder/:projectId",
                element: (
                    <CirOrgGuard>
                        <FeatureErrorBoundary featureName="Report Builder">
                            <ReportBuilderEditorPage />
                        </FeatureErrorBoundary>
                    </CirOrgGuard>
                )
            },
            {
                path: "report-builder/:projectId/:reportType",
                element: (
                    <CirOrgGuard>
                        <FeatureErrorBoundary featureName="Report Builder">
                            <ReportBuilderEditorPage />
                        </FeatureErrorBoundary>
                    </CirOrgGuard>
                )
            },
        ]
    },
    {
        path: "/user-guide",
        element: (
            <ProtectedRoute>
                <UserGuidePage />
            </ProtectedRoute>
        )
    },
    {
        path: "/upgrade",
        element: <UpgradePage />
    },
    {
        // Basic-plan layer packs. Kept separate from /upgrade, which stays
        // Pro/Premium/Enterprise only.
        path: "/layer-packs",
        element: (
            <ProtectedRoute fallback={<LayerPacksLoader />}>
                <LayerPacksPage />
            </ProtectedRoute>
        )
    },
    {
        path: "/report/:projectNo",
        element: (
            <ProtectedRoute>
                <FeatureErrorBoundary featureName="Report">
                    <ReportPage />
                </FeatureErrorBoundary>
            </ProtectedRoute>
        )
    },
    {
        path: "/auth",
        element: <AuthLayout />,
        children: [
            {
                index: true,
                element: <Navigate to="/dashboard" replace />,
            },
            {
                path: "login",
                element: <LoginPage />
            },
            {
              path: "login/form",
              element: <UserDetailsPage />
            },
            {
                path: "register",
                element: <RegisterPage />
            },
            {
                path: "reset-password",
                element: <PasswordResetPage />
            }
        ]
    },
    {
        path: "/no-access/:reason",
        element: <NoAccessPage />
    },
    {
        path: "/error",
        element: <ErrorPage />
    },
    {
        path: "/404",
        element: <NotFoundPage />
    },
    {
        path: "/terms-and-conditions",
        element: <TermsAndConditionsPage />
    },
    {
        path: "/privacy-policy",
        element: <PrivacyPolicyPage />
    },
    {
        path: "/checkout/success",
        element: (
            <ProtectedRoute>
                <CheckoutSuccessPage />
            </ProtectedRoute>
        )
    },
    {
        path: "/checkout/cancel",
        element: (
            <ProtectedRoute>
                <CheckoutCancelPage />
            </ProtectedRoute>
        )
    },
    {
        path: "/admin",
        element: (
            <RoleGuard allowedRoles={[UserRole.SUPER_ADMIN]}>
                <AdminLayout />
            </RoleGuard>
        ),
        children: [
            {
                index: true,
                element: <AdminDashboardPage />
            },
            {
                path: "users",
                element: <AdminUsersPage />
            },
            {
                path: "organizations",
                element: <AdminOrganizationsPage />
            },
            {
                path: "organizations/:orgId",
                element: <AdminOrganizationViewPage />
            },
            {
                path: "subscriptions",
                element: <AdminSubscriptionsPage />
            },
            {
                path: "plans",
                element: <AdminPlansPage />
            },
            {
                path: "notices",
                element: <AdminInAppNoticesPage />
            },
            {
                path: "reports",
                element: <AdminReportsPage />
            },
            {
                path: "updates",
                element: <AdminUpdatesPage />
            },
            {
                path: "analytics",
                element: <AdminAnalyticsPage />
            },
            {
                path: "api-credits",
                element: <AdminApiCreditsPage />
            },
            {
                path: "finance",
                element: <AdminFinancePage />
            }
        ]
    },
    {
        path: "*",
        element: <NotFoundPage />
    }
        ]
    }
]);