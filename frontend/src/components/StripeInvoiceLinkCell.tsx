import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { stripeApi } from '@/lib/stripe';

type Props = {
  stripeInvoiceUrl?: string;
  stripeInvoiceId?: string;
  linkClassName?: string;
  urlLabel?: string;
};

/**
 * Shows a direct invoice link when stored; otherwise loads Stripe hosted URL by invoice id.
 */
export function StripeInvoiceLinkCell({
  stripeInvoiceUrl,
  stripeInvoiceId,
  linkClassName = 'text-primary hover:underline',
  urlLabel = 'View invoice',
}: Props) {
  const [loading, setLoading] = useState(false);

  if (stripeInvoiceUrl) {
    return (
      <a href={stripeInvoiceUrl} target="_blank" rel="noreferrer" className={linkClassName}>
        {urlLabel}
      </a>
    );
  }

  if (!stripeInvoiceId) {
    return <span className="text-muted-foreground">-</span>;
  }

  return (
    <Button
      type="button"
      variant="link"
      className="h-auto p-0 text-xs"
      disabled={loading}
      onClick={() => {
        void (async () => {
          setLoading(true);
          try {
            const res = await stripeApi.getStripeInvoiceHostedUrl(stripeInvoiceId);
            if (res.hosted_invoice_url) {
              window.open(res.hosted_invoice_url, '_blank', 'noopener,noreferrer');
            } else {
              toast.error('Stripe did not return a payment link for this invoice.');
            }
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'Could not load invoice link');
          } finally {
            setLoading(false);
          }
        })();
      }}
    >
      {loading ? 'Loading…' : 'Get payment link'}
    </Button>
  );
}
