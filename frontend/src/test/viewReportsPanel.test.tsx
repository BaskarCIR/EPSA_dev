import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import ViewReportsPanel from '@/components/map/ViewReportsPanel';

const apiGet = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => apiGet(...args),
  },
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn() },
}));

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  motion: {
    div: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
  },
}));

describe('ViewReportsPanel', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows error UI with retry when fetch fails, not empty copy', async () => {
    apiGet.mockRejectedValueOnce(new Error('network'));

    render(
      <ViewReportsPanel projectId="proj-1" projectName="Test Project" open onClose={() => {}} />
    );

    await waitFor(() => {
      expect(screen.getByText('Could not load reports for this project.')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText('No reports yet.')).not.toBeInTheDocument();
  });

  it('shows empty copy only when API returns an empty list', async () => {
    apiGet.mockResolvedValue({ data: [] });

    render(
      <ViewReportsPanel projectId="proj-1" projectName="Test Project" open onClose={() => {}} />
    );

    await waitFor(() => {
      expect(screen.getByText('No reports yet.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Could not load reports for this project.')).not.toBeInTheDocument();
  });
});
