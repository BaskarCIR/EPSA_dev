import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { renderPage } from '@/test/support/renderPage';

type SmokeEntry = {
  name: string;
  path: string;
  loader: () => Promise<{ default: ComponentType }>;
};

export function runPageSmokeSuite(suiteName: string, entries: SmokeEntry[]) {
  describe(suiteName, () => {
    afterEach(() => {
      cleanup();
      // HomePage assigns a relative href ("/home"). The next test reloads Axios,
      // which reads window.location.href at import time and rejects relative URLs.
      window.location.href = 'http://localhost:3000/';
      vi.resetModules();
    });

    it.each(entries)('$name mounts without throwing', async ({ name, loader, path }) => {
      const { default: Page } = await loader();
      expect(() => renderPage(Page, path)).not.toThrow();

      if (name === 'HomePage') {
        await waitFor(() => expect(window.location.href).toContain('/home'));
        return;
      }

      await waitFor(
        () => expect(document.body.innerHTML.length).toBeGreaterThan(0),
        { timeout: 8000 }
      );
    });
  });
}
