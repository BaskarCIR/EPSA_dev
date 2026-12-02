import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Component, Suspense, type ReactNode } from 'react';

import { lazyRoute } from '@/lib/lazyRoute';

const Page = () => <div>page loaded</div>;

class CatchBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <div>route failed</div> : this.props.children;
  }
}

function renderLazy(factory: () => Promise<{ default: typeof Page }>) {
  const LazyPage = lazyRoute(factory);
  return render(
    <CatchBoundary>
      <Suspense fallback={<div>loading</div>}>
        <LazyPage />
      </Suspense>
    </CatchBoundary>
  );
}

describe('lazyRoute', () => {
  let reload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    sessionStorage.clear();
    reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('retries once and renders when the first chunk request fails', async () => {
    const factory = vi
      .fn()
      .mockRejectedValueOnce(new Error('chunk 404'))
      .mockResolvedValueOnce({ default: Page });

    renderLazy(factory);

    expect(await screen.findByText('page loaded')).toBeInTheDocument();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads once when the chunk is still missing after the retry', async () => {
    const factory = vi.fn().mockRejectedValue(new Error('chunk 404'));

    renderLazy(factory);

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(factory).toHaveBeenCalledTimes(2);
    // Stays pending rather than flashing the error screen while the reload lands.
    expect(screen.getByText('loading')).toBeInTheDocument();
  });

  it('surfaces the error instead of reloading again when a reload already happened', async () => {
    sessionStorage.setItem('epsa:chunk-reload', '1');
    const factory = vi.fn().mockRejectedValue(new Error('chunk 404'));

    renderLazy(factory);

    expect(await screen.findByText('route failed')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('clears the reload flag once a chunk loads again', async () => {
    sessionStorage.setItem('epsa:chunk-reload', '1');

    renderLazy(vi.fn().mockResolvedValue({ default: Page }));

    expect(await screen.findByText('page loaded')).toBeInTheDocument();
    expect(sessionStorage.getItem('epsa:chunk-reload')).toBeNull();
  });
});
