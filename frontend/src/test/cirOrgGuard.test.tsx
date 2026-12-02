import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { toast } from 'sonner';

import { CirOrgGuard } from '@/components/cir-org-guard';
import { useAuth } from '@/contexts/auth-context';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: vi.fn() }));
vi.mock('@/components/loading-screen', () => ({ LoadingScreen: () => <div>Loading…</div> }));

const mockedUseAuth = vi.mocked(useAuth);

function setAuth(state: { loading?: boolean; user?: object | null; organizationId?: string | null }) {
  mockedUseAuth.mockReturnValue({
    loading: false,
    user: { uid: 'u1' },
    organizationId: null,
    ...state,
  } as unknown as ReturnType<typeof useAuth>);
}

function renderAt(path = '/report-builder') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/report-builder"
          element={
            <CirOrgGuard>
              <div>Report Builder content</div>
            </CirOrgGuard>
          }
        />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
        <Route path="/auth/login" element={<div>Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('CirOrgGuard', () => {
  it('shows the page to CIR users', () => {
    setAuth({ organizationId: 'IjodGY4SLGS8oDbRclfR' });
    renderAt();
    expect(screen.getByText('Report Builder content')).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('sends other organizations to the dashboard with a message', () => {
    setAuth({ organizationId: 'another-org' });
    renderAt();
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Report Builder content')).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(
      'This tool is available to Cleantech Industry Resources users only.'
    );
  });

  it('refuses users with no organization', () => {
    setAuth({ organizationId: null });
    renderAt();
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });

  it('waits while auth is loading', () => {
    setAuth({ loading: true, organizationId: null });
    renderAt();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('sends signed-out visitors to login', () => {
    setAuth({ user: null });
    renderAt();
    expect(screen.getByText('Login')).toBeInTheDocument();
  });
});
