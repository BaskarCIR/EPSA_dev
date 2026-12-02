import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { RENDER_BUDGET_MS } from '@/test/support/pages';
import { renderPage } from '@/test/support/renderPage';

const RENDER_PERF_PAGES = [
  { name: 'DashboardPage', path: '/dashboard', loader: () => import('@/pages/DashboardPage') },
  { name: 'ReportsListPage', path: '/reports', loader: () => import('@/pages/ReportsListPage') },
] as const;

describe('critical page render performance', () => {
  afterEach(() => cleanup());

  it.each(RENDER_PERF_PAGES)('$name renders within heavy budget', async ({ loader, path }) => {
    const budget = RENDER_BUDGET_MS.heavy;
    const { default: Page } = await loader();
    const start = performance.now();
    renderPage(Page, path);
    await waitFor(
      () => expect(document.body.innerHTML.length).toBeGreaterThan(0),
      { timeout: budget }
    );
    expect(performance.now() - start).toBeLessThan(budget);
  }, 60000);
});
