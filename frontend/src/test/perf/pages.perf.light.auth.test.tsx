import { describe, expect, it } from 'vitest';
import { PAGE_ENTRIES, RENDER_BUDGET_MS } from '@/test/support/pages';

const PAGES = PAGE_ENTRIES.filter((p) =>
  ['LoginPage', 'RegisterPage', 'UserDetailsPage', 'PasswordResetPage'].includes(p.name)
);

describe('light auth page import performance', () => {
  it.each(PAGES)('$name module loads within light budget', async ({ loader }) => {
    const budget = RENDER_BUDGET_MS.light;
    const start = performance.now();
    const mod = await loader();
    expect(mod.default).toBeTruthy();
    expect(performance.now() - start).toBeLessThan(budget);
  }, 60_000);
});
