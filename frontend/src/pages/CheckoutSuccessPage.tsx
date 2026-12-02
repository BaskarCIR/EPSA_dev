import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Loader2, ArrowRight, FileText, Coins, Crown, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { stripeApi } from '@/lib/stripe';
import { useUser } from '@/contexts/UserContext';
import { safeReturnTo } from '@/lib/checkoutSession';

export default function CheckoutSuccessPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { reloadUser } = useUser();
  const [isLoading, setIsLoading] = useState(true);
  const [verifying, setVerifying] = useState(true);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [reloadingUser, setReloadingUser] = useState(false);

  const type = searchParams.get('type');
  const reportId = searchParams.get('reportId');
  const credits = searchParams.get('credits');
  const rawSessionId = searchParams.get('session_id');
  const hasPlaceholderSessionId =
    !!rawSessionId &&
    (rawSessionId.includes('CHECKOUT_SESSION_ID') ||
      rawSessionId.includes('{') ||
      rawSessionId.includes('}'));
  const sessionId = hasPlaceholderSessionId ? null : rawSessionId;
  const isNewUser = searchParams.get('new_user') === 'true';
  // Same-origin paths only: a `javascript:` or off-site value would run script or phish.
  const redirect = safeReturnTo(searchParams.get('redirect'));

  useEffect(() => {
    // Verify the session with backend
    const verifySession = async () => {
      if (!sessionId) {
        setVerifying(false);
        setIsLoading(false);
        return;
      }

      try {
        const data = await stripeApi.verifySession(sessionId);
        
        if (data.status === 'success') {
          toast.success('Payment verified and processed!');
          
          // Reload user context to get updated role and subscription
          setReloadingUser(true);
          try {
            // Reload user data
            await reloadUser();
            // Wait a bit longer for context to fully update
            await new Promise(resolve => setTimeout(resolve, 1500));
            
            // Redirect based on payment type
            if (redirect) {
              window.location.href = redirect;
            } else if (type === 'report' && reportId) {
              // For report payments, redirect back to the report page
              window.location.href = `/report/${reportId}`;
            } else {
              // For other payments, go to dashboard
              window.location.href = '/dashboard';
            }
          } catch (error) {
            console.error('Error reloading user:', error);
            // Still redirect even if reload fails - backend has updated the data
            setTimeout(() => {
              if (redirect) {
                window.location.href = redirect;
              } else if (type === 'report' && reportId) {
                window.location.href = `/report/${reportId}`;
              } else {
                window.location.href = '/dashboard';
              }
            }, 2000);
          }
        } else if (data.status === 'pending') {
          setVerificationError('Payment is still processing. Please wait a moment and refresh.');
        } else {
          setVerificationError(data.message || 'Payment verification failed');
        }
      } catch (error) {
        console.error('Verification error:', error);
        setVerificationError('Could not verify payment. Please contact support if payment was completed.');
      } finally {
        setVerifying(false);
        setIsLoading(false);
      }
    };

    verifySession();
  }, [sessionId, isNewUser]);

  useEffect(() => {
    if (isLoading || verifying || reloadingUser) return;
    // For report payments, continue redirect even if session verification fails
    // (webhook may have already marked payment complete).
    if (verificationError && type !== 'report') return;
    if (type !== 'report') return;

    const timeoutId = setTimeout(() => {
      if (redirect) {
        window.location.href = redirect;
        return;
      }
      if (reportId) {
        window.location.href = `/report/${reportId}`;
      }
    }, 800);

    return () => clearTimeout(timeoutId);
  }, [isLoading, verifying, reloadingUser, verificationError, type, redirect, reportId]);

  const getSuccessContent = () => {
    switch (type) {
      case 'report':
        return {
          icon: <FileText className="h-12 w-12 text-green-500" />,
          title: 'Payment Successful!',
          description: 'Your report is now being generated.',
          badge: '$999 Report Purchase',
          action: {
            label: 'View Report',
            onClick: () => {
              if (redirect) {
                window.location.href = redirect;
                return;
              }
              navigate(`/report/${reportId}`);
            },
          },
          secondaryAction: {
            label: 'Go to Dashboard',
            onClick: () => navigate('/dashboard'),
          },
        };
      case 'topup':
        return {
          icon: <Coins className="h-12 w-12 text-green-500" />,
          title: 'Credits Added!',
          description: `${credits} credits have been added to your account.`,
          badge: `+${credits} Credits`,
          action: {
            label: 'View My Organization',
            onClick: () => navigate('/myorg'),
          },
          secondaryAction: {
            label: 'Go to Dashboard',
            onClick: () => navigate('/dashboard'),
          },
        };
      case 'premium':
        return {
          icon: <Crown className="h-12 w-12 text-green-500" />,
          title: 'Welcome to Premium!',
          description: 'Your Premium subscription is now active with 360 report credits.',
          badge: 'Premium Plan Active',
          action: {
            label: 'Go to Dashboard',
            onClick: () => navigate('/dashboard'),
          },
          secondaryAction: null,
        };
      default:
        return {
          icon: <CheckCircle2 className="h-12 w-12 text-green-500" />,
          title: 'Payment Successful!',
          description: 'Your transaction has been completed.',
          badge: 'Success',
          action: {
            label: 'Go to Dashboard',
            onClick: () => navigate('/dashboard'),
          },
          secondaryAction: null,
        };
    }
  };

  const content = getSuccessContent();

  if (isLoading || verifying || reloadingUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center gap-4 py-8">
              <Loader2 className="h-12 w-12 animate-spin text-primary" />
              <p className="text-lg font-medium">
                {reloadingUser 
                  ? 'Updating your account...' 
                  : verifying 
                    ? 'Verifying payment...' 
                    : 'Confirming payment...'
                }
              </p>
              <p className="text-sm text-muted-foreground">
                {reloadingUser
                  ? 'Please wait while we refresh your account information'
                  : verifying 
                    ? 'Please wait while we verify your transaction'
                    : 'Please wait while we process your transaction'
                }
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="flex justify-center mb-4">
            <div className="rounded-full bg-green-500/10 p-4">
              {content.icon}
            </div>
          </div>
          <CardTitle className="text-2xl">{content.title}</CardTitle>
          <CardDescription className="text-base">
            {content.description}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Transaction Badge */}
          <div className="flex justify-center">
            <Badge variant="outline" className="text-lg py-2 px-4 bg-green-500/10 text-green-600 border-green-500/30">
              {content.badge}
            </Badge>
          </div>

          {/* Session ID (for reference) */}
          {sessionId && (
            <div className="rounded-lg bg-muted p-3 text-center">
              <p className="text-xs text-muted-foreground">Transaction ID</p>
              <p className="text-sm font-mono truncate">{sessionId}</p>
            </div>
          )}

          {/* Actions */}
          {type === 'report' ? (
            <div className="rounded-lg bg-muted p-3 text-center">
              <p className="text-sm text-muted-foreground">
                Redirecting to report page and starting generation...
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button onClick={content.action.onClick} className="w-full">
                {content.action.label}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              {content.secondaryAction && (
                <Button
                  variant="outline"
                  onClick={content.secondaryAction.onClick}
                  className="w-full"
                >
                  {content.secondaryAction.label}
                </Button>
              )}
            </div>
          )}

          {/* Verification Error */}
          {verificationError && type !== 'report' && (
            <div className="rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 p-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-yellow-600 dark:text-yellow-400 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-sm text-yellow-800 dark:text-yellow-200 font-medium">
                    Verification Notice
                  </p>
                  <p className="text-xs text-yellow-700 dark:text-yellow-300 mt-1">
                    {verificationError}
                  </p>
                  {sessionId && (
                    <p className="text-xs text-yellow-600 dark:text-yellow-400 mt-2 font-mono">
                      Session: {sessionId.substring(0, 20)}...
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Help Text */}
          <p className="text-xs text-center text-muted-foreground">
            {!verificationError && (
              <>
                A receipt has been sent to your email address.
                <br />
              </>
            )}
            If you have any questions, please contact support@epsa.app
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

