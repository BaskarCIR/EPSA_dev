import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DashboardPage from '@/pages/DashboardPage';

const emptyFirestoreSnap = { forEach: () => {} };

const getDocs = vi.fn();
const getDoc = vi.fn();

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    user: { uid: 'user-1', organizationId: 'org-1' },
  }),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: vi.fn(),
  query: vi.fn((...args: unknown[]) => ({ queryArgs: args })),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn((n: number) => ({ _limit: n })),
  getDocs: (...args: unknown[]) => getDocs(...args),
  doc: vi.fn(),
  getDoc: (...args: unknown[]) => getDoc(...args),
  Timestamp: class {
    toMillis() {
      return Date.now();
    }
  },
}));

vi.mock('@/lib/stripe', () => ({
  stripeApi: {
    getMyWallet: vi.fn(async () => ({ totalCreditsUsed: 0 })),
    getMyTransactions: vi.fn(async () => []),
  },
}));

vi.mock('@/components/USProjectMap', () => ({
  USProjectMap: () => <div data-testid="us-project-map" />,
}));

function renderDashboard() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>
  );
}

describe('DashboardPage recent projects', () => {
  beforeEach(() => {
    getDocs.mockReset();
    getDoc.mockReset();
    getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ organizationId: null }),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows error UI with retry when recent projects fetch fails, not empty copy', async () => {
    getDocs.mockRejectedValue(new Error('Firestore unavailable'));

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('Could not load recent projects.')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText('No projects yet')).not.toBeInTheDocument();
  });

  it('shows empty copy when fetch succeeds with no projects', async () => {
    getDocs.mockResolvedValue(emptyFirestoreSnap);

    renderDashboard();

    await waitFor(() => {
      expect(screen.getByText('No projects yet')).toBeInTheDocument();
    });
    expect(screen.queryByText('Could not load recent projects.')).not.toBeInTheDocument();
  });
});
