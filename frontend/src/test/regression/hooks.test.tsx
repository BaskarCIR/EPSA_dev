import '@testing-library/jest-dom/vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useExecutionProgress } from '@/hooks/useExecutionProgress';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  clearAvailabilityCache,
  useFilterAvailability,
} from '@/hooks/useFilterAvailability';
import { makeAuthenticatedRequest } from '@/lib/api';

describe('useIsMobile', () => {
  it('returns a boolean after mount', async () => {
    const { result } = renderHook(() => useIsMobile());
    await waitFor(() => expect(typeof result.current).toBe('boolean'));
  });
});

describe('useExecutionProgress', () => {
  it('runs step workflow and completes', async () => {
    const onComplete = vi.fn();
    const { result } = renderHook(() =>
      useExecutionProgress({
        steps: [{ id: 'a', label: 'Step A', icon: 'a' }],
        onComplete,
      })
    );

    act(() => result.current.start());
    expect(result.current.isRunning).toBe(true);

    act(() => result.current.completeStep('a', 'done'));
    expect(result.current.steps[0]?.status).toBe('success');
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
  });

  it('records failure on failStep', () => {
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useExecutionProgress({
        steps: [{ id: 'a', label: 'Step A', icon: 'a' }],
        onError,
      })
    );

    act(() => result.current.start());
    act(() => result.current.failStep('a', new Error('boom')));
    expect(result.current.error?.message).toBe('boom');
    expect(onError).toHaveBeenCalled();
  });
});

describe('useFilterAvailability', () => {
  beforeEach(() => {
    clearAvailabilityCache();
    vi.mocked(makeAuthenticatedRequest).mockReset();
  });

  afterEach(() => {
    clearAvailabilityCache();
  });

  it('surfaces error when API fails', async () => {
    vi.mocked(makeAuthenticatedRequest).mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    } as Response);

    const { result } = renderHook(() =>
      useFilterAvailability({ state: 'TX', county: 'Travis', enabled: true })
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.availability).toBeNull();
  });

  it('stores availability on success', async () => {
    vi.mocked(makeAuthenticatedRequest).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ filters: { solar: true } }),
    } as Response);

    const { result } = renderHook(() =>
      useFilterAvailability({ state: 'TX', county: 'Travis', enabled: true })
    );

    await waitFor(() => expect(result.current.availability).toEqual({ filters: { solar: true } }));
    expect(result.current.error).toBeNull();
  });
});

describe('useReportAccess', () => {
  it('exposes canGenerate when stripe check succeeds', async () => {
    const { useReportAccess } = await import('@/hooks/useReportAccess');
    const { result } = renderHook(() => useReportAccess());

    await act(async () => {
      await result.current.checkAccess();
    });

    expect(result.current.canGenerate).toBe(true);
    expect(result.current.error).toBeNull();
  });
});

describe('usePageView', () => {
  it('tracks a page view on mount', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const { analyticsService } = await import('@/services/analytics');
    const usePageView = (await import('@/hooks/usePageView')).default;

    renderHook(() => usePageView(), {
      wrapper: ({ children }) => <MemoryRouter initialEntries={['/dashboard']}>{children}</MemoryRouter>,
    });

    await waitFor(() =>
      expect(analyticsService.trackPageView).toHaveBeenCalledWith('/dashboard')
    );
  });
});

describe('useTokenManager', () => {
  it('returns a token from the mocked Firebase user', async () => {
    const { useTokenManager } = await import('@/hooks/useTokenManager');
    const { result } = renderHook(() => useTokenManager());

    await expect(result.current.getValidToken()).resolves.toBe('test-token');
  });
});

describe('useReportJobStatus', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url.includes('/stream')) {
          return { ok: false, status: 500 } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            status: 'completed',
            completed: 1,
            total: 1,
            message: 'done',
          }),
        } as Response;
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back to polling and reads completed status', async () => {
    const { useReportJobStatus } = await import('@/hooks/useReportJobStatus');
    const { result } = renderHook(() => useReportJobStatus('job-1'));

    await waitFor(() => expect(result.current.status?.status).toBe('completed'), {
      timeout: 15_000,
    });
    expect(result.current.status?.completed).toBe(1);
  });
});
