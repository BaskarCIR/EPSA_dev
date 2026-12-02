import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import { renderPage } from '@/test/support/renderPage';

const CRITICAL_HEAVY = [
  { name: 'DashboardPage', path: '/dashboard', loader: () => import('@/pages/DashboardPage') },
  { name: 'ReportsListPage', path: '/reports', loader: () => import('@/pages/ReportsListPage') },
] as const;

describe('critical heavy page render smoke', () => {
  afterEach(() => {
    cleanup();
    window.location.href = 'http://localhost:3000/';
    vi.resetModules();
  });

  it.each(CRITICAL_HEAVY)('$name mounts without throwing', async ({ loader, path }) => {
    const { default: Page } = await loader();
    expect(() => renderPage(Page, path)).not.toThrow();
    await waitFor(
      () => expect(document.body.innerHTML.length).toBeGreaterThan(0),
      { timeout: 12000 }
    );
  });
});
