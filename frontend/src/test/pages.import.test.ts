import { describe, expect, it } from 'vitest';
import { PAGE_ENTRIES } from '@/test/support/pages';

const HEAVY_PAGES = PAGE_ENTRIES.filter((p) => p.tier === 'heavy');

describe('heavy page module imports', () => {
  it.each(HEAVY_PAGES)(
    '$name resolves',
    async ({ loader }) => {
      const mod = await loader();
      expect(mod.default).toBeTruthy();
    },
    120_000
  );
});
