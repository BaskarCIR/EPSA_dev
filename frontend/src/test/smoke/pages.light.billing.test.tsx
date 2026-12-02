import '@testing-library/jest-dom/vitest';
import { runPageSmokeSuite } from '@/test/smoke/runPageSmokeSuite';

runPageSmokeSuite('light billing pages', [
  { name: 'BillingPlansPage', path: '/billing', loader: () => import('@/pages/BillingPlansPage') },
  { name: 'UpgradePage', path: '/upgrade', loader: () => import('@/pages/UpgradePage') },
  { name: 'CheckoutSuccessPage', path: '/checkout/success', loader: () => import('@/pages/CheckoutSuccessPage') },
  { name: 'CheckoutCancelPage', path: '/checkout/cancel', loader: () => import('@/pages/CheckoutCancelPage') },
]);
