import { loadStripe, Stripe } from '@stripe/stripe-js';
import { getApiErrorDetailMessage } from './org-pending';

// Load Stripe with the publishable key from environment variables.
// The key has to match the mode the backend is creating sessions in: a pk_test_
// key cannot mount a cs_live_ session, and no key at all mounts nothing at all.
// Production sets VITE_STRIPE_PUBLISHABLE_KEY, local dev sets the _DEV one.
const stripePublishableKey =
  import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY_DEV;
let stripePromise: Promise<Stripe | null> | null = null;

/** False when no publishable key was built in - embedded checkout cannot run. */
export const hasStripePublishableKey = () => Boolean(stripePublishableKey);

export const getStripe = () => {
  if (!stripePromise && stripePublishableKey) {
    stripePromise = loadStripe(stripePublishableKey);
  }
  return stripePromise;
};

// Stripe API service
// Note: VITE_API_BASE_URL should be like "http://localhost:8000/api/v1" (already includes /api/v1)
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

interface CheckoutResponse {
  checkout_url: string;
  session_id: string;
  transaction_id: string;
  amount?: number;
  credit_count?: number;
  total_amount?: number;
}

interface EmbeddedCheckoutResponse {
  client_secret: string;
  session_id: string;
  transaction_id: string;
  amount?: number;
  credit_count?: number;
  total_amount?: number;
}

/** One Basic-plan layer pack held by the organization. */
export interface WalletLayerPack {
  packId: string;
  billingOption: string;
  status: 'active' | 'past_due' | 'cancelled';
  stripeSubscriptionId?: string | null;
  stripePriceId?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  /** Set on the 12-month commitment option only. */
  commitmentEndsAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  updatedAt?: string | null;
}

interface WalletResponse {
  walletId: string;
  organizationId: string;
  credits: number;
  totalCreditsEarned: number;
  totalCreditsUsed: number;
  lastTopUp: string | null;
  /** Keyed by pack ID. Empty on plans that already include every layer. */
  layerPacks?: Record<string, WalletLayerPack>;
  createdAt: string;
  updatedAt: string;
}

interface Transaction {
  transactionId: string;
  organizationId: string;
  organizationName?: string;
  type: string;
  amount: number;
  credits: number;
  description: string;
  stripePaymentIntentId?: string;
  stripeInvoiceId?: string;
  stripeInvoiceUrl?: string;  // Hosted invoice URL
  reportId?: string;
  projectName?: string;
  status: string;
  createdAt: string;
}

interface PaginatedTransactionsResponse {
  items: Transaction[];
  pagination: {
    page: number;
    page_size: number;
    total_records: number;
    total_pages: number;
  };
}
interface PaginatedResponse<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

interface ReportAccessCheck {
  can_generate: boolean;
  message: string;
  requires_payment: boolean;
  payment_amount?: number;
  requires_topup?: boolean;
  credits_remaining?: number;
  plan_type: string;
}

interface AnalyticsResponse {
  mrr: {
    mrr: number;
    arr: number;
    subscriptions: {
      pro: number;
      premium: number;
      enterprise: number;
      total: number;
    };
  };
  revenue_summary: {
    period: {
      start: string;
      end: string;
    };
    revenue: {
      total: number;
      subscription: number;
      report_purchases: number;
      credit_topups: number;
    };
    credits: {
      added: number;
      used: number;
    };
    transaction_count: number;
  };
  previous_period_revenue_summary?: {
    period: { start: string; end: string };
    revenue: {
      total: number;
      subscription: number;
      report_purchases: number;
      credit_topups: number;
    };
    credits: { added: number; used: number };
    transaction_count: number;
  };
  growth?: {
    revenue_growth_percent: number;
  };
  top_organizations?: Array<{
    organizationId: string;
    organizationName: string;
    revenue: number;
  }>;
  subscription_health?: {
    active_subscriptions: number;
    cancelled_subscriptions: number;
    cancel_at_period_end_count: number;
    ending_in_30_days_count: number;
    churn_rate_percent: number;
  };
}

interface PlanFeature {
  text: string;
  included: boolean;
}

interface PlanConfig {
  planId: string;
  planName: string;
  planType: string;
  price: number;  // in cents
  priceDisplay: string;
  priceDetail: string;
  period: string;
  creditsIncluded: number;
  creditTopUpPrice: number;  // in cents
  reportPrice: number;  // in cents
  features: PlanFeature[];
  memberLimit: number;
  reportLimit: number;
  isActive: boolean;
  isRecommended: boolean;
  description: string;
}


async function getAuthHeaders(): Promise<HeadersInit> {
  const { getAuth } = await import('firebase/auth');
  const auth = getAuth();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('User not authenticated');
  }
  
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  };
}

export const stripeApi = {
  // ==================== Payment Endpoints ====================
  
  /**
   * Create Pro plan checkout session ($4,999/year)
   */
  async createProCheckout(
    organizationId: string,
    successUrl: string,
    cancelUrl: string
  ): Promise<CheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/pro-checkout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        successUrl,
        cancelUrl,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      const err = new Error(getApiErrorDetailMessage(error.detail, 'Failed to create checkout session')) as Error & {
        status: number;
        detail: unknown;
      };
      err.status = response.status;
      err.detail = error.detail;
      throw err;
    }
    
    return response.json();
  },
  
  /**
   * Create Premium plan checkout session ($9,999/year)
   */
  async createPremiumCheckout(
    organizationId: string,
    successUrl: string,
    cancelUrl: string
  ): Promise<CheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/premium-checkout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        successUrl,
        cancelUrl,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      const err = new Error(getApiErrorDetailMessage(error.detail, 'Failed to create checkout session')) as Error & {
        status: number;
        detail: unknown;
      };
      err.status = response.status;
      err.detail = error.detail;
      throw err;
    }
    
    return response.json();
  },

  /**
   * Swap an existing Stripe subscription between Pro and Premium (prorated).
   * Use checkout instead when the org has no Stripe subscription yet.
   */
  async changeSubscriptionPlan(
    organizationId: string,
    targetPlan: 'pro' | 'premium'
  ): Promise<{ message: string; planType: string; organizationId: string }> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/subscription/change-plan`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        targetPlan,
      }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(
        (error as { detail?: string }).detail || 'Failed to change subscription plan'
      );
    }

    return response.json();
  },
  
  /**
   * Create report payment session for Basic plan ($999)
   */
  async createReportPayment(
    organizationId: string,
    reportId: string,
    projectName: string,
    successUrl: string,
    cancelUrl: string
  ): Promise<CheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/report-payment`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        reportId,
        projectName,
        successUrl,
        cancelUrl,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create payment session');
    }
    
    return response.json();
  },
  
  /**
   * Create credit top-up payment session ($25/credit)
   */
  async createTopUpPayment(
    organizationId: string,
    creditCount: number,
    successUrl: string,
    cancelUrl: string
  ): Promise<CheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/topup-payment`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        creditCount,
        successUrl,
        cancelUrl,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create top-up session');
    }
    
    return response.json();
  },

  /**
   * Create embedded checkout session for Basic plan report payment ($999)
   */
  async createReportPaymentEmbedded(
    organizationId: string,
    reportId: string,
    projectName: string,
    returnUrl: string
  ): Promise<EmbeddedCheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/report-payment-embedded`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        reportId,
        projectName,
        returnUrl,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create embedded payment session');
    }

    return response.json();
  },

  /**
   * Create embedded checkout session for credit top-up ($25/credit)
   */
  async createTopUpPaymentEmbedded(
    organizationId: string,
    creditCount: number,
    returnUrl: string
  ): Promise<EmbeddedCheckoutResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/topup-payment-embedded`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        creditCount,
        returnUrl,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create embedded top-up session');
    }

    return response.json();
  },
  
  // ==================== User Endpoints ====================
  
  /**
   * Get current user's organization wallet
   */
  async getMyWallet(): Promise<WalletResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/my-wallet`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch wallet');
    }
    
    return response.json();
  },
  
  /**
   * Get current user's organization transactions
   */
  async getMyTransactions(limit: number = 50): Promise<Transaction[]> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/my-transactions?limit=${limit}`,
      { headers }
    );
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch transactions');
    }
    
    return response.json();
  },

  /**
   * Get current user's organization transactions with pagination
   */
  async getMyTransactionsPaginated(page: number = 1, pageSize: number = 10): Promise<PaginatedTransactionsResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/my-transactions-paginated?page=${page}&page_size=${pageSize}`,
      { headers }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch paginated transactions');
    }

    return response.json();
  },
  
  /**
   * Check if user can generate a report (for Basic plan payment flow)
   */
  async checkReportAccess(): Promise<ReportAccessCheck> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/check-report-access`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to check report access');
    }
    
    return response.json();
  },

  /**
   * Verify a Stripe checkout session (for testing when webhooks aren't set up)
   */
  async verifySession(sessionId: string): Promise<{ status: string; message: string; organization_id?: string }> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/verify-session/${sessionId}`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to verify session');
    }
    
    return response.json();
  },
  
  // ==================== Admin Endpoints ====================
  
  /**
   * List all subscriptions (superadmin only)
   */
  async listSubscriptions(): Promise<any[]> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/subscriptions`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch subscriptions');
    }
    
    return response.json();
  },
  
  /**
   * Cancel a subscription (superadmin only)
   */
  async cancelSubscription(subscriptionId: string, immediate: boolean = false): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/subscriptions/${subscriptionId}/cancel?immediate=${immediate}`,
      {
        method: 'PUT',
        headers,
      }
    );
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to cancel subscription');
    }
    
    return response.json();
  },

  /**
   * Delete a subscription (superadmin only):
   * cancels in Stripe (if linked), archives locally, removes active record.
   */
  async deleteSubscription(subscriptionId: string): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/subscriptions/${subscriptionId}`,
      {
        method: 'DELETE',
        headers,
      }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to delete subscription');
    }

    return response.json();
  },

  /**
   * Sync a subscription from Stripe source-of-truth (superadmin only)
   */
  async syncSubscription(subscriptionId: string): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/subscriptions/${subscriptionId}/sync`,
      {
        method: 'POST',
        headers,
      }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to sync subscription from Stripe');
    }

    return response.json();
  },
  
  /**
   * Create Enterprise billing via Stripe Subscription + hosted invoice (superadmin only).
   */
  async createEnterpriseInvoice(
    organizationId: string,
    amount: number,
    credits: number,
    description: string,
    memberLimit: number = 10,
    period: 'yearly' | 'monthly' | 'one-time' = 'yearly'
  ): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/enterprise/create-invoice`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        amount,
        credits,
        description,
        memberLimit,
        period,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create invoice');
    }
    
    return response.json();
  },

  /**
   * Resolve hosted invoice URL from Stripe (superadmin only). For older invoices missing URL in DB.
   */
  async getStripeInvoiceHostedUrl(invoiceId: string): Promise<{
    invoice_id: string;
    hosted_invoice_url: string | null;
    invoice_pdf: string | null;
    status: string | null;
  }> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/invoices/${encodeURIComponent(invoiceId)}/hosted-url`,
      { headers }
    );
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to load invoice from Stripe');
    }
    return response.json();
  },
  
  /**
   * List all wallets (superadmin only)
   */
  async listWallets(): Promise<(WalletResponse & { organizationName: string })[]> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/wallets`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch wallets');
    }
    
    const data = await response.json();
    return Array.isArray(data) ? data : data.items || [];
  },

  /**
   * List wallets with backend pagination (superadmin only)
   */
  async listWalletsPaginated(
    page: number = 1,
    pageSize: number = 20
  ): Promise<PaginatedResponse<WalletResponse & { organizationName: string }>> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/wallets?page=${page}&page_size=${pageSize}`,
      { headers }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch wallets');
    }

    return response.json();
  },
  
  /**
   * Get wallet for specific organization (superadmin only)
   */
  async getWallet(orgId: string): Promise<WalletResponse & { organizationName: string }> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/wallets/${orgId}`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch wallet');
    }
    
    return response.json();
  },
  
  /**
   * Add credits to organization wallet (superadmin only)
   */
  async addCredits(
    orgId: string,
    credits: number,
    reason: string = 'Manual adjustment by admin'
  ): Promise<{ message: string; new_balance: number }> {
    const headers = await getAuthHeaders();
    const response = await fetch(
      `${API_BASE_URL}/stripe/wallets/${orgId}/add-credits?credits=${credits}&reason=${encodeURIComponent(reason)}`,
      {
        method: 'POST',
        headers,
      }
    );
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to add credits');
    }
    
    return response.json();
  },
  
  /**
   * Create trial subscription for organization (superadmin only)
   */
  async createTrialSubscription(
    organizationId: string,
    credits: number,
    days: number,
    memberLimit: number = 1,
    description?: string
  ): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/trial/create`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        credits,
        days,
        memberLimit,
        description,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create trial subscription');
    }
    
    return response.json();
  },
  
  /**
   * Create custom plan for organization (superadmin only)
   */
  async createCustomPlan(
    organizationId: string,
    planName: string,
    credits: number,
    price: number, // in cents
    period: 'yearly' | 'monthly' | 'one-time' = 'yearly',
    memberLimit: number = 1,
    description?: string,
    startDate?: string,
    endDate?: string
  ): Promise<any> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/custom-plan/create`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        organizationId,
        planName,
        credits,
        price,
        period,
        memberLimit,
        description,
        startDate,
        endDate,
      }),
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to create custom plan');
    }
    
    return response.json();
  },
  
  /**
   * List all transactions (superadmin only)
   */
  async listTransactions(
    limit: number = 100,
    orgId?: string,
    type?: string
  ): Promise<Transaction[]> {
    const headers = await getAuthHeaders();
    const params = new URLSearchParams();
    if (orgId) params.append('org_id', orgId);
    if (type) params.append('type', type);
    params.append('limit', limit.toString());
    
    const response = await fetch(
      `${API_BASE_URL}/stripe/transactions?${params}`,
      { headers }
    );
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch transactions');
    }
    
    const data = await response.json();
    return Array.isArray(data) ? data : data.items || [];
  },

  /**
   * List transactions with backend pagination (superadmin only)
   */
  async listTransactionsPaginated(
    page: number = 1,
    pageSize: number = 20,
    orgId?: string,
    type?: string
  ): Promise<PaginatedResponse<Transaction>> {
    const headers = await getAuthHeaders();
    const params = new URLSearchParams();
    if (orgId) params.append('org_id', orgId);
    if (type) params.append('type', type);
    params.append('page', page.toString());
    params.append('page_size', pageSize.toString());

    const response = await fetch(
      `${API_BASE_URL}/stripe/transactions?${params.toString()}`,
      { headers }
    );

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch transactions');
    }

    return response.json();
  },
  
  /**
   * Get analytics (superadmin only)
   */
  async getAnalytics(days: number = 30): Promise<AnalyticsResponse> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/analytics?days=${days}`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch analytics');
    }
    
    return response.json();
  },
  
  // ==================== Plan Configuration Endpoints ====================
  
  /**
   * Get all plan configurations (public endpoint - authentication optional)
   */
  async getPlans(activeOnly: boolean = true): Promise<PlanConfig[]> {
    // Try to get auth headers, but don't fail if user is not authenticated
    let headers: HeadersInit = {
      'Content-Type': 'application/json',
    };
    
    try {
      const authHeaders = await getAuthHeaders();
      headers = { ...headers, ...authHeaders };
    } catch (error) {
      // User not authenticated - that's okay for this public endpoint
      console.log('No authentication available for plans endpoint, proceeding without auth');
    }
    
    const response = await fetch(`${API_BASE_URL}/plans/plans?active_only=${activeOnly}`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch plans');
    }
    
    return response.json();
  },
  
  /**
   * Get a specific plan configuration
   */
  async getPlan(planId: string): Promise<PlanConfig> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/plans/plans/${planId}`, {
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to fetch plan');
    }
    
    return response.json();
  },
  
  /**
   * Mark an invoice as paid manually (for cash payments)
   * Admin only
   */
  async markInvoicePaid(invoiceId: string): Promise<{ success: boolean; message: string }> {
    const headers = await getAuthHeaders();
    const response = await fetch(`${API_BASE_URL}/stripe/invoice/${invoiceId}/mark-paid`, {
      method: 'POST',
      headers,
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.detail || 'Failed to mark invoice as paid');
    }
    
    return response.json();
  },
  
};

export type { 
  CheckoutResponse, 
  EmbeddedCheckoutResponse,
  WalletResponse, 
  Transaction, 
  PaginatedTransactionsResponse,
  PaginatedResponse,
  ReportAccessCheck,
  AnalyticsResponse,
  PlanConfig,
  PlanFeature
};

