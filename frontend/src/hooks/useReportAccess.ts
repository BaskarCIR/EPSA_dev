import { useState, useCallback } from 'react';
import { stripeApi, type ReportAccessCheck } from '@/lib/stripe';
import { useAuth } from '@/contexts/auth-context';

interface UseReportAccessReturn {
  checkAccess: () => Promise<ReportAccessCheck | null>;
  isChecking: boolean;
  accessInfo: ReportAccessCheck | null;
  error: string | null;
  canGenerate: boolean;
  requiresPayment: boolean;
  requiresTopUp: boolean;
  creditsRemaining: number;
  planType: string;
}

/**
 * Hook for checking if the current user's organization can generate a report.
 * 
 * Usage:
 * ```tsx
 * const { checkAccess, canGenerate, requiresPayment, creditsRemaining } = useReportAccess();
 * 
 * const handleGenerateReport = async () => {
 *   const access = await checkAccess();
 *   
 *   if (!access) return; // Error occurred
 *   
 *   if (access.requires_payment) {
 *     if (access.plan_type === 'basic') {
 *       // Show ReportPaymentModal for $999 payment
 *       setShowPaymentModal(true);
 *     } else {
 *       // Show CreditTopUpModal for credit top-up
 *       setShowTopUpModal(true);
 *     }
 *     return;
 *   }
 *   
 *   // Can generate - proceed with report generation
 *   await generateReport();
 * };
 * ```
 */
export function useReportAccess(): UseReportAccessReturn {
  const { user } = useAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [accessInfo, setAccessInfo] = useState<ReportAccessCheck | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkAccess = useCallback(async (): Promise<ReportAccessCheck | null> => {
    if (!user) {
      setError('User not authenticated');
      return null;
    }

    setIsChecking(true);
    setError(null);

    try {
      const result = await stripeApi.checkReportAccess();
      setAccessInfo(result);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to check report access';
      setError(message);
      return null;
    } finally {
      setIsChecking(false);
    }
  }, [user]);

  return {
    checkAccess,
    isChecking,
    accessInfo,
    error,
    canGenerate: accessInfo?.can_generate ?? false,
    requiresPayment: accessInfo?.requires_payment ?? true,
    requiresTopUp: accessInfo?.requires_topup ?? false,
    creditsRemaining: accessInfo?.credits_remaining ?? 0,
    planType: accessInfo?.plan_type ?? 'basic',
  };
}

