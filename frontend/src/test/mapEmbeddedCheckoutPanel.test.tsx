import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MapEmbeddedCheckoutPanel } from '@/components/payments/MapEmbeddedCheckoutPanel';
import { stripeApi, hasStripePublishableKey } from '@/lib/stripe';

vi.mock('@stripe/react-stripe-js', () => ({
  EmbeddedCheckoutProvider: ({
    children,
    options,
  }: {
    children: React.ReactNode;
    options?: { clientSecret?: string; fetchClientSecret?: unknown };
  }) => (
    <div
      data-testid="embedded-provider"
      data-has-secret={options?.clientSecret ? 'yes' : 'no'}
      data-uses-fetch={options?.fetchClientSecret ? 'yes' : 'no'}
    >
      {children}
    </div>
  ),
  EmbeddedCheckout: () => <div data-testid="embedded-checkout">Stripe form</div>,
}));

describe('MapEmbeddedCheckoutPanel', () => {
  beforeEach(() => {
    vi.mocked(stripeApi.createReportPaymentEmbedded).mockReset();
    vi.mocked(stripeApi.createTopUpPaymentEmbedded).mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('waits for the session before mounting Stripe checkout', async () => {
    let release!: (value: {
      client_secret: string;
      session_id: string;
      transaction_id: string;
    }) => void;
    vi.mocked(stripeApi.createReportPaymentEmbedded).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      })
    );

    render(
      <MapEmbeddedCheckoutPanel
        open
        mode="report"
        organizationId="org-1"
        reportId="report-1"
        projectName="Site A"
        onCancel={() => {}}
        onComplete={() => {}}
      />
    );

    expect(await screen.findByText(/Preparing secure checkout/i)).toBeInTheDocument();
    expect(screen.queryByTestId('embedded-checkout')).not.toBeInTheDocument();

    release({
      client_secret: 'cs_test_abcdefghijklmnopqrstuvwxyz',
      session_id: 'cs_test_session_1',
      transaction_id: 'txn_1',
    });

    expect(await screen.findByTestId('embedded-checkout')).toBeInTheDocument();
    expect(screen.queryByText(/Preparing secure checkout/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('embedded-provider')).toHaveAttribute('data-uses-fetch', 'no');
    expect(screen.getByTestId('embedded-provider')).toHaveAttribute('data-has-secret', 'yes');
  });

  it('does not mount Stripe when the session secret is invalid', async () => {
    vi.mocked(stripeApi.createReportPaymentEmbedded).mockResolvedValue({
      client_secret: 'not-a-secret',
      session_id: 'cs_test_session_1',
      transaction_id: 'txn_1',
    });

    render(
      <MapEmbeddedCheckoutPanel
        open
        mode="report"
        organizationId="org-1"
        reportId="report-1"
        onCancel={() => {}}
        onComplete={() => {}}
      />
    );

    expect(await screen.findByText(/Could not start checkout/i)).toBeInTheDocument();
    expect(screen.queryByTestId('embedded-checkout')).not.toBeInTheDocument();
  });

  it('says so when the build carries no Stripe publishable key', async () => {
    // Production shipped without one: getStripe() returned null, the provider
    // rendered nothing and the panel sat blank with no error and no toast.
    vi.mocked(hasStripePublishableKey).mockReturnValueOnce(false);

    render(
      <MapEmbeddedCheckoutPanel
        open
        mode="report"
        organizationId="org-1"
        reportId="report-1"
        onCancel={() => {}}
        onComplete={() => {}}
      />
    );

    expect(await screen.findByText(/Could not start checkout/i)).toBeInTheDocument();
    expect(screen.queryByTestId('embedded-checkout')).not.toBeInTheDocument();
    // It never even asks the backend for a session it could not mount.
    expect(stripeApi.createReportPaymentEmbedded).not.toHaveBeenCalled();
  });

  it('retries session create from the error state', async () => {
    vi.mocked(stripeApi.createReportPaymentEmbedded)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({
        client_secret: 'cs_test_abcdefghijklmnopqrstuvwxyz',
        session_id: 'cs_test_session_2',
        transaction_id: 'txn_2',
      });

    render(
      <MapEmbeddedCheckoutPanel
        open
        mode="report"
        organizationId="org-1"
        reportId="report-1"
        onCancel={() => {}}
        onComplete={() => {}}
      />
    );

    expect(await screen.findByText(/Could not start checkout/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByTestId('embedded-checkout')).toBeInTheDocument();
  });
});
