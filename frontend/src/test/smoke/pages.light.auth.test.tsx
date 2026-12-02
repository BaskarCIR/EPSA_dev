import '@testing-library/jest-dom/vitest';
import { runPageSmokeSuite } from '@/test/smoke/runPageSmokeSuite';

runPageSmokeSuite('light auth pages', [
  { name: 'LoginPage', path: '/auth/login', loader: () => import('@/pages/LoginPage') },
  { name: 'RegisterPage', path: '/auth/register', loader: () => import('@/pages/RegisterPage') },
  { name: 'UserDetailsPage', path: '/auth/login/form', loader: () => import('@/pages/UserDetailsPage') },
  { name: 'PasswordResetPage', path: '/auth/reset-password', loader: () => import('@/pages/PasswordResetPage') },
]);
