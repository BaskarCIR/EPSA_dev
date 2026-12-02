import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';

const requestMock = vi.fn();

vi.mock('@/lib/firebase', () => ({
  auth: {
    currentUser: {
      getIdToken: vi.fn(async () => 'test-token'),
    },
  },
}));

vi.mock('axios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('axios')>();
  const instance = Object.assign(
    (...args: unknown[]) => requestMock(...args),
    {
      interceptors: {
        request: { use: vi.fn() },
        response: { use: vi.fn() },
      },
    }
  );
  return {
    default: {
      ...actual.default,
      create: vi.fn(() => instance),
      isAxiosError: actual.default.isAxiosError,
      isCancel: actual.default.isCancel,
    },
    isAxiosError: actual.isAxiosError,
    isCancel: actual.isCancel,
  };
});

describe('makeAuthenticatedRequest abort forwarding', () => {
  beforeEach(() => {
    requestMock.mockReset();
  });

  it('forwards AbortSignal to axios', async () => {
    requestMock.mockResolvedValueOnce({
      data: { ok: true },
      status: 200,
      statusText: 'OK',
      headers: {},
    });

    const { makeAuthenticatedRequest } = await import('@/lib/api');
    const controller = new AbortController();

    await makeAuthenticatedRequest('/test', { signal: controller.signal });

    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({ signal: controller.signal })
    );
  });

  it('rethrows canceled requests instead of returning an error response', async () => {
    const canceled = new axios.CanceledError('canceled');
    requestMock.mockRejectedValueOnce(canceled);

    const { makeAuthenticatedRequest, isAbortOrCancelError } = await import('@/lib/api');
    const controller = new AbortController();

    await expect(
      makeAuthenticatedRequest('/test', { signal: controller.signal })
    ).rejects.toSatisfy((err: unknown) => isAbortOrCancelError(err));
  });
});

describe('isAbortOrCancelError', () => {
  it('detects DOMException AbortError', async () => {
    const { isAbortOrCancelError } = await import('@/lib/api');
    expect(isAbortOrCancelError(new DOMException('aborted', 'AbortError'))).toBe(true);
  });
});
