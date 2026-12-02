import '@testing-library/jest-dom/vitest';
import { runPageSmokeSuite } from '@/test/smoke/runPageSmokeSuite';

runPageSmokeSuite('light static pages', [
  { name: 'HomePage', path: '/', loader: () => import('@/pages/HomePage') },
  { name: 'ErrorPage', path: '/error', loader: () => import('@/pages/ErrorPage') },
  { name: 'NotFoundPage', path: '/404', loader: () => import('@/pages/NotFoundPage') },
  { name: 'NoAccessPage', path: '/no-access/test', loader: () => import('@/pages/NoAccessPage') },
  { name: 'TermsAndConditionsPage', path: '/terms-and-conditions', loader: () => import('@/pages/TermsAndConditionsPage') },
  { name: 'PrivacyPolicyPage', path: '/privacy-policy', loader: () => import('@/pages/PrivacyPolicyPage') },
  { name: 'UserGuidePage', path: '/user-guide', loader: () => import('@/pages/UserGuidePage') },
]);
