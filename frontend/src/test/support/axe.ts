import type { Result } from 'axe-core';
import { expect } from 'vitest';
import { axe as runAxe } from 'vitest-axe';

type AxeOptions = NonNullable<Parameters<typeof runAxe>[1]>;

/** Fail only on critical/serious violations (pragmatic for complex map/report UIs). */
export async function expectNoSeriousViolations(
  container: HTMLElement,
  options?: AxeOptions
) {
  const results = await runAxe(container, options);
  const serious = results.violations.filter((v: Result) =>
    ['critical', 'serious'].includes(v.impact ?? '')
  );
  expect(serious).toEqual([]);
}
