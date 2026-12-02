import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Check,
  X,
  Loader2,
  Crown,
  Zap,
  Building2,
  ArrowRight,
  Sparkles,
  LogOut,
  LayoutDashboard,
  CheckCircle2,
  MapPinned,
  Coins,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useUser } from '@/contexts/UserContext';
import { stripeApi, PlanConfig } from '@/lib/stripe';
import { toast } from 'sonner';
import { getFirestore, doc, getDoc } from 'firebase/firestore';
import { loadEntitlementsMe } from '@/lib/entitlements';
import { getApiErrorDetailMessage, hasPendingOrgRequest, isOrgApprovalRequired } from '@/lib/org-pending';

interface PlanFeature {
  text: string;
  included: boolean;
}

const LEAD_GEN = /lead\s*gen/i;
const LEGACY_COMBINED_LEADGEN_CONSTRAINT = /lead\s*gen(?:eration)?(?:\s*\([^)]*\))?\s*&\s*constraints\s*map/i;
const MAP_LAYER_ACCESS = /map data access|access to basic layer|full map layers/i;
/** The included-credit line under the price, e.g. "180 credits (~$28/report)".
 *  Highlighted because it is the main thing separating Pro from Premium. */
const CREDIT_ALLOWANCE = /\b\d[\d,]*\s+credits\b/i;

function isLeadGenLine(text: string): boolean {
  return LEAD_GEN.test(text) && !/constraints/i.test(text);
}

/** Card copy only. Lead Generation is Pro+; Constraints Map stays on Basic. */
function normalizePlanFeatures(planType: string, features: PlanFeature[]): PlanFeature[] {
  const isBasic = planType === 'basic';
  const hasFullMapLayers = planType === 'pro' || planType === 'premium' || planType === 'enterprise';
  const mapAccessLabel = hasFullMapLayers ? 'Full Map Layers' : 'Access to basic layer';
  const expanded: PlanFeature[] = [];

  for (const feature of features) {
    if (LEGACY_COMBINED_LEADGEN_CONSTRAINT.test(feature.text)) {
      if (!expanded.some((f) => isLeadGenLine(f.text))) {
        expanded.push({
          text: 'Lead Generation',
          included: isBasic ? false : feature.included,
        });
      }
      if (!expanded.some((f) => /constraints\s*map/i.test(f.text))) {
        expanded.push({ text: 'Constraints Map', included: true });
      }
      continue;
    }
    if (isLeadGenLine(feature.text)) {
      if (!expanded.some((f) => isLeadGenLine(f.text))) {
        expanded.push({
          text: 'Lead Generation',
          included: isBasic ? false : feature.included,
        });
      }
      continue;
    }
    if (/constraints\s*map/i.test(feature.text)) {
      expanded.push({ text: 'Constraints Map', included: true });
      continue;
    }
    if (MAP_LAYER_ACCESS.test(feature.text)) {
      expanded.push({ text: mapAccessLabel, included: true });
      continue;
    }
    expanded.push(feature);
  }

  const hasLeadGen = expanded.some((f) => isLeadGenLine(f.text));
  const hasConstraints = expanded.some((f) => /constraints\s*map/i.test(f.text));
  const hasMapAccess = expanded.some((f) => MAP_LAYER_ACCESS.test(f.text));

  if (!hasConstraints) {
    const mapDataIdx = expanded.findIndex((f) => MAP_LAYER_ACCESS.test(f.text));
    const leadGenIdx = expanded.findIndex((f) => isLeadGenLine(f.text));
    const insertAt =
      mapDataIdx >= 0 ? mapDataIdx : leadGenIdx >= 0 ? leadGenIdx + 1 : Math.min(1, expanded.length);
    expanded.splice(insertAt, 0, { text: 'Constraints Map', included: true });
  }
  if (!hasMapAccess) {
    const constraintsIdx = expanded.findIndex((f) => /constraints\s*map/i.test(f.text));
    const insertAt = constraintsIdx >= 0 ? constraintsIdx + 1 : expanded.length;
    expanded.splice(insertAt, 0, { text: mapAccessLabel, included: true });
  }
  if (!hasLeadGen) {
    expanded.splice(Math.min(1, expanded.length), 0, {
      text: 'Lead Generation',
      included: !isBasic,
    });
  }

  return expanded;
}

const PLAN_DISCOUNT_PERCENT = 25;
const DISCOUNTED_PLAN_TYPES = new Set(['pro', 'premium']);

function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

function parseDisplayPrice(price: string): number | null {
  const amount = Number(price.replace(/[^0-9.]/g, ''));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function getPlanDiscount(
  planType: string,
  priceDisplay: string,
  priceCents?: number,
  eligible = false,
): { originalLabel: string; saleLabel: string; percent: number } | undefined {
  if (!eligible || !DISCOUNTED_PLAN_TYPES.has(planType)) return undefined;
  const original =
    priceCents && priceCents > 0 ? priceCents / 100 : parseDisplayPrice(priceDisplay);
  if (!original) return undefined;
  return {
    originalLabel: formatUsd(original),
    saleLabel: formatUsd(Math.round(original * (1 - PLAN_DISCOUNT_PERCENT / 100))),
    percent: PLAN_DISCOUNT_PERCENT,
  };
}

interface Plan {
  name: string;
  price: string;
  priceDetail: string;
  description: string;
  features: PlanFeature[];
  recommended?: boolean;
  current?: boolean;
  buttonText: string;
  buttonAction: () => void;
  icon: React.ReactNode;
  highlight?: boolean;
  /** Matches loadingPlan / button routing (basic | pro | premium | enterprise) */
  planTypeKey?: string;
  discount?: { originalLabel: string; saleLabel: string; percent: number };
}

export default function UpgradePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const highlightPlan = (searchParams.get('plan') || searchParams.get('highlight') || '').toLowerCase();
  const { user: authUser, logout } = useAuth();
  const { user: userInfo, reloadUser } = useUser();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [currentPlan, setCurrentPlan] = useState<string>('none');
  const [organizationId, setOrganizationId] = useState<string>('');
  const [isNewUser, setIsNewUser] = useState(false);
  const [hasActivePlan, setHasActivePlan] = useState(false);
  const [planConfigs, setPlanConfigs] = useState<PlanConfig[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [orgAdminRequested, setOrgAdminRequested] = useState(false);
  const [reloadingUser, setReloadingUser] = useState(false);
  const [stripeSubscriptionId, setStripeSubscriptionId] = useState<string | null>(null);
  const [showLaunchDiscount, setShowLaunchDiscount] = useState(false);

  useEffect(() => {
    fetchCurrentPlan();
    fetchPlanConfigs();
  }, [authUser]);

  useEffect(() => {
    if (!authUser) {
      setShowLaunchDiscount(false);
      return;
    }
    loadEntitlementsMe()
      .then((payload) => setShowLaunchDiscount(Boolean(payload.showLaunchDiscount)))
      .catch(() => setShowLaunchDiscount(false));
  }, [authUser]);

  useEffect(() => {
    if (!userInfo) return;
    if (hasPendingOrgRequest(userInfo)) {
      navigate('/no-access/pending-org-approval', {
        replace: true,
        state: { reason: 'pending-org-approval' },
      });
    }
  }, [userInfo, navigate]);
  
  const fetchPlanConfigs = async () => {
    try {
      setLoadingPlans(true);
      const plans = await stripeApi.getPlans(true); // Get active plans only
      setPlanConfigs(plans);
    } catch (error) {
      console.error('Error fetching plan configs:', error);
      toast.error('Failed to load plan information');
    } finally {
      setLoadingPlans(false);
    }
  };

  const fetchCurrentPlan = async () => {
    if (!authUser) {
      setPageLoading(false);
      return;
    }

    try {
      const db = getFirestore();
      const userDoc = await getDoc(doc(db, 'users', authUser.uid));
      const userData = userDoc.data();
      const orgId = userData?.organizationId;
      const role = userData?.role || 'default';

      // Check if this is a new user (unassigned role or no organization)
      if (role === 'default' || !orgId) {
        setIsNewUser(true);
        setCurrentPlan('none');
        setStripeSubscriptionId(null);
        if (orgId) {
          setOrganizationId(orgId);
        }
        setPageLoading(false);
        return;
      }

      if (orgId) {
        setIsNewUser(false);
        setOrganizationId(orgId);

        // Get organization's subscription
        const orgDoc = await getDoc(doc(db, 'organizations', orgId));
        const orgData = orgDoc.data();

        if (orgData?.subscriptionId) {
          const subDoc = await getDoc(doc(db, 'subscriptions', orgData.subscriptionId));
          if (!subDoc.exists()) {
            // Subscription removed (e.g. archived after Stripe delete) — org has no subscription
            setCurrentPlan('none');
            setStripeSubscriptionId(null);
            setHasActivePlan(false);
          } else {
            const subData = subDoc.data();
            const planType = subData?.planType || 'basic';
            const billingStatus = subData?.billingStatus || 'inactive';
            setCurrentPlan(planType);
            setStripeSubscriptionId(
              typeof subData?.stripeSubscriptionId === 'string'
                ? subData.stripeSubscriptionId
                : null
            );
            setHasActivePlan(billingStatus === 'active' || billingStatus === 'trialing');
          }
        } else {
          // No active subscription document — user must choose a plan (including Basic via Start Free)
          setCurrentPlan('none');
          setStripeSubscriptionId(null);
          setHasActivePlan(false);
        }
      }
    } catch (error) {
      console.error('Error fetching plan:', error);
      toast.error('Could not load your subscription plan. Showing default options.');
      setCurrentPlan('none');
      setHasActivePlan(false);
    } finally {
      setPageLoading(false);
    }
  };

  const redirectToPendingOrgApproval = async () => {
    try {
      await reloadUser();
    } catch (error) {
      console.error('Error reloading user before pending redirect:', error);
    }
    navigate('/no-access/pending-org-approval', {
      replace: true,
      state: { reason: 'pending-org-approval' },
    });
  };

  const handleOrgApprovalApiError = async (status: number, detail: unknown, message?: string) => {
    if (isOrgApprovalRequired(status, detail ?? message)) {
      await redirectToPendingOrgApproval();
      return true;
    }
    return false;
  };

  const handleUpgradeToPro = async () => {
    setLoadingPlan('pro');
    try {
      const result = await stripeApi.createProCheckout(
        organizationId || '',
        `${window.location.origin}/checkout/success?type=pro&new_user=${isNewUser}`,
        `${window.location.origin}/checkout/cancel`
      );

      // Store session_id in localStorage so cancel page can use it
      if (result.session_id) {
        localStorage.setItem('pending_checkout_session', result.session_id);
      }

      window.location.href = result.checkout_url;
    } catch (error) {
      console.error('Checkout error:', error);
      const apiError = error as Error & { status?: number; detail?: unknown };
      if (await handleOrgApprovalApiError(apiError.status ?? 0, apiError.detail, apiError.message)) {
        return;
      }
      // Stripe errors carry request ids and API migration notes - console only.
      toast.error('Could not start checkout. Please try again.');
      setLoadingPlan(null);
    }
  };

  const handleUpgradeToPremium = async () => {
    setLoadingPlan('premium');
    try {
      const result = await stripeApi.createPremiumCheckout(
        organizationId || '',
        `${window.location.origin}/checkout/success?type=premium&new_user=${isNewUser}`,
        `${window.location.origin}/checkout/cancel`
      );

      // Store session_id in localStorage so cancel page can use it
      if (result.session_id) {
        localStorage.setItem('pending_checkout_session', result.session_id);
      }

      window.location.href = result.checkout_url;
    } catch (error) {
      console.error('Checkout error:', error);
      const apiError = error as Error & { status?: number; detail?: unknown };
      if (await handleOrgApprovalApiError(apiError.status ?? 0, apiError.detail, apiError.message)) {
        return;
      }
      // Stripe errors carry request ids and API migration notes - console only.
      toast.error('Could not start checkout. Please try again.');
      setLoadingPlan(null);
    }
  };

  /** Pro/Premium: use Stripe subscription swap when already on Pro/Premium; otherwise Checkout. */
  const handlePaidPlanAction = async (target: 'pro' | 'premium') => {
    if (currentPlan === target) return;

    const canSwapStripeSub =
      !!stripeSubscriptionId &&
      (currentPlan === 'pro' || currentPlan === 'premium');

    if (canSwapStripeSub) {
      if (!organizationId) {
        toast.error('Please sign in with an organization before changing plans.');
        return;
      }
      setLoadingPlan(target);
      try {
        await stripeApi.changeSubscriptionPlan(organizationId, target);
        toast.success(
          'Plan updated. Stripe may charge a prorated amount on your next invoice.'
        );
        await fetchCurrentPlan();
        await reloadUser();
      } catch (error) {
        console.error('Plan change error:', error);
        toast.error(
          error instanceof Error ? error.message : 'Failed to change subscription plan'
        );
      } finally {
        setLoadingPlan(null);
      }
      return;
    }

    if (target === 'pro') {
      await handleUpgradeToPro();
    } else {
      await handleUpgradeToPremium();
    }
  };

  const handleStartBasic = async () => {
    setLoadingPlan('basic');
    try {
      // Get Firebase auth token
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const currentUser = auth.currentUser;
      
      if (!currentUser) {
        throw new Error('User not authenticated');
      }
      
      const token = await currentUser.getIdToken();
      
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/stripe/activate-basic`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });
      
      if (!response.ok) {
        const errorData = await response.json();
        const detail = errorData.detail;
        if (await handleOrgApprovalApiError(response.status, detail)) {
          return;
        }
        throw new Error(getApiErrorDetailMessage(detail, 'Failed to activate Basic plan'));
      }
      const activation = await response.json().catch(() => ({}));
      setOrgAdminRequested(activation?.orgAdminRequest === 'pending');
      
      // Reload user context to get updated role and subscription
      setReloadingUser(true);
      try {
        await reloadUser();
        // Wait a bit for context to fully update
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        console.error('Error reloading user:', error);
      } finally {
        setReloadingUser(false);
      }

      await fetchCurrentPlan();

      // Show success modal
      setShowSuccessModal(true);
    } catch (error) {
      console.error('Basic activation error:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to activate Basic plan');
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleContactSales = () => {
    window.location.href = 'mailto:sales@epsa.app?subject=Enterprise Plan Inquiry';
  };

  const handleDowngradeRequest = (targetPlan: string) => {
    const planNames: Record<string, string> = {
      'basic': 'Basic',
      'pro': 'Pro',
      'premium': 'Premium',
      'enterprise': 'Enterprise',
    };
    const currentPlanName = planNames[currentPlan] || currentPlan;
    const targetPlanName = planNames[targetPlan] || targetPlan;
    const subject = encodeURIComponent(`Plan Downgrade Request: ${currentPlanName} → ${targetPlanName}`);
    const body = encodeURIComponent(
      `Hello EPSA Team,\n\nI would like to request a downgrade from ${currentPlanName} plan to ${targetPlanName} plan.\n\nPlease process this request at your earliest convenience.\n\nThank you.`
    );
    window.location.href = `mailto:support@epsa.app?subject=${subject}&body=${body}`;
  };

  const handleLogout = async () => {
    try {
      await logout();
      navigate('/auth/login');
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  // Helper function to determine plan hierarchy
  const getPlanHierarchy = (planType: string): number => {
    const hierarchy: Record<string, number> = {
      'basic': 1,
      'pro': 2,
      'premium': 3,
      'enterprise': 4,
    };
    return hierarchy[planType] || 0;
  };

  const getBasicButtonText = () => {
    if (currentPlan === 'basic') return 'Current Plan';
    if (isNewUser || currentPlan === 'none') return 'Start Free';
    // If user has a higher plan (premium/enterprise), it's a downgrade
    return 'Downgrade';
  };

  const getProButtonText = () => {
    if (currentPlan === 'pro') return 'Current Plan';
    if (isNewUser || currentPlan === 'none') return 'Get Started';
    // If user has premium/enterprise (higher plan), it's a downgrade
    if (currentPlan === 'premium' || currentPlan === 'enterprise') return 'Downgrade';
    // If user has basic (lower plan), it's an upgrade
    return 'Upgrade';
  };

  const getPremiumButtonText = () => {
    if (currentPlan === 'premium') return 'Current Plan';
    if (isNewUser || currentPlan === 'none') return 'Get Started';
    // If user has enterprise (higher plan), it's a downgrade
    if (currentPlan === 'enterprise') return 'Downgrade';
    // If user has basic/pro (lower plan), it's an upgrade
    return 'Upgrade';
  };

  // Convert plan configs to Plan interface
  const getPlans = (): Plan[] => {
    if (planConfigs.length === 0) {
      // Fallback to default plans if configs not loaded
      return [
        {
          name: 'Basic',
          price: 'Free',
          priceDetail: '$999 per report',
          description: 'Pay only when you generate reports',
          icon: <Zap className="h-5 w-5" />,
          planTypeKey: 'basic',
          current: currentPlan === 'basic',
          buttonText: getBasicButtonText(),
          buttonAction: (() => {
            if (isNewUser || currentPlan === 'none') {
              return handleStartBasic;
            } else if (currentPlan === 'basic') {
              return () => {}; // Current plan
            } else {
              // Downgrade scenario
              return () => handleDowngradeRequest('basic');
            }
          })(),
          features: [
            { text: 'Access to EPSA Platform', included: true },
            { text: 'Lead Generation', included: false },
            { text: 'Constraints Map', included: true },
            { text: 'Access to basic layer', included: true },
            { text: 'DDR Reports: $999/report', included: true },
            { text: 'No credits included', included: false },
          ],
        },
        {
          name: 'Premium',
          price: '$9,999',
          priceDetail: '/year',
          description: '360 credits (~$28/report)',
          icon: <Crown className="h-5 w-5" />,
          recommended: highlightPlan !== 'pro',
          highlight: highlightPlan !== 'pro',
          planTypeKey: 'premium',
          discount: getPlanDiscount('premium', '$9,999', 999900, showLaunchDiscount),
          current: currentPlan === 'premium',
          buttonText: getPremiumButtonText(),
          buttonAction: (() => {
            if (currentPlan === 'premium') {
              return () => {}; // Current plan
            } else if (currentPlan === 'enterprise') {
              // Downgrade scenario
              return () => handleDowngradeRequest('premium');
            } else {
              return () => handlePaidPlanAction('premium');
            }
          })(),
          features: [
            { text: 'Everything in Basic', included: true },
            { text: 'Lead Generation', included: true },
            { text: 'Constraints Map', included: true },
            { text: 'Full Map Layers', included: true },
            { text: '360 Report Credits/year', included: true },
            { text: 'Custom Logo in Reports', included: true },
            { text: 'Priority Support', included: true },
            { text: 'Top-up: $25/credit', included: true },
          ],
        },
        {
          name: 'Enterprise',
          price: 'Custom',
          priceDetail: 'pricing',
          description: 'For large teams',
          icon: <Building2 className="h-5 w-5" />,
          planTypeKey: 'enterprise',
          current: currentPlan === 'enterprise',
          buttonText: currentPlan === 'enterprise' ? 'Current Plan' : 'Contact Sales',
          buttonAction: handleContactSales,
          features: [
            { text: 'Everything in Premium', included: true },
            { text: 'Lead Generation', included: true },
            { text: 'Constraints Map', included: true },
            { text: 'Full Map Layers', included: true },
            { text: '500+ Reports/year', included: true },
            { text: 'Multiple Users & Teams', included: true },
            { text: 'Dedicated Manager', included: true },
            { text: '24/7 Priority Support', included: true },
          ],
        },
      ];
    }
    
    // Sort plans: Basic, Pro, Premium, Enterprise
    const planOrder = { basic: 1, pro: 2, premium: 3, enterprise: 4 };
    const sortedConfigs = [...planConfigs].sort((a, b) => {
      const orderA = planOrder[a.planType as keyof typeof planOrder] || 999;
      const orderB = planOrder[b.planType as keyof typeof planOrder] || 999;
      return orderA - orderB;
    });
    
    // Map plan configs to Plan interface
    return sortedConfigs.map((config) => {
      const getIcon = () => {
        switch (config.planType) {
          case 'pro':
            return <Zap className="h-5 w-5" />;
          case 'premium':
            return <Crown className="h-5 w-5" />;
          case 'enterprise':
            return <Building2 className="h-5 w-5" />;
          default:
            return <Zap className="h-5 w-5" />;
        }
      };
      
      const getButtonAction = () => {
        const targetPlanHierarchy = getPlanHierarchy(config.planType);
        const currentPlanHierarchy = getPlanHierarchy(currentPlan);
        const isDowngrade =
          currentPlanHierarchy > targetPlanHierarchy && currentPlan !== 'none';
        const canSwapProPremium =
          !!stripeSubscriptionId &&
          (currentPlan === 'pro' || currentPlan === 'premium');

        if (config.planType === 'basic') {
          if (isNewUser || currentPlan === 'none') {
            return handleStartBasic;
          } else if (isDowngrade) {
            return () => handleDowngradeRequest('basic');
          } else {
            return () => {}; // Current plan
          }
        } else if (config.planType === 'pro') {
          if (currentPlan === 'pro') {
            return () => {};
          }
          if (canSwapProPremium) {
            return () => handlePaidPlanAction('pro');
          }
          if (isDowngrade) {
            return () => handleDowngradeRequest('pro');
          }
          return () => handlePaidPlanAction('pro');
        } else if (config.planType === 'premium') {
          if (currentPlan === 'premium') {
            return () => {};
          }
          if (canSwapProPremium) {
            return () => handlePaidPlanAction('premium');
          }
          if (isDowngrade) {
            return () => handleDowngradeRequest('premium');
          }
          return () => handlePaidPlanAction('premium');
        } else {
          return handleContactSales;
        }
      };
      
      const getButtonText = () => {
        if (config.planType === 'basic') {
          return getBasicButtonText();
        } else if (config.planType === 'pro') {
          return getProButtonText();
        } else if (config.planType === 'premium') {
          return getPremiumButtonText();
        } else {
          // Enterprise plan
          if (currentPlan === 'enterprise') return 'Current Plan';
          // For enterprise, always show "Contact Sales" as it requires custom setup
          return 'Contact Sales';
        }
      };
      
      // Format credit top-up price
      const creditTopUpDisplay = `$${(config.creditTopUpPrice / 100).toFixed(0)}/credit`;
      // Format report price for Basic plan
      const reportPriceDisplay = config.planType === 'basic' 
        ? `$${(config.reportPrice / 100).toFixed(0)}/report` 
        : '';
      
      return {
        name: config.planName,
        price: config.priceDisplay,
        priceDetail: config.priceDetail,
        description: config.description || `${config.creditsIncluded} credits included`,
        icon: getIcon(),
        recommended: highlightPlan ? highlightPlan === config.planType : config.isRecommended,
        highlight: highlightPlan ? highlightPlan === config.planType : config.isRecommended,
        planTypeKey: config.planType,
        current: currentPlan === config.planType,
        buttonText: getButtonText(),
        buttonAction: getButtonAction(),
        discount: getPlanDiscount(config.planType, config.priceDisplay, config.price, showLaunchDiscount),
        features: normalizePlanFeatures(
          config.planType,
          config.features.map((f) => ({
            text: f.text
              .replace('$25/credit', creditTopUpDisplay)
              .replace('$999/report', reportPriceDisplay)
              .replace('360', config.creditsIncluded.toString()),
            included: f.included,
          })),
        ),
      };
    });
  };
  
  const plans = getPlans();

  const showNoSubscriptionMessage =
    !isNewUser && !!organizationId && currentPlan === 'none';

  if (pageLoading || loadingPlans) {
    return (
      <div 
        className="min-h-screen flex items-center justify-center"
        style={{
          backgroundImage: 'url("/img/Login-bg.png")',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat'
        }}
      >
        <Loader2 className="h-8 w-8 animate-spin text-white" />
      </div>
    );
  }

  return (
    <div 
      className="min-h-screen flex flex-col items-center justify-center p-4 md:p-6"
      style={{
        backgroundImage: 'url("/img/Login-bg.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat'
      }}
    >
      {/* Main Content Card */}
      <div className="w-full max-w-7xl">
        <Card className="bg-black/40 backdrop-blur-md border-0 shadow-2xl">
          <CardHeader className="text-center pb-2">
            <div className="flex justify-center mb-3">
              <Badge className="bg-primary/20 text-white border-primary/40">
                <Sparkles className="h-3 w-3 mr-1" />
                Choose Your Plan
              </Badge>
            </div>
            <CardTitle className="text-2xl md:text-3xl font-bold text-white">
              {isNewUser ? "Welcome to EPSA!" : "Select a Plan"}
            </CardTitle>
            <CardDescription className="text-gray-200 text-base">
              {isNewUser 
                ? !organizationId
                  ? "Looks like you don't have a subscription yet or your are not associated with an organization."
                  : "Looks like you don't have a subscription yet. Please select a plan to get started."
                : showNoSubscriptionMessage
                  ? "You don't have an active subscription. Choose Basic, Pro, Premium, or Enterprise to continue."
                  : "Choose the plan that best fits your needs."
              }
            </CardDescription>
          </CardHeader>

          <CardContent className="p-4 md:p-6">
            {/* Pricing Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {plans.map((plan) => (
                <Card
                  key={plan.planTypeKey ?? plan.name}
                  className={`relative transition-all duration-300 ${
                    plan.highlight
                      ? 'bg-gradient-to-b from-primary/90 to-primary/70 border-primary scale-[1.02] shadow-xl'
                      : plan.current
                      ? 'bg-emerald-900/50 border-emerald-500'
                      : 'bg-white/10 border-white/20 hover:bg-white/15'
                  }`}
                >
                  {plan.recommended && (
                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2">
                      <Badge className="bg-white text-primary font-semibold text-xs">
                        BEST VALUE
                      </Badge>
                    </div>
                  )}
                  {plan.current && (
                    <div className="absolute -top-2.5 right-3">
                      <Badge className="bg-emerald-500 text-white text-xs">
                        Current
                      </Badge>
                    </div>
                  )}

                  <CardHeader className="text-center pb-2 pt-5 px-4">
                    <div className={`mx-auto mb-2 p-2 rounded-full w-fit ${
                      plan.highlight ? 'bg-white/20' : 'bg-white/10'
                    }`}>
                      {plan.icon}
                    </div>
                    <CardTitle className="text-lg text-white">{plan.name}</CardTitle>
                    {plan.discount ? (
                      <div className="mt-2 flex flex-col items-center gap-1.5">
                        <span className="inline-flex items-center rounded-full bg-gradient-to-r from-amber-400/20 to-orange-400/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-200 ring-1 ring-amber-300/40">
                          {plan.discount.percent}% off
                        </span>
                        <div className="flex items-baseline justify-center gap-2">
                          <span className="text-sm font-medium text-white/45 line-through decoration-white/35">
                            {plan.discount.originalLabel}
                          </span>
                          <span className="text-2xl font-bold tracking-tight text-white">
                            {plan.discount.saleLabel}
                          </span>
                          <span className="text-gray-300 text-sm">{plan.priceDetail}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1">
                        <span className="text-2xl font-bold text-white">{plan.price}</span>
                        <span className="text-gray-300 text-sm ml-1">{plan.priceDetail}</span>
                      </div>
                    )}
                    {CREDIT_ALLOWANCE.test(plan.description) ? (
                      <div className="mt-1.5 flex justify-center">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-100 ring-1 ring-amber-300/40">
                          <Coins className="h-3 w-3" />
                          {plan.description}
                        </span>
                      </div>
                    ) : (
                      <p className="text-gray-300 text-xs mt-1">{plan.description}</p>
                    )}
                  </CardHeader>

                  <CardContent className="space-y-3 pt-0 px-4 pb-4">
                    <Separator className="bg-white/20" />

                    <ul className="space-y-1.5 text-sm">
                      {plan.features.map((feature, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          {feature.included ? (
                            <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <X className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
                          )}
                          <span className={feature.included ? 'text-white' : 'text-white line-through'}>
                            {feature.text}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <Button
                      className={`w-full mt-3 ${
                        plan.highlight
                          ? 'bg-white text-primary hover:bg-gray-100 font-semibold'
                          : plan.current
                          ? 'bg-emerald-600/50 text-white cursor-default'
                          : 'bg-primary/80 text-white hover:bg-primary border border-primary/50'
                      }`}
                      disabled={plan.current || loadingPlan !== null}
                      onClick={plan.buttonAction}
                    >
                      {loadingPlan !== null && plan.planTypeKey === loadingPlan ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          {plan.buttonText}
                          {!plan.current && <ArrowRight className="ml-1 h-4 w-4" />}
                        </>
                      )}
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Go to Dashboard button for users with active plans */}
            {hasActivePlan && (
              <div className="mt-6 flex justify-center">
                <Button
                  onClick={() => navigate('/dashboard')}
                  className="bg-primary hover:bg-primary/90 text-white font-semibold px-6"
                >
                  <LayoutDashboard className="h-4 w-4 mr-2" />
                  Go to Dashboard
                </Button>
              </div>
            )}

            {/* Help text */}
            <p className="text-center text-gray-300 text-sm mt-6">
              Questions? Contact us at{' '}
              <a href="mailto:support@epsa.app" className="text-primary hover:underline">
                support@epsa.app
              </a>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Footer */}
      <footer className="mt-6 text-center text-gray-300 text-xs w-full">
        © {new Date().getFullYear()} CIR Inc. All rights reserved.
        <br />
        <a href="/privacy-policy" className="text-primary/80 hover:underline">Privacy Policy</a> |{" "}
        <a href="/terms-and-conditions" className="text-primary/80 hover:underline">Terms of Service</a>
        <Button
          variant="ghost"
          className="ml-2 text-xs text-red-400 hover:text-red-300 hover:bg-transparent"
          onClick={handleLogout}
        >
          <LogOut className="h-3 w-3 mr-1" />
          Logout
        </Button>
      </footer>

      {/* Basic Plan Success Modal */}
      <Dialog open={showSuccessModal} onOpenChange={(open) => {
        // Prevent closing during reload
        if (!reloadingUser) {
          setShowSuccessModal(open);
        }
      }}>
        <DialogContent className="sm:max-w-md">
          {reloadingUser ? (
            <div className="flex flex-col items-center gap-4 py-8">
              <Loader2 className="h-12 w-12 animate-spin text-primary" />
              <DialogTitle className="text-lg">Updating your account...</DialogTitle>
              <DialogDescription className="text-center">
                Please wait while we refresh your account information
              </DialogDescription>
            </div>
          ) : (
            <>
              <DialogHeader>
                <div className="flex justify-center mb-4">
                  <div className="rounded-full bg-green-500/10 p-4">
                    <CheckCircle2 className="h-12 w-12 text-green-500" />
                  </div>
                </div>
                <DialogTitle className="text-2xl text-center">Welcome to EPSA!</DialogTitle>
                <DialogDescription className="text-base text-center">
                  Your Basic plan is now active. You can start creating projects and generating reports.
                </DialogDescription>
                {orgAdminRequested && (
                  <p className="text-sm text-muted-foreground text-center">
                    We&apos;ve asked our team to make you your organization&apos;s admin. You&apos;ll be able to manage it once that&apos;s approved.
                  </p>
                )}
              </DialogHeader>
              
              <div className="space-y-4 mt-4">
                {/* Badge */}
                <div className="flex justify-center">
                  <Badge variant="outline" className="text-lg py-2 px-4 bg-green-500/10 text-green-600 border-green-500/30">
                    Basic Plan Active
                  </Badge>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col gap-2">
                  <Button 
                    onClick={() => {
                      setShowSuccessModal(false);
                      navigate('/map');
                    }} 
                    className="w-full bg-primary hover:bg-primary/90"
                  >
                    <MapPinned className="mr-2 h-4 w-4" />
                    Create New Project
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setShowSuccessModal(false);
                      navigate('/dashboard');
                    }}
                    className="w-full"
                  >
                    <LayoutDashboard className="mr-2 h-4 w-4" />
                    Go to Dashboard
                  </Button>
                </div>

                {/* Help Text */}
                <p className="text-xs text-center text-muted-foreground">
                  You'll be charged $999 per report when you generate one.
                  <br />
                  Questions? Contact us at{' '}
                  <a href="mailto:support@epsa.app" className="text-primary hover:underline">
                    support@epsa.app
                  </a>
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
