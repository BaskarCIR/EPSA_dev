import { describe, expect, it } from 'vitest';

type ImportEntry = {
  name: string;
  loader: () => Promise<{ default: unknown }>;
};

export function runPageImportSmoke(suiteName: string, entries: ImportEntry[]) {
  describe(suiteName, () => {
    it.each(entries)('$name module resolves', async ({ loader }) => {
      const mod = await loader();
      expect(mod.default).toBeTruthy();
    }, 60_000);
  });
}
