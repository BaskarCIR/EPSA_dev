import { describe, expect, it } from 'vitest';

describe('MyOrgPage import smoke', () => {
  it('module resolves without mounting (memory-safe)', async () => {
    const mod = await import('@/pages/MyOrgPage');
    expect(mod.default).toBeTruthy();
  }, 60_000);
});
