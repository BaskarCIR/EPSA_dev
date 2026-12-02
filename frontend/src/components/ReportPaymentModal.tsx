import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, CreditCard, FileText, AlertCircle } from 'lucide-react';
import { stripeApi } from '@/lib/stripe';
import { toast } from 'sonner';

interface ReportPaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  reportId: string;
  projectName: string;
  onPaymentSuccess?: () => void;
  /**
   * Optional: If provided, the modal will NOT redirect to Stripe Checkout.
   * Instead it will call this callback so the parent can render Embedded Checkout in-page.
   */
  onProceedToEmbeddedCheckout?: () => void;
}

export function ReportPaymentModal({
  open,
  onOpenChange,
  organizationId,
  reportId,
  projectName,
  onProceedToEmbeddedCheckout,
}: ReportPaymentModalProps) {
  const [isLoading, setIsLoading] = useState(false);

  const handlePayment = async () => {
    if (onProceedToEmbeddedCheckout) {
      onProceedToEmbeddedCheckout();
      return;
    }
    setIsLoading(true);
    try {
      const currentUrl = window.location.href;
      const successUrl = `${window.location.origin}/checkout/success?type=report&reportId=${reportId}&redirect=${encodeURIComponent(currentUrl)}`;
      const cancelUrl = currentUrl;

      const result = await stripeApi.createReportPayment(
        organizationId,
        reportId,
        projectName,
        successUrl,
        cancelUrl
      );

      // Redirect to Stripe Checkout
      if (result.checkout_url) {
        window.location.href = result.checkout_url;
      } else {
        throw new Error('No checkout URL returned');
      }
    } catch (error) {
      console.error('Payment error:', error);
      // Stripe errors carry request ids and API migration notes - console only.
      toast.error('Could not start payment. Please try again.');
      setIsLoading(false);
    }
  };

  return (
    <Dialog 
      open={open} 
      onOpenChange={() => {
        // Prevent closing by clicking outside or pressing Escape
        // Modal can only be closed via Cancel button
      }}
    >
      <DialogContent 
        className="sm:max-w-md [&>button]:!hidden"
        onInteractOutside={(e) => {
          // Prevent closing when clicking outside
          e.preventDefault();
        }}
        onEscapeKeyDown={(e) => {
          // Prevent closing with Escape key
          e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            Payment Required
          </DialogTitle>
          <DialogDescription>
            Your Basic plan requires payment for each report generated.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Report Info */}
          <div className="rounded-lg border bg-muted/50 p-4">
            <div className="flex items-start gap-3">
              <FileText className="h-5 w-5 text-muted-foreground mt-0.5" />
              <div className="flex-1">
                <p className="font-medium">{projectName || 'DDR Report'}</p>
                <p className="text-sm text-muted-foreground">
                  Due Diligence Report
                </p>
              </div>
            </div>
          </div>

          {/* Pricing */}
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">Report Generation</p>
                <p className="text-sm text-muted-foreground">One-time payment</p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-bold">$999</p>
                <Badge variant="secondary">Per Report</Badge>
              </div>
            </div>
          </div>

          {/* Info Box */}
          <div className="flex items-start gap-2 rounded-lg bg-blue-500/10 p-3 text-sm">
            <AlertCircle className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
            <p className="text-blue-500">
              <strong>Tip:</strong> Upgrade to Premium plan for $9,999/year and get 360 report credits included.
              That's only ~$28 per report!
            </p>
          </div>
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isLoading}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            onClick={handlePayment}
            disabled={isLoading}
            className="w-full sm:w-auto"
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <CreditCard className="mr-2 h-4 w-4" />
                Pay $999
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

