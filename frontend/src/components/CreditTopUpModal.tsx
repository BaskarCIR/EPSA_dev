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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Loader2, CreditCard, Coins, Plus, Minus } from 'lucide-react';
import { stripeApi } from '@/lib/stripe';
import { toast } from 'sonner';

interface CreditTopUpModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  currentCredits: number;
  onTopUpSuccess?: () => void;
  /**
   * Optional: If provided, the modal will NOT redirect to Stripe Checkout.
   * Instead it will call this callback with the chosen creditCount so the parent can render Embedded Checkout in-page.
   */
  onProceedToEmbeddedCheckout?: (creditCount: number) => void;
}

export function CreditTopUpModal({
  open,
  onOpenChange,
  organizationId,
  currentCredits,
  onProceedToEmbeddedCheckout,
}: CreditTopUpModalProps) {
  const [creditCount, setCreditCount] = useState(10);
  const [isLoading, setIsLoading] = useState(false);

  const PRICE_PER_CREDIT = 25;
  const MIN_CREDITS = 1;
  const MAX_CREDITS = 100;

  const totalAmount = creditCount * PRICE_PER_CREDIT;

  const handlePayment = async () => {
    if (creditCount < MIN_CREDITS) {
      toast.error(`Minimum ${MIN_CREDITS} credit required`);
      return;
    }

    if (onProceedToEmbeddedCheckout) {
      onProceedToEmbeddedCheckout(creditCount);
      return;
    }

    setIsLoading(true);
    try {
      const currentUrl = window.location.href;
      const successUrl = `${window.location.origin}/checkout/success?type=topup&credits=${creditCount}`;
      const cancelUrl = currentUrl;

      const result = await stripeApi.createTopUpPayment(
        organizationId,
        creditCount,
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
      console.error('Top-up error:', error);
      // Stripe errors carry request ids and API migration notes - console only.
      toast.error('Could not start payment. Please try again.');
      setIsLoading(false);
    }
  };

  const adjustCredits = (delta: number) => {
    const newValue = Math.max(MIN_CREDITS, Math.min(MAX_CREDITS, creditCount + delta));
    setCreditCount(newValue);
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
            <Coins className="h-5 w-5 text-primary" />
            Top Up Credits
          </DialogTitle>
          <DialogDescription>
            Purchase additional report credits for your organization.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Current Balance */}
          <div className="rounded-lg border bg-muted/50 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Current Balance</span>
              <Badge variant="outline" className="text-lg font-bold">
                {currentCredits} credits
              </Badge>
            </div>
          </div>

          {/* Credit Selection */}
          <div className="space-y-4">
            <Label>Select Credits to Purchase</Label>
            
            {/* Quick Select Buttons */}
            <div className="flex gap-2">
              {[5, 10, 25, 50].map((amount) => (
                <Button
                  key={amount}
                  variant={creditCount === amount ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setCreditCount(amount)}
                  className="flex-1"
                >
                  {amount}
                </Button>
              ))}
            </div>

            {/* Slider */}
            <Slider
              value={[creditCount]}
              onValueChange={(value) => setCreditCount(value[0])}
              min={MIN_CREDITS}
              max={MAX_CREDITS}
              step={1}
              className="py-4"
            />

            {/* Manual Input */}
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon"
                onClick={() => adjustCredits(-1)}
                disabled={creditCount <= MIN_CREDITS}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Input
                type="number"
                value={creditCount}
                onChange={(e) => {
                  const value = parseInt(e.target.value) || MIN_CREDITS;
                  setCreditCount(Math.max(MIN_CREDITS, Math.min(MAX_CREDITS, value)));
                }}
                className="text-center"
                min={MIN_CREDITS}
                max={MAX_CREDITS}
              />
              <Button
                variant="outline"
                size="icon"
                onClick={() => adjustCredits(1)}
                disabled={creditCount >= MAX_CREDITS}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Pricing Summary */}
          <div className="rounded-lg border p-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Price per credit</span>
              <span>${PRICE_PER_CREDIT}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Credits</span>
              <span>× {creditCount}</span>
            </div>
            <div className="border-t pt-2 flex items-center justify-between">
              <span className="font-medium">Total</span>
              <span className="text-2xl font-bold">${totalAmount.toLocaleString()}</span>
            </div>
          </div>

          {/* New Balance Preview */}
          <div className="flex items-center justify-between text-sm bg-green-500/10 rounded-lg p-3">
            <span className="text-green-600">New balance after purchase</span>
            <Badge variant="outline" className="bg-green-500/20 text-green-600 border-green-500/30">
              {currentCredits + creditCount} credits
            </Badge>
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
            disabled={isLoading || creditCount < MIN_CREDITS}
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
                Pay ${totalAmount.toLocaleString()}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

