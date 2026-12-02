import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

import { useGuardedAction } from '@/hooks/useGuardedAction';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useGuardedAction', () => {
  it('drops clicks while the action runs and shows busy', async () => {
    let finish!: () => void;
    const action = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useGuardedAction(action));

    let first!: Promise<void>;
    act(() => {
      first = result.current[0]();
      void result.current[0]();
      void result.current[0]();
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current[1]).toBe(true);

    await act(async () => {
      finish();
      await first;
    });
    expect(result.current[1]).toBe(false);
  });

  it('ignores a repeat within the cooldown, then accepts clicks again', async () => {
    vi.useFakeTimers();
    const action = vi.fn();
    const { result } = renderHook(() => useGuardedAction(action, 400));

    await act(async () => { await result.current[0](); });
    await act(async () => { await result.current[0](); }); // second half of a double click
    expect(action).toHaveBeenCalledTimes(1);

    act(() => { vi.advanceTimersByTime(400); });
    await act(async () => { await result.current[0](); });
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('unlocks after a failing action', async () => {
    vi.useFakeTimers();
    const action = vi.fn().mockRejectedValueOnce(new Error('save failed')).mockResolvedValue(undefined);
    const { result } = renderHook(() => useGuardedAction(action, 400));

    await act(async () => { await result.current[0]().catch(() => {}); });
    expect(result.current[1]).toBe(false);
    act(() => { vi.advanceTimersByTime(400); });
    await act(async () => { await result.current[0](); });
    expect(action).toHaveBeenCalledTimes(2);
  });
});
