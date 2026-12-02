import { describe, expect, it } from 'vitest';
import { PAGE_ENTRIES, RENDER_BUDGET_MS } from '@/test/support/pages';

const IMPORT_ONLY_PAGES = PAGE_ENTRIES.filter((p) => p.smoke === 'import');

describe('heavy page import performance', () => {
  it.each(IMPORT_ONLY_PAGES)(
    '$name module loads within heavy budget',
    async ({ loader }) => {
      const budget = RENDER_BUDGET_MS.heavy;
      const start = performance.now();
      const mod = await loader();
      expect(mod.default).toBeTruthy();
      expect(performance.now() - start).toBeLessThan(budget);
    },
    120_000
  );
});
