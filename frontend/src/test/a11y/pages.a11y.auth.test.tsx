import '@testing-library/jest-dom/vitest';
import { PAGE_ENTRIES } from '@/test/support/pages';
import { runPageA11ySuite } from '@/test/a11y/runPageA11ySuite';

const PAGES = PAGE_ENTRIES.filter((p) =>
  ['LoginPage', 'RegisterPage', 'PasswordResetPage', 'UserDetailsPage'].includes(p.name)
);

runPageA11ySuite('auth page accessibility', PAGES);
