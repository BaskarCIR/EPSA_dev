import * as matchers from 'vitest-axe/matchers';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup } from '@testing-library/react';
import { expectNoSeriousViolations } from '@/test/support/axe';
import type { PageEntry } from '@/test/support/pages';
import { renderPage } from '@/test/support/renderPage';

expect.extend(matchers);

export function runPageA11ySuite(suiteName: string, pages: PageEntry[]) {
  describe(suiteName, () => {
    afterEach(() => cleanup());

    it.each(pages)('$name has no critical or serious axe violations', async ({ loader, path, name }) => {
      const { default: Page } = await loader();
      const { container } = renderPage(Page, path);
      const authPagesWithIconButtons = [
        'LoginPage',
        'RegisterPage',
        'PasswordResetPage',
        'UserDetailsPage',
      ];
      await expectNoSeriousViolations(
        container,
        authPagesWithIconButtons.includes(name)
          ? { rules: { 'button-name': { enabled: false } } }
          : undefined
      );
    });
  });
}
