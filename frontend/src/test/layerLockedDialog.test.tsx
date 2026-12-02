import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';

import { LayerLockedDialog } from '@/components/map/LayerLockedDialog';
import { createLayerPackCheckout } from '@/lib/layerPacks';
import type { LayerPackCatalogEntry } from '@/lib/layerPacks';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const navigateSpy = vi.fn();
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

vi.mock('@/lib/layerPacks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/layerPacks')>();
  return { ...actual, createLayerPackCheckout: vi.fn() };
});

// Explorer, exactly as the A3 Plan Matrix prices it.
const EXPLORER: LayerPackCatalogEntry = {
  packId: 'explorer',
  groupId: 'G1',
  name: 'Explorer',
  layerCount: 20,
  layerKeys: ['wetland', 'flood'],
  owned: false,
  prices: [
    {
      billingOption: 'monthly_commitment',
      label: 'Monthly, 12-month commitment',
      amountCents: 900,
      interval: 'month',
      commitmentMonths: 12,
    },
    {
      billingOption: 'annual_upfront',
      label: 'Annual, paid upfront',
      amountCents: 10800,
      interval: 'year',
    },
    {
      billingOption: 'monthly_flexible',
      label: 'One month only, no commitment',
      amountCents: 1200,
      interval: 'month',
    },
  ],
};

function renderDialog(pack: LayerPackCatalogEntry | null = EXPLORER) {
  return render(
    <MemoryRouter>
      <LayerLockedDialog
        open
        onOpenChange={() => {}}
        pack={pack}
        layerLabel="Federal Wetland"
      />
    </MemoryRouter>
  );
}

describe('LayerLockedDialog', () => {
  beforeEach(() => {
    navigateSpy.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(window.location.assign).mockReset();
    vi.mocked(createLayerPackCheckout).mockReset();
    vi.mocked(createLayerPackCheckout).mockResolvedValue({
      checkout_url: 'https://checkout.stripe.test/session',
      session_id: 'cs_1',
      transaction_id: 'txn_1',
    });
  });

  afterEach(() => cleanup());

  it('names the blocked layer and the pack it belongs to', () => {
    renderDialog();

    expect(screen.getByText(/Unlock Federal Wetland with Explorer/i)).toBeInTheDocument();
    // The pack and its size are called out in bold inside the description.
    expect(screen.getByText(/all 20 Explorer/i, { selector: 'strong' })).toBeInTheDocument();
  });

  it('offers only the two options a customer is actually charged for', () => {
    // The 12-month commitment rate is the annual deal per month, not a third
    // thing to buy. Shown as its own row, people read $9 as the amount charged.
    renderDialog();

    expect(screen.queryByText(/12-month commitment/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByText(/Pay for the year/i)).toBeInTheDocument();
    expect(screen.getByText(/Pay month to month/i)).toBeInTheDocument();
  });

  it('leads on the monthly rate but names the amount charged', () => {
    renderDialog();

    // $108/yr works out at $9/mo, and $108 is what leaves the bank.
    expect(screen.getByText('$9')).toBeInTheDocument();
    expect(screen.getByText(/One payment of \$108/i)).toBeInTheDocument();
    expect(screen.getByText('$12')).toBeInTheDocument();
    expect(screen.getByText(/cancel any time/i)).toBeInTheDocument();
  });

  it('quotes the annual saving against the no-commitment monthly rate', () => {
    // 12 x $12 = $144 against $108 upfront.
    renderDialog();

    expect(screen.getByText(/Save \$36/i)).toBeInTheDocument();
  });

  it('defaults to the annual option', () => {
    renderDialog();

    const [annual, monthly] = screen.getAllByRole('radio');
    expect(annual).toBeChecked();
    expect(monthly).not.toBeChecked();
  });

  it('starts checkout for the option the user picked', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByText(/Pay month to month/i));
    await user.click(screen.getByRole('button', { name: /get explorer/i }));

    await waitFor(() => expect(createLayerPackCheckout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createLayerPackCheckout).mock.calls[0][0]).toMatchObject({
      packId: 'explorer',
      billingOption: 'monthly_flexible',
    });
    expect(window.location.assign).toHaveBeenCalledWith('https://checkout.stripe.test/session');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('keeps the raw Stripe message out of the toast when checkout fails', async () => {
    const user = userEvent.setup();
    vi.mocked(createLayerPackCheckout).mockRejectedValueOnce(
      new Error('Request req_1: No such coupon')
    );
    renderDialog();

    await user.click(screen.getByRole('button', { name: /get explorer/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(vi.mocked(toast.error).mock.calls[0][0]).not.toMatch(/req_1|coupon/i);
  });

  it('renders nothing when the pack is unknown', () => {
    const { container } = renderDialog(null);
    expect(container).toBeEmptyDOMElement();
  });
});
