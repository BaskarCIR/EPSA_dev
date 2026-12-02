import '@testing-library/jest-dom/vitest';
import { runPageSmokeSuite } from '@/test/smoke/runPageSmokeSuite';

runPageSmokeSuite('AccountPage', [
  { name: 'AccountPage', path: '/account', loader: () => import('@/pages/AccountPage') },
]);
