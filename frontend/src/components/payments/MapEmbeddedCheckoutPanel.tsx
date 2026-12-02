import React from 'react';
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from '@stripe/react-stripe-js';
import { Loader2 } from 'lucide-react';
import { stripeApi, getStripe, hasStripePublishableKey } from '@/lib/stripe';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';

type EmbeddedPaymentMode = 'report' | 'topup';

type Props = {
  open: boolean;
  mode: EmbeddedPaymentMode;
  organizationId: string;
  reportId?: string;
  projectName?: string;
  creditCount?: number;
  onCancel: () => void;
  onComplete: () => void;
};

function isCheckoutClientSecret(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('cs_') && value.length > 12 && !/\s/.test(value);
}

export function MapEmbeddedCheckoutPanel({
  open,
  mode,
  organizationId,
  reportId,
  projectName,
  creditCount,
  onCancel,
  onComplete,
}: Props) {
  const stripePromise = React.useMemo(() => getStripe(), []);
  const sessionIdRef = React.useRef<string | null>(null);
  const requestIdRef = React.useRef(0);

  const [clientSecret, setClientSecret] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const returnUrl = React.useMemo(() => window.location.href, []);

  const resetSession = React.useCallback(() => {
    requestIdRef.current += 1;
    sessionIdRef.current = null;
    setClientSecret(null);
    setLoading(false);
    setError(null);
  }, []);

  const startCheckoutSession = React.useCallback(async () => {
    const requestId = ++requestIdRef.current;
    sessionIdRef.current = null;
    setClientSecret(null);
    setError(null);
    setLoading(true);

    try {
      // Without a key getStripe() returns null and EmbeddedCheckoutProvider renders
      // nothing at all - no error, no toast, just a blank panel. Fail where it shows.
      if (!hasStripePublishableKey()) {
        throw new Error('No Stripe publishable key in this build; embedded checkout cannot start');
      }

      let res;
      if (mode === 'report') {
        if (!reportId) throw new Error('Missing report');
        res = await stripeApi.createReportPaymentEmbedded(
          organizationId,
          reportId,
          projectName || 'DDR Report',
          returnUrl
        );
      } else {
        const count = typeof creditCount === 'number' ? creditCount : 0;
        if (count <= 0) throw new Error('Missing credit amount');
        res = await stripeApi.createTopUpPaymentEmbedded(organizationId, count, returnUrl);
      }

      if (requestId !== requestIdRef.current) return;

      if (!res.session_id || !isCheckoutClientSecret(res.client_secret)) {
        throw new Error('Checkout session was incomplete. Please try again.');
      }

      sessionIdRef.current = res.session_id;
      setClientSecret(res.client_secret);
    } catch (e) {
      if (requestId !== requestIdRef.current) return;
      // Stripe errors carry request ids and API migration notes - console only.
      console.error('Checkout error:', e);
      // The panel is already headed "Could not start checkout"; this is the hint under it.
      setError('Something went wrong on our side. Please try again.');
      toast.error('Could not start checkout. Please try again.');
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [creditCount, mode, organizationId, projectName, reportId, returnUrl]);

  const startCheckoutSessionRef = React.useRef(startCheckoutSession);
  startCheckoutSessionRef.current = startCheckoutSession;

  React.useEffect(() => {
    if (!open) {
      resetSession();
      return;
    }
    void startCheckoutSessionRef.current();
    return () => {
      requestIdRef.current += 1;
    };
  }, [open, resetSession]);

  const onCompleteRef = React.useRef(onComplete);
  onCompleteRef.current = onComplete;

  const checkoutOptions = React.useMemo(
    () =>
      clientSecret
        ? {
            clientSecret,
            onComplete: async () => {
              const sessionId = sessionIdRef.current;
              if (!sessionId) {
                onCompleteRef.current();
                toast.info('Session expired. Try again.');
                return;
              }
              try {
                const res = await stripeApi.verifySession(sessionId);
                if (res.status === 'success') {
                  onCompleteRef.current();
                  toast.success('Payment successful.');
                  return;
                }
                onCompleteRef.current();
                toast.info('Payment is pending. Try again later.');
              } catch {
                onCompleteRef.current();
                toast.error('Could not confirm payment. Try again later.');
              }
            },
          }
        : null,
    [clientSecret]
  );

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent
        className="
          fixed inset-0
          w-[100vw] h-[100vh]
          !max-w-[100vw] !max-h-[100vh]
          p-2 m-0
          rounded-none
          flex flex-col
          overflow-hidden
          translate-x-0 translate-y-0
          [&>button]:hidden
          bg-white text-black
        "
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <div className="h-8 px-2 flex items-center justify-between shrink-0">
          <DialogTitle className="text-sm font-medium">
            {mode === 'report' ? 'Complete payment for report' : 'Top up credits'}
          </DialogTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              resetSession();
              onCancel();
            }}
          >
            Close
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {loading && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Preparing secure checkout…</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                Initializing payment. This can take a few seconds.
              </p>
            </div>
          )}

          {!loading && error && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
              <p className="text-sm font-medium text-foreground">Could not start checkout</p>
              <p className="max-w-sm text-sm text-muted-foreground">{error}</p>
              <Button type="button" onClick={() => void startCheckoutSession()}>
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && clientSecret && checkoutOptions && (
            <EmbeddedCheckoutProvider stripe={stripePromise} options={checkoutOptions}>
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type { EmbeddedPaymentMode };
