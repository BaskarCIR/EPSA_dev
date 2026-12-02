import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { useUser } from '@/contexts/UserContext';
import { stripeApi, WalletResponse, Transaction } from '@/lib/stripe';
import { getFirestore, doc, getDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { 
  Card, 
  CardContent, 
  CardDescription, 
  CardHeader, 
  CardTitle 
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { 
  Wallet, 
  FileText, 
  CheckCircle2, 
  XCircle, 
  Clock,
  Crown,
  Zap,
  Building2,
  ArrowUpRight,
  Download,
  Layers
} from 'lucide-react';
import { LoadingScreen } from '@/components/loading-screen';
import { PaginatedTableSkeleton } from '@/components/PaginatedTableSkeleton';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { format } from 'date-fns';
import {
  BILLING_OPTION_LABELS,
  PACK_NAMES,
  type BillingOption,
  type PackId,
} from '@/constants/layerPacks';

interface SubscriptionData {
  subscriptionId: string;
  planType: string;
  billingStatus: string;
  period: string;
  price: number;
  startDate: any;
  endDate: any;
  isAutoRenew: boolean;
}

export default function BillingPlansPage() {
  const TRANSACTIONS_PER_PAGE = 10;
  const navigate = useNavigate();
  const { user } = useAuth();
  const { user: userData } = useUser();
  const [loading, setLoading] = useState(true);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionData | null>(null);
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [transactionPage, setTransactionPage] = useState(1);
  const [totalTransactionPages, setTotalTransactionPages] = useState(0);
  const [totalTransactionRecords, setTotalTransactionRecords] = useState(0);
  const [hasNoActiveSubscription, setHasNoActiveSubscription] = useState(false);

  useEffect(() => {
    if (user && userData) {
      fetchBillingData();
    }
  }, [user, userData, transactionPage]);

  const fetchBillingData = async () => {
    const isInitialLoad = loading && transactions.length === 0 && !subscription;
    try {
      if (isInitialLoad) {
        setLoading(true);
      } else {
        setTransactionsLoading(true);
      }
      const db = getFirestore();
      
      // Get user's organization
      const userDoc = await getDoc(doc(db, 'users', user!.uid));
      const userData = userDoc.data();
      const orgId = userData?.organizationId;

      if (!orgId) {
        setLoading(false);
        return;
      }

      // Get organization and subscription
      let currentPlanType = 'none';
      const orgDoc = await getDoc(doc(db, 'organizations', orgId));
      if (orgDoc.exists()) {
        const orgData = orgDoc.data();
        
        if (orgData.subscriptionId) {
          const subDoc = await getDoc(doc(db, 'subscriptions', orgData.subscriptionId));
          if (subDoc.exists()) {
            const subData = subDoc.data();
            currentPlanType = subData.planType || 'basic';
            setHasNoActiveSubscription(false);
            // Prefer currentPeriodStart/currentPeriodEnd (no duplicate in DB); fallback to legacy startDate/endDate
            setSubscription({
              subscriptionId: subDoc.id,
              planType: currentPlanType,
              billingStatus: subData.billingStatus || 'inactive',
              period: subData.period || '',
              price: subData.price || 0,
              startDate: subData.currentPeriodStart ?? subData.startDate,
              endDate: subData.currentPeriodEnd ?? subData.endDate,
              isAutoRenew: subData.isAutoRenew ?? false,
            });
          } else {
            // Org points to a missing/archived subscription
            currentPlanType = 'none';
            setHasNoActiveSubscription(true);
            setSubscription(null);
          }
        } else {
          // No active subscription
          currentPlanType = 'none';
          setHasNoActiveSubscription(true);
          setSubscription(null);
        }
      }

      // Get wallet (for Pro/Premium/Enterprise)
      // Check if current plan is Pro, Premium or Enterprise
      const isPremiumOrEnterprisePlan = currentPlanType === 'pro' || currentPlanType === 'premium' || currentPlanType === 'enterprise';
      
      try {
        const walletData = await stripeApi.getMyWallet();
        setWallet(walletData);
        // Log wallet data for debugging
        console.log('Wallet data:', walletData);
      } catch (err: any) {
        // Wallet might not exist for Basic plan, or might need to be created
        console.log('Wallet fetch error:', err);
        if (isPremiumOrEnterprisePlan) {
          // For Premium/Enterprise, wallet should exist - log warning
          console.warn('Wallet not found for Premium/Enterprise plan. It will be created on first credit operation.');
        }
      }

      // Get transactions
      try {
        const transactionsResponse = await stripeApi.getMyTransactionsPaginated(transactionPage, TRANSACTIONS_PER_PAGE);
        const transactionsData = transactionsResponse.items || [];
        setTotalTransactionPages(transactionsResponse.pagination?.total_pages || 0);
        setTotalTransactionRecords(transactionsResponse.pagination?.total_records || 0);

        // Build project lookup so billing rows can show project name (not only project ID).
        const projectsRef = collection(db, 'projects');
        const projectsQuery = query(projectsRef, where('userId', '==', user!.uid));
        const projectsSnapshot = await getDocs(projectsQuery);
        const projectNameById = new Map<string, string>();
        projectsSnapshot.forEach((projectDoc: any) => {
          const pdata = projectDoc.data() as any;
          projectNameById.set(projectDoc.id, pdata.projectName || 'Untitled Project');
          
        });

        const enrichedTransactions = transactionsData.map((transaction) => {
          const projectId = transaction.reportId;
          const mappedProjectName = projectId ? projectNameById.get(projectId) : undefined;
          return {
            ...transaction,
            projectName: transaction.projectName || mappedProjectName || transaction.projectName,
          };
        });

        setTransactions(enrichedTransactions);
      } catch (err) {
        console.error('Error fetching transactions:', err);
      }
    } catch (error) {
      console.error('Error fetching billing data:', error);
      toast.error('Failed to load billing information');
    } finally {
      setLoading(false);
      setTransactionsLoading(false);
    }
  };

  const handleUpgradeToPro = () => {
    // Redirect to upgrade page where users can see all plans and make a choice
    navigate('/upgrade');
  };

  const handleUpgradeToPremium = () => {
    // Redirect to upgrade page where users can see all plans and make a choice
    navigate('/upgrade');
  };

  const handleEnterpriseRequest = () => {
    const userEmail = user?.email || '';
    const subject = 'Enterprise Plan Upgrade Request';
    const body = `Hello EPSA Team,

I would like to upgrade to the Enterprise plan for my organization.

Organization: ${userData?.organization?.name || 'N/A'}
Email: ${userEmail}

Please contact me to discuss custom pricing and features.

Thank you!`;
    
    window.location.href = `mailto:support@epsa.app?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const getPlanIcon = (planType: string) => {
    switch (planType) {
      case 'pro':
        return <Zap className="h-5 w-5 text-blue-500" />;
      case 'premium':
        return <Crown className="h-5 w-5 text-yellow-500" />;
      case 'enterprise':
        return <Building2 className="h-5 w-5 text-purple-500" />;
      default:
        return <Zap className="h-5 w-5 text-blue-500" />;
    }
  };

  const getPlanName = (planType: string) => {
    switch (planType) {
      case 'none':
        return 'No Active Subscription';
      case 'pro':
        return 'Pro';
      case 'premium':
        return 'Premium';
      case 'enterprise':
        return 'Enterprise';
      default:
        return 'Basic';
    }
  };

  const getPlanPrice = (planType: string) => {
    switch (planType) {
      case 'none':
        return 'Choose a plan to continue';
      case 'pro':
        return '$4,999/year';
      case 'premium':
        return '$9,999/year';
      case 'enterprise':
        return 'Custom Pricing';
      default:
        return 'Free ($999/report)';
    }
  };

  const formatDate = (date: any) => {
    if (!date) return 'N/A';
    try {
      if (date.toDate) {
        return format(date.toDate(), 'MMM dd, yyyy');
      }
      if (date instanceof Date) {
        return format(date, 'MMM dd, yyyy');
      }
      return format(new Date(date), 'MMM dd, yyyy');
    } catch {
      return 'N/A';
    }
  };

  const getTransactionTypeLabel = (type: string) => {
    switch (type) {
      case 'subscription':
        return 'Subscription';
      case 'report_purchase':
        return 'Report Purchase';
      case 'credit_topup':
        return 'Credit Top-up';
      case 'credit_deduction':
        return 'Credit Used';
      default:
        return type;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <Badge variant="default" className="bg-green-500"><CheckCircle2 className="h-3 w-3 mr-1" />Completed</Badge>;
      case 'pending':
        return <Badge variant="secondary"><Clock className="h-3 w-3 mr-1" />Pending</Badge>;
      case 'failed':
      case 'cancelled':
        return <Badge variant="destructive"><XCircle className="h-3 w-3 mr-1" />{status.charAt(0).toUpperCase() + status.slice(1)}</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getInvoiceUrl = (transaction: Transaction) => {
    // Use stored hosted invoice URL if available, otherwise construct from invoice ID
    if (transaction.stripeInvoiceUrl) {
      return transaction.stripeInvoiceUrl;
    }
    if (transaction.stripeInvoiceId) {
      // Fallback: construct URL (may not work for all invoices)
      return `https://dashboard.stripe.com/test/invoices/${transaction.stripeInvoiceId}`;
    }
    return '#';
  };

  if (loading) {
    return <LoadingScreen isLoading={true} />;
  }

  const currentPlan = subscription?.planType || 'none';
  const isPremiumOrEnterprise = currentPlan === 'pro' || currentPlan === 'premium' || currentPlan === 'enterprise';
  // Packs live on the wallet; cancelled ones stay on the doc as history.
  const ownedLayerPacks = Object.values(wallet?.layerPacks ?? {}).filter(
    (pack) => pack.status !== 'cancelled'
  );

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Billing & Plans</h1>
          <p className="text-muted-foreground mt-1">
            Manage your subscription, view billing history, and upgrade your plan
          </p>
        </div>
      </div>

      {/* Current Plan Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {getPlanIcon(currentPlan)}
              <div>
                <CardTitle>Current Plan</CardTitle>
                <CardDescription>
                  {getPlanName(currentPlan)} Plan - {getPlanPrice(currentPlan)}
                </CardDescription>
              </div>
            </div>
            <Badge variant={hasNoActiveSubscription ? 'secondary' : (subscription?.billingStatus === 'active' ? 'default' : 'secondary')}>
              {hasNoActiveSubscription ? 'no_active_subscription' : (subscription?.billingStatus || 'inactive')}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Billing Period</p>
              <p className="font-medium">{subscription?.period || (hasNoActiveSubscription ? '—' : 'Free')}</p>
            </div>
            {((subscription as any)?.currentPeriodStart ?? subscription?.startDate) && (
              <div>
                <p className="text-sm text-muted-foreground">Start Date</p>
                <p className="font-medium">{formatDate((subscription as any).currentPeriodStart ?? subscription?.startDate)}</p>
              </div>
            )}
            {((subscription as any)?.currentPeriodEnd ?? subscription?.endDate) && (
              <div>
                <p className="text-sm text-muted-foreground">End Date</p>
                <p className="font-medium">{formatDate((subscription as any).currentPeriodEnd ?? subscription?.endDate)}</p>
              </div>
            )}
            <div>
              <p className="text-sm text-muted-foreground">Auto Renew</p>
              <p className="font-medium">{subscription ? (subscription.isAutoRenew ? 'Yes' : 'No') : 'No'}</p>
            </div>
          </div>

          {hasNoActiveSubscription && (
            <div className="text-sm text-muted-foreground">
              You don't have an active subscription. Please choose a plan from the upgrade options.
            </div>
          )}

          {/* Upgrade Options */}
          <div className="pt-4 border-t space-y-2">
            <p className="text-sm font-medium">Upgrade Options</p>
            <div className="flex gap-2 flex-wrap">
              {(currentPlan === 'basic' || currentPlan === 'none') && (
                <>
                  <Button 
                    onClick={handleUpgradeToPro} 
                    className="bg-[#2DA9DE] hover:bg-[#2DA9DE]/90"
                  >
                    <ArrowUpRight className="h-4 w-4 mr-2" />
                    Upgrade to Pro
                  </Button>
                  <Button 
                    onClick={handleUpgradeToPremium} 
                    variant="outline"
                    className="border-[#2DA9DE] text-[#2DA9DE] hover:bg-[#2DA9DE] hover:text-white"
                  >
                    <ArrowUpRight className="h-4 w-4 mr-2" />
                    Upgrade to Premium
                  </Button>
                </>
              )}
              {currentPlan === 'pro' && (
                <Button 
                  onClick={handleUpgradeToPremium} 
                  className="bg-[#2DA9DE] hover:bg-[#2DA9DE]/90"
                >
                  <ArrowUpRight className="h-4 w-4 mr-2" />
                  Upgrade to Premium
                </Button>
              )}
              {currentPlan !== 'enterprise' && (
                <Button 
                  variant="outline" 
                  onClick={handleEnterpriseRequest}
                >
                  <Building2 className="h-4 w-4 mr-2" />
                  Request Enterprise Plan
                </Button>
              )}
              {currentPlan !== 'basic' && (
                <Button 
                  variant="outline" 
                  onClick={() => navigate('/upgrade')}
                >
                  View All Plans
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Wallet Balance (Premium/Enterprise only) */}
      {isPremiumOrEnterprise && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="h-5 w-5" />
                <CardTitle>Credit Balance</CardTitle>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchBillingData}
                className="text-xs"
              >
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {wallet ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div>
                    <p className="text-sm text-muted-foreground">Available Credits</p>
                    <p className="text-2xl font-bold text-[#2DA9DE]">{wallet.credits}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Total Earned</p>
                    <p className="text-lg font-medium">{wallet.totalCreditsEarned}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Total Used</p>
                    <p className="text-lg font-medium">{wallet.totalCreditsUsed}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Last Top-up</p>
                    <p className="text-sm font-medium">
                      {wallet.lastTopUp ? formatDate(new Date(wallet.lastTopUp)) : 'Never'}
                    </p>
                  </div>
                </div>
                {wallet.credits < 10 && (
                  <div className="mt-4 p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-md">
                    <p className="text-sm text-yellow-600 dark:text-yellow-400 mb-2">
                      Low credit balance. Consider topping up to continue generating reports.
                    </p>
                    <Button 
                      onClick={() => navigate('/dashboard')}
                      variant="outline"
                      size="sm"
                      className="border-[#2DA9DE] text-[#2DA9DE] hover:bg-[#2DA9DE] hover:text-white"
                    >
                      Top Up Credits
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center py-4 text-muted-foreground">
                <p>Wallet not found. It will be created when credits are first added.</p>
                <p className="text-xs mt-2">If you just subscribed, please refresh the page.</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Layer Packs — Basic plans buy map layers in packs; higher plans include them all */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5" />
              <CardTitle>Layer Packs</CardTitle>
            </div>
            {!isPremiumOrEnterprise && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/layer-packs')}
                className="text-xs"
              >
                Browse packs
              </Button>
            )}
          </div>
          <CardDescription>
            {isPremiumOrEnterprise
              ? `Your ${currentPlan} plan includes every map layer — no packs needed.`
              : 'Map layers added to your Basic plan.'}
          </CardDescription>
        </CardHeader>
        {!isPremiumOrEnterprise && (
          <CardContent>
            {ownedLayerPacks.length > 0 ? (
              <div className="space-y-2">
                {ownedLayerPacks.map((pack) => (
                  <div
                    key={pack.packId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {PACK_NAMES[pack.packId as PackId] ?? pack.packId}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {BILLING_OPTION_LABELS[pack.billingOption as BillingOption] ??
                          pack.billingOption}
                        {pack.currentPeriodStart && (
                          <>
                            {' · '}
                            Started {formatDate(new Date(pack.currentPeriodStart))}
                          </>
                        )}
                        {pack.currentPeriodEnd && (
                          <>
                            {' · '}
                            {pack.cancelAtPeriodEnd ? 'Ends' : 'Renews'}{' '}
                            {formatDate(new Date(pack.currentPeriodEnd))}
                          </>
                        )}
                      </p>
                    </div>
                    <Badge variant={pack.status === 'active' ? 'default' : 'destructive'}>
                      {pack.status === 'past_due' ? 'Payment due' : pack.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-4 text-center text-muted-foreground">
                <p className="text-sm">No layer packs yet.</p>
                <p className="mt-1 text-xs">
                  Basic plans include States, Counties and Parcels. Add a pack for the rest.
                </p>
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/* Transaction History */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            <CardTitle>Transaction History</CardTitle>
          </div>
          <CardDescription>
            View all your payment and credit transactions
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Credits</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Invoice</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transactionsLoading ? (
                    <PaginatedTableSkeleton rows={TRANSACTIONS_PER_PAGE} columns={7} />
                  ) : transactions.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                        <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                        <p>No transactions found</p>
                      </TableCell>
                    </TableRow>
                  ) : (
                  transactions.map((transaction) => (
                    <TableRow key={transaction.transactionId}>
                      <TableCell className="text-sm">
                        {formatDate(new Date(transaction.createdAt))}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {getTransactionTypeLabel(transaction.type)}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-xs truncate">
                        {transaction.description}
                        {transaction.projectName && (
                          <span className="text-muted-foreground block text-xs">
                            {transaction.projectName}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {transaction.amount > 0 ? `$${transaction.amount.toLocaleString()}` : '-'}
                      </TableCell>
                      <TableCell>
                        {transaction.credits !== 0 ? (
                          <span className={transaction.credits > 0 ? 'text-green-500' : 'text-red-500'}>
                            {transaction.credits > 0 ? '+' : ''}{transaction.credits}
                          </span>
                        ) : '-'}
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(transaction.status)}
                      </TableCell>
                      <TableCell>
                        {transaction.stripeInvoiceId || transaction.stripeInvoiceUrl ? (
                          <a
                            href={getInvoiceUrl(transaction)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#2DA9DE] hover:underline flex items-center gap-1"
                          >
                            <Download className="h-3 w-3" />
                            View
                          </a>
                        ) : (
                          '-'
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                  )}
                </TableBody>
              </Table>
              <div className="mt-4 flex items-center justify-end gap-2">
                {transactionsLoading ? (
                  <span className="text-sm text-muted-foreground flex items-center gap-2 mr-auto">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading transactions…
                  </span>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={transactionsLoading || transactionPage <= 1}
                  onClick={() => setTransactionPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {totalTransactionPages === 0 ? 0 : transactionPage} of {totalTransactionPages}
                </span>
                <span className="text-sm text-muted-foreground">Total: {totalTransactionRecords}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={transactionsLoading || transactionPage >= totalTransactionPages || totalTransactionPages === 0}
                  onClick={() => setTransactionPage((p) => Math.min(totalTransactionPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
        </CardContent>
      </Card>
    </div>
  );
}

