import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { XCircle, Loader2, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { clearCheckout, readCheckout, type CheckoutContext } from '@/lib/checkoutSession';

export default function CheckoutCancelPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [, setCancelled] = useState(false);
  // Read once, before the cleanup clears it, so the buttons know what was bought.
  const [context] = useState<CheckoutContext>(() => readCheckout());

  useEffect(() => {
    const cancelPayment = async () => {
      const sessionId = context.sessionId;
      
      if (sessionId) {
        try {
          // Call cancel endpoint
          const response = await fetch(
            `${import.meta.env.VITE_API_BASE_URL}/stripe/cancel-session/${sessionId}`,
            {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
              },
            }
          );

          if (response.ok) {
            const data = await response.json();
            if (data.status === 'success') {
              setCancelled(true);
              toast.success('Payment cancelled successfully');
            }
          }
        } catch (error) {
          console.error('Error cancelling payment:', error);
          // Still show cancelled message even if API call fails
          setCancelled(true);
        } finally {
          clearCheckout();
          setLoading(false);
        }
      } else {
        // No session_id found, just show cancelled message
        clearCheckout();
        setCancelled(true);
        setLoading(false);
      }
    };

    cancelPayment();
  }, [context.sessionId]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center gap-4 py-8">
              <Loader2 className="h-12 w-12 animate-spin text-primary" />
              <p className="text-lg font-medium">Processing cancellation...</p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isPack = context.kind === 'layer_pack';
  // A pack bought from the map returns to the map, which carries its own project
  // and viewport in the URL; bought from the packs page it returns there.
  const primary = isPack
    ? { to: context.returnTo ?? '/layer-packs', label: context.returnTo?.startsWith('/map') ? 'Back to the map' : 'Back to layer packs' }
    : { to: '/upgrade', label: 'Return to Plans' };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="rounded-full bg-yellow-500/10 p-4">
              <XCircle className="h-12 w-12 text-yellow-500" />
            </div>
          </div>
          <CardTitle className="text-2xl">Payment Cancelled</CardTitle>
          <CardDescription className="text-base">
            Your payment was cancelled. No charges were made.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground text-center">
            {isPack
              ? 'Your layers are where you left them. Pick up the pack whenever you are ready.'
              : "You can return to the upgrade page to try again when you're ready."}
          </p>
          
          <div className="flex flex-col gap-2">
            <Button onClick={() => navigate(primary.to)} className="w-full">
              <ArrowLeft className="mr-2 h-4 w-4" />
              {primary.label}
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate(isPack ? '/layer-packs' : '/dashboard')}
              className="w-full"
            >
              {isPack ? 'See the packs' : 'Go to Dashboard'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

