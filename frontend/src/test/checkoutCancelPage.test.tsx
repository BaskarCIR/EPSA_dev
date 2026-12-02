import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import CheckoutCancelPage from '@/pages/CheckoutCancelPage';
import { rememberCheckout } from '@/lib/checkoutSession';

const navigateSpy = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const MAP_URL = '/map?projectId=abc123&lat=40.1&lng=-75.2&zoom=14';

function renderPage() {
  return render(
    <MemoryRouter>
      <CheckoutCancelPage />
    </MemoryRouter>
  );
}

async function settled() {
  await waitFor(() => expect(screen.getByText(/Payment Cancelled/i)).toBeInTheDocument());
}

describe('CheckoutCancelPage', () => {
  beforeEach(() => {
    navigateSpy.mockReset();
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ status: 'success' }) }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    cleanup();
  });

  it('sends a plan checkout back to the plans page, as it always did', async () => {
    // No context stored: this is the Pro/Premium flow, which only ever wrote the id.
    localStorage.setItem('pending_checkout_session', 'cs_plan_1');
    renderPage();
    await settled();

    await userEvent.click(screen.getByRole('button', { name: /return to plans/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/upgrade');
  });

  it('sends a pack bought on the map back to the map it left from', async () => {
    rememberCheckout('cs_pack_1', 'layer_pack', MAP_URL);
    renderPage();
    await settled();

    await userEvent.click(screen.getByRole('button', { name: /back to the map/i }));
    // projectId and viewport ride along in the URL, so the view is restored.
    expect(navigateSpy).toHaveBeenCalledWith(MAP_URL);
  });

  it('sends a pack bought on the packs page back there', async () => {
    rememberCheckout('cs_pack_2', 'layer_pack', '/layer-packs');
    renderPage();
    await settled();

    expect(screen.queryByRole('button', { name: /return to plans/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /back to layer packs/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/layer-packs');
  });

  it('cancels the pending pack session and clears what it stored', async () => {
    rememberCheckout('cs_pack_3', 'layer_pack', MAP_URL);
    renderPage();
    await settled();

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('/stripe/cancel-session/cs_pack_3');
    expect(localStorage.getItem('pending_checkout_session')).toBeNull();
    expect(localStorage.getItem('pending_checkout_context')).toBeNull();
  });

  it('ignores a return target pointing off-site', async () => {
    // Straight from localStorage, so it is worth treating as untrusted.
    localStorage.setItem('pending_checkout_session', 'cs_pack_4');
    localStorage.setItem(
      'pending_checkout_context',
      JSON.stringify({ kind: 'layer_pack', returnTo: 'https://evil.example/steal' })
    );
    renderPage();
    await settled();

    await userEvent.click(screen.getByRole('button', { name: /back to layer packs/i }));
    expect(navigateSpy).toHaveBeenCalledWith('/layer-packs');
  });
});
