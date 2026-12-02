import type { ComponentType } from 'react';

export type PageEntry = {
  name: string;
  path: string;
  tier: 'light' | 'heavy';
  /** `import` = module loads only (avoids OOM on Map/Report). `render` = mount in happy-dom. */
  smoke: 'render' | 'import';
  loader: () => Promise<{ default: ComponentType }>;
};

/** Every routable page module under `src/pages`. */
export const PAGE_ENTRIES: PageEntry[] = [
  { name: 'HomePage', path: '/', tier: 'light', smoke: 'render', loader: () => import('@/pages/HomePage') },
  { name: 'DashboardPage', path: '/dashboard', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/DashboardPage') },
  { name: 'ProjectsPage', path: '/projects', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/ProjectsPage') },
  { name: 'ReportsListPage', path: '/reports', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/ReportsListPage') },
  { name: 'MapPage', path: '/map', tier: 'heavy', smoke: 'import', loader: () => import('@/pages/MapPage') },
  {
    name: 'SentimentMapPage',
    path: '/sentiment-map',
    tier: 'heavy',
    smoke: 'import',
    loader: () => import('@/pages/SentimentMapPage'),
  },
  { name: 'AccountPage', path: '/account', tier: 'light', smoke: 'render', loader: () => import('@/pages/AccountPage') },
  /** Render smoke OOMs in happy-dom; covered by import smoke + unit import suite. */
  { name: 'MyOrgPage', path: '/myorg', tier: 'light', smoke: 'import', loader: () => import('@/pages/MyOrgPage') },
  { name: 'BillingPlansPage', path: '/billing', tier: 'light', smoke: 'render', loader: () => import('@/pages/BillingPlansPage') },
  { name: 'UserGuidePage', path: '/user-guide', tier: 'light', smoke: 'render', loader: () => import('@/pages/UserGuidePage') },
  /** CIR-only; renders a live PDF preview from the API, so import smoke only. */
  {
    name: 'ReportBuilderPage',
    path: '/report-builder',
    tier: 'light',
    smoke: 'import',
    loader: () => import('@/pages/ReportBuilderPage'),
  },
  {
    name: 'ReportBuilderEditorPage',
    path: '/report-builder/test-project-id',
    tier: 'heavy',
    smoke: 'import',
    loader: () => import('@/pages/ReportBuilderEditorPage'),
  },
  {
    name: 'ReportTemplatesPage',
    path: '/report-builder/templates',
    tier: 'light',
    smoke: 'import',
    loader: () => import('@/pages/ReportTemplatesPage'),
  },
  {
    name: 'ReportTemplateEditorPage',
    path: '/report-builder/templates/builtin-cir-esa',
    tier: 'heavy',
    smoke: 'import',
    loader: () => import('@/pages/ReportTemplateEditorPage'),
  },
  { name: 'UpgradePage', path: '/upgrade', tier: 'light', smoke: 'render', loader: () => import('@/pages/UpgradePage') },
  {
    name: 'ReportPage',
    path: '/report/test-project-id',
    tier: 'heavy',
    smoke: 'import',
    loader: () => import('@/pages/ReportPage'),
  },
  { name: 'LoginPage', path: '/auth/login', tier: 'light', smoke: 'render', loader: () => import('@/pages/LoginPage') },
  { name: 'RegisterPage', path: '/auth/register', tier: 'light', smoke: 'render', loader: () => import('@/pages/RegisterPage') },
  {
    name: 'UserDetailsPage',
    path: '/auth/login/form',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/UserDetailsPage'),
  },
  {
    name: 'PasswordResetPage',
    path: '/auth/reset-password',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/PasswordResetPage'),
  },
  { name: 'NoAccessPage', path: '/no-access/test', tier: 'light', smoke: 'render', loader: () => import('@/pages/NoAccessPage') },
  { name: 'ErrorPage', path: '/error', tier: 'light', smoke: 'render', loader: () => import('@/pages/ErrorPage') },
  { name: 'NotFoundPage', path: '/404', tier: 'light', smoke: 'render', loader: () => import('@/pages/NotFoundPage') },
  {
    name: 'TermsAndConditionsPage',
    path: '/terms-and-conditions',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/TermsAndConditionsPage'),
  },
  {
    name: 'PrivacyPolicyPage',
    path: '/privacy-policy',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/PrivacyPolicyPage'),
  },
  {
    name: 'CheckoutSuccessPage',
    path: '/checkout/success',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/CheckoutSuccessPage'),
  },
  {
    name: 'CheckoutCancelPage',
    path: '/checkout/cancel',
    tier: 'light',
    smoke: 'render',
    loader: () => import('@/pages/CheckoutCancelPage'),
  },
  { name: 'AdminDashboardPage', path: '/admin', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminDashboardPage') },
  { name: 'AdminUsersPage', path: '/admin/users', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminUsersPage') },
  {
    name: 'AdminOrganizationsPage',
    path: '/admin/organizations',
    tier: 'heavy',
    smoke: 'render',
    loader: () => import('@/pages/AdminOrganizationsPage'),
  },
  {
    name: 'AdminOrganizationViewPage',
    path: '/admin/organizations/org-test',
    tier: 'heavy',
    smoke: 'render',
    loader: () => import('@/pages/AdminOrganizationViewPage'),
  },
  {
    name: 'AdminSubscriptionsPage',
    path: '/admin/subscriptions',
    tier: 'heavy',
    smoke: 'render',
    loader: () => import('@/pages/AdminSubscriptionsPage'),
  },
  { name: 'AdminPlansPage', path: '/admin/plans', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminPlansPage') },
  { name: 'AdminInAppNoticesPage', path: '/admin/notices', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminInAppNoticesPage') },
  { name: 'AdminReportsPage', path: '/admin/reports', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminReportsPage') },
  { name: 'AdminUpdatesPage', path: '/admin/updates', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminUpdatesPage') },
  {
    name: 'AdminAnalyticsPage',
    path: '/admin/analytics',
    tier: 'heavy',
    smoke: 'render',
    loader: () => import('@/pages/AdminAnalyticsPage'),
  },
  {
    name: 'AdminApiCreditsPage',
    path: '/admin/api-credits',
    tier: 'heavy',
    smoke: 'import',
    loader: () => import('@/pages/AdminApiCreditsPage'),
  },
  { name: 'AdminFinancePage', path: '/admin/finance', tier: 'heavy', smoke: 'render', loader: () => import('@/pages/AdminFinancePage') },
];

export const RENDER_BUDGET_MS: Record<PageEntry['tier'], number> = {
  light: 4000,
  heavy: 12000,
};
