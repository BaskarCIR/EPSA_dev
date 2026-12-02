import { render, type RenderResult } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import type { ComponentType } from 'react';
import { ThemeProvider } from '@/contexts/theme-context';

export function renderPage(
  Page: ComponentType,
  path: string
): RenderResult {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<Page />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>
  );
}
