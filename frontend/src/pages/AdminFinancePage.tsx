import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { PaginatedTableSkeleton } from '@/components/PaginatedTableSkeleton';
import { Loader2 } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  DollarSign,
  CreditCard,
  Coins,
  TrendingUp,
  Search,
  Plus,
  RefreshCw,
  Ban,
  MoreHorizontal,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { stripeApi, type Transaction, type WalletResponse, type AnalyticsResponse } from '@/lib/stripe';
import {
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

// Types
interface Subscription {
  subscriptionId: string;
  organizationId: string;
  organizationName: string;
  planType: string;
  billingStatus: string;
  price: number;
  totalReportLimit: number;
  usedReportLimit: number;
  creditsRemaining: number;
  memberLimit: number;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  stripeSubscriptionId: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

interface WalletWithOrg extends WalletResponse {
  organizationName: string;
}

export default function AdminFinancePage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tabLoading, setTabLoading] = useState({
    subscriptions: false,
    wallets: false,
    transactions: false,
  });
  
  // Data states
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [wallets, setWallets] = useState<WalletWithOrg[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  
  // Filter states
  const [subscriptionFilter, setSubscriptionFilter] = useState('all');
  const [transactionFilter, setTransactionFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [subscriptionPage, setSubscriptionPage] = useState(1);
  const [subscriptionPageSize, setSubscriptionPageSize] = useState(10);
  const [selectedSubscription, setSelectedSubscription] = useState<Subscription | null>(null);
  const [walletPage, setWalletPage] = useState(1);
  const [walletPageSize, setWalletPageSize] = useState(10);
  const [walletTotalPages, setWalletTotalPages] = useState(1);
  const [walletTotal, setWalletTotal] = useState(0);
  const [selectedWallet, setSelectedWallet] = useState<WalletWithOrg | null>(null);
  const [transactionPage, setTransactionPage] = useState(1);
  const [transactionPageSize, setTransactionPageSize] = useState(10);
  const [transactionTotalPages, setTransactionTotalPages] = useState(1);
  const [transactionTotal, setTransactionTotal] = useState(0);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  
  // Modal states
  const [addCreditsModal, setAddCreditsModal] = useState<{ open: boolean; orgId: string; orgName: string } | null>(null);
  const [creditsToAdd, setCreditsToAdd] = useState(10);
  const [creditsReason, setCreditsReason] = useState('');

  // Track which data has been loaded
  const [dataLoaded, setDataLoaded] = useState({
    overview: false,
    subscriptions: false,
    wallets: false,
    transactions: false,
  });

  useEffect(() => {
    // Only load overview data initially
    fetchOverviewData();
  }, []);

  // Load data when tab changes
  useEffect(() => {
    if (activeTab === 'subscriptions' && !dataLoaded.subscriptions) {
      fetchSubscriptions();
    } else if (activeTab === 'wallets' && !dataLoaded.wallets) {
      fetchWallets(1, walletPageSize);
    } else if (activeTab === 'transactions' && !dataLoaded.transactions) {
      fetchTransactions(1, transactionPageSize, transactionFilter);
    }
  }, [activeTab, dataLoaded]);

  const fetchOverviewData = async () => {
    setLoading(true);
    try {
      // Only fetch analytics for overview - this is the most important data
      const analyticsData = await stripeApi.getAnalytics();
      setAnalytics(analyticsData);
      setDataLoaded(prev => ({ ...prev, overview: true }));
    } catch (error) {
      console.error('Error fetching overview data:', error);
      toast.error('Failed to load finance data');
    } finally {
      setLoading(false);
    }
  };

  const fetchSubscriptions = async () => {
    setTabLoading(prev => ({ ...prev, subscriptions: true }));
    try {
      const subsData = await stripeApi.listSubscriptions();
      setSubscriptions(subsData);
      setDataLoaded(prev => ({ ...prev, subscriptions: true }));
    } catch (error) {
      console.error('Error fetching subscriptions:', error);
      toast.error('Failed to load subscriptions');
    } finally {
      setTabLoading(prev => ({ ...prev, subscriptions: false }));
    }
  };

  const fetchWallets = async (page: number = walletPage, pageSize: number = walletPageSize) => {
    setTabLoading(prev => ({ ...prev, wallets: true }));
    try {
      const walletsData = await stripeApi.listWalletsPaginated(page, pageSize);
      setWallets(walletsData.items as WalletWithOrg[]);
      setWalletPage(walletsData.page);
      setWalletPageSize(walletsData.page_size);
      setWalletTotalPages(walletsData.total_pages);
      setWalletTotal(walletsData.total);
      setDataLoaded(prev => ({ ...prev, wallets: true }));
    } catch (error) {
      console.error('Error fetching wallets:', error);
      toast.error('Failed to load wallets');
    } finally {
      setTabLoading(prev => ({ ...prev, wallets: false }));
    }
  };

  const fetchTransactions = async (
    page: number = transactionPage,
    pageSize: number = transactionPageSize,
    type: string = transactionFilter
  ) => {
    setTabLoading(prev => ({ ...prev, transactions: true }));
    try {
      const transData = await stripeApi.listTransactionsPaginated(
        page,
        pageSize,
        undefined,
        type === 'all' ? undefined : type
      );
      setTransactions(transData.items);
      setTransactionPage(transData.page);
      setTransactionPageSize(transData.page_size);
      setTransactionTotalPages(transData.total_pages);
      setTransactionTotal(transData.total);
      setDataLoaded(prev => ({ ...prev, transactions: true }));
    } catch (error) {
      console.error('Error fetching transactions:', error);
      toast.error('Failed to load transactions');
    } finally {
      setTabLoading(prev => ({ ...prev, transactions: false }));
    }
  };

  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [analyticsData, subsData, walletsData, transData] = await Promise.all([
        stripeApi.getAnalytics(),
        stripeApi.listSubscriptions(),
        stripeApi.listWalletsPaginated(1, walletPageSize),
        stripeApi.listTransactionsPaginated(1, transactionPageSize, undefined, transactionFilter === 'all' ? undefined : transactionFilter),
      ]);
      
      setAnalytics(analyticsData);
      setSubscriptions(subsData);
      setWallets(walletsData.items as WalletWithOrg[]);
      setWalletPage(walletsData.page);
      setWalletPageSize(walletsData.page_size);
      setWalletTotalPages(walletsData.total_pages);
      setWalletTotal(walletsData.total);
      setTransactions(transData.items);
      setTransactionPage(transData.page);
      setTransactionPageSize(transData.page_size);
      setTransactionTotalPages(transData.total_pages);
      setTransactionTotal(transData.total);
      setDataLoaded({
        overview: true,
        subscriptions: true,
        wallets: true,
        transactions: true,
      });
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to load finance data');
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchAllData();
    setRefreshing(false);
    toast.success('Data refreshed');
  };

  const handleAddCredits = async () => {
    if (!addCreditsModal) return;
    
    try {
      await stripeApi.addCredits(addCreditsModal.orgId, creditsToAdd, creditsReason || 'Manual adjustment');
      toast.success(`Added ${creditsToAdd} credits to ${addCreditsModal.orgName}`);
      setAddCreditsModal(null);
      setCreditsToAdd(10);
      setCreditsReason('');
      fetchAllData();
    } catch (error) {
      toast.error('Failed to add credits');
    }
  };

  const handleCancelSubscription = async (subscriptionId: string) => {
    if (!confirm('Are you sure you want to cancel this subscription?')) return;
    
    try {
      await stripeApi.cancelSubscription(subscriptionId, false);
      toast.success('Subscription will be cancelled at period end');
      fetchAllData();
    } catch (error) {
      toast.error('Failed to cancel subscription');
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount);
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleDateString();
  };

  const getPlanBadgeVariant = (planType: string) => {
    switch (planType.toLowerCase()) {
      case 'pro': return 'default';
      case 'premium': return 'default';
      case 'enterprise': return 'secondary';
      case 'trial': return 'outline';
      default: return 'outline';
    }
  };

  const formatPlanType = (planType: string) => {
    const normalizedPlan = planType.toLowerCase();
    switch (normalizedPlan) {
      case 'pro':
        return 'PRO';
      case 'premium':
        return 'PREMIUM';
      case 'enterprise':
        return 'ENTERPRISE';
      case 'trial':
        return 'TRIAL';
      case 'basic':
      default:
        return 'BASIC';
    }
  };

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'active': return 'default';
      case 'completed': return 'default';
      case 'past_due': return 'destructive';
      case 'cancelled': return 'secondary';
      case 'pending': return 'outline';
      default: return 'outline';
    }
  };

  const getTransactionTypeBadge = (type: string) => {
    switch (type) {
      case 'subscription': return { label: 'Subscription', color: 'bg-purple-500/20 text-purple-500' };
      case 'report_purchase': return { label: 'Report', color: 'bg-blue-500/20 text-blue-500' };
      case 'credit_topup': return { label: 'Top-up', color: 'bg-green-500/20 text-green-500' };
      case 'credit_deduction': return { label: 'Usage', color: 'bg-orange-500/20 text-orange-500' };
      case 'manual_adjustment': return { label: 'Adjustment', color: 'bg-gray-500/20 text-gray-500' };
      default: return { label: type, color: 'bg-gray-500/20 text-gray-500' };
    }
  };

  const getDateValue = (dateString?: string | null) => {
    if (!dateString) return 0;
    const value = new Date(dateString).getTime();
    return Number.isNaN(value) ? 0 : value;
  };

  // Filter functions
  const filteredSubscriptions = subscriptions.filter(sub => {
    const normalizedPlan = sub.planType.toLowerCase();
    if (subscriptionFilter !== 'all' && normalizedPlan !== subscriptionFilter) return false;
    if (searchTerm && !sub.organizationName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });
  const sortedSubscriptions = [...filteredSubscriptions].sort(
    (a, b) => getDateValue(b.updatedAt || b.createdAt) - getDateValue(a.updatedAt || a.createdAt)
  );
  const totalSubscriptionPages = Math.max(1, Math.ceil(sortedSubscriptions.length / subscriptionPageSize));
  const paginatedSubscriptions = sortedSubscriptions.slice(
    (subscriptionPage - 1) * subscriptionPageSize,
    subscriptionPage * subscriptionPageSize
  );

  const filteredTransactions = transactions;

  useEffect(() => {
    setSubscriptionPage(1);
  }, [searchTerm, subscriptionFilter, subscriptionPageSize]);

  useEffect(() => {
    if (subscriptionPage > totalSubscriptionPages) {
      setSubscriptionPage(totalSubscriptionPages);
    }
  }, [subscriptionPage, totalSubscriptionPages]);

  useEffect(() => {
    if (activeTab === 'wallets' && dataLoaded.wallets) {
      fetchWallets(walletPage, walletPageSize);
    }
  }, [walletPage, walletPageSize]);

  useEffect(() => {
    if (activeTab === 'transactions' && dataLoaded.transactions) {
      fetchTransactions(transactionPage, transactionPageSize, transactionFilter);
    }
  }, [transactionPage, transactionPageSize]);

  useEffect(() => {
    setTransactionPage(1);
    if (activeTab === 'transactions' && dataLoaded.transactions) {
      fetchTransactions(1, transactionPageSize, transactionFilter);
    }
  }, [transactionFilter]);

  // Chart data
  const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff7300'];

  const revenueByTypeData = analytics ? [
    { name: 'Subscriptions', value: analytics.revenue_summary.revenue.subscription },
    { name: 'Reports', value: analytics.revenue_summary.revenue.report_purchases },
    { name: 'Top-ups', value: analytics.revenue_summary.revenue.credit_topups },
  ].filter(d => d.value > 0) : [];
  const revenueGrowthPercent = analytics?.growth?.revenue_growth_percent || 0;
  const subscriptionHealth = analytics?.subscription_health;
  const topOrganizations = analytics?.top_organizations || [];

  if (loading) {
    return (
      <div className="p-8 space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <div className="p-8 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Finance Dashboard</h1>
          <p className="text-muted-foreground">Manage subscriptions, payments, and credits</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Monthly Revenue</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(analytics?.mrr.mrr || 0)}
            </div>
            <p className="text-xs text-muted-foreground">
              ARR: {formatCurrency(analytics?.mrr.arr || 0)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Subscriptions</CardTitle>
            <CreditCard className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {analytics?.mrr.subscriptions.total || 0}
            </div>
            <p className="text-xs text-muted-foreground">
              Pro: {analytics?.mrr.subscriptions.pro || 0} | Premium: {analytics?.mrr.subscriptions.premium || 0} | Enterprise: {analytics?.mrr.subscriptions.enterprise || 0}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Credits Outstanding</CardTitle>
            <Coins className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {wallets.reduce((sum, w) => sum + w.credits, 0).toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground">
              Across {wallets.length} organizations
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">30-Day Revenue</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(analytics?.revenue_summary.revenue.total || 0)}
            </div>
            <p className="text-xs text-muted-foreground">
              {analytics?.revenue_summary.transaction_count || 0} transactions
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
          <TabsTrigger value="wallets">Wallets</TabsTrigger>
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Revenue by Type Pie Chart */}
            <Card>
              <CardHeader>
                <CardTitle>Revenue by Type (30 Days)</CardTitle>
              </CardHeader>
              <CardContent>
                {revenueByTypeData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={300}>
                    <PieChart>
                      <Pie
                        data={revenueByTypeData}
                        cx="50%"
                        cy="50%"
                        labelLine={false}
                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                        outerRadius={100}
                        fill="#8884d8"
                        dataKey="value"
                      >
                        {revenueByTypeData.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value) => formatCurrency(value as number)} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[300px] flex items-center justify-center text-muted-foreground">
                    No revenue data available
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Credits Summary */}
            <Card>
              <CardHeader>
                <CardTitle>Credits Summary (30 Days)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between p-4 rounded-lg bg-green-500/10">
                  <div>
                    <p className="text-sm text-muted-foreground">Credits Added</p>
                    <p className="text-2xl font-bold text-green-600">
                      +{analytics?.revenue_summary.credits.added.toLocaleString() || 0}
                    </p>
                  </div>
                  <Plus className="h-8 w-8 text-green-500" />
                </div>
                <div className="flex items-center justify-between p-4 rounded-lg bg-orange-500/10">
                  <div>
                    <p className="text-sm text-muted-foreground">Credits Used</p>
                    <p className="text-2xl font-bold text-orange-600">
                      -{analytics?.revenue_summary.credits.used.toLocaleString() || 0}
                    </p>
                  </div>
                  <Coins className="h-8 w-8 text-orange-500" />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Revenue Growth</CardTitle>
              </CardHeader>
              <CardContent>
                <div className={`text-2xl font-bold ${revenueGrowthPercent >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {revenueGrowthPercent >= 0 ? '+' : ''}{revenueGrowthPercent.toFixed(2)}%
                </div>
                <p className="text-xs text-muted-foreground">vs previous period</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Subscription Health</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>Active: <span className="font-semibold">{subscriptionHealth?.active_subscriptions || 0}</span></p>
                <p>Ending in 30d: <span className="font-semibold">{subscriptionHealth?.ending_in_30_days_count || 0}</span></p>
                <p>Churn Rate: <span className="font-semibold">{(subscriptionHealth?.churn_rate_percent || 0).toFixed(2)}%</span></p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Top Organizations (Revenue)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1">
                {topOrganizations.length > 0 ? (
                  topOrganizations.slice(0, 3).map((org) => (
                    <div key={org.organizationId} className="flex items-center justify-between text-sm">
                      <span className="truncate pr-2">{org.organizationName}</span>
                      <span className="font-semibold">{formatCurrency(org.revenue)}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No organization revenue data</p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Subscriptions Tab */}
        <TabsContent value="subscriptions" className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="relative flex-1 max-w-sm">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search organizations..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-9"
                  />
                </div>
                <Select value={subscriptionFilter} onValueChange={setSubscriptionFilter}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Plans</SelectItem>
                    <SelectItem value="basic">Basic</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="premium">Premium</SelectItem>
                    <SelectItem value="enterprise">Enterprise</SelectItem>
                    <SelectItem value="trial">Trial</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={String(subscriptionPageSize)}
                  onValueChange={(value) => setSubscriptionPageSize(parseInt(value, 10))}
                >
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10 / page</SelectItem>
                    <SelectItem value="20">20 / page</SelectItem>
                    <SelectItem value="50">50 / page</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Organization</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Price</TableHead>
                      <TableHead>Credits</TableHead>
                      <TableHead>Renewal</TableHead>
                      <TableHead>Last Update</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabLoading.subscriptions ? (
                      <PaginatedTableSkeleton rows={subscriptionPageSize} columns={8} />
                    ) : paginatedSubscriptions.map((sub) => (
                  <TableRow
                    key={sub.subscriptionId}
                    className="cursor-pointer"
                    onClick={() => setSelectedSubscription(sub)}
                  >
                    <TableCell className="font-medium">{sub.organizationName}</TableCell>
                    <TableCell>
                      <Badge variant={getPlanBadgeVariant(sub.planType)}>
                        {formatPlanType(sub.planType)}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={getStatusBadgeVariant(sub.billingStatus)}>
                        {sub.billingStatus}
                      </Badge>
                    </TableCell>
                    <TableCell>{formatCurrency(sub.price / 100)}/yr</TableCell>
                    <TableCell>{sub.creditsRemaining}</TableCell>
                    <TableCell>{formatDate(sub.currentPeriodEnd)}</TableCell>
                    <TableCell>{formatDate(sub.updatedAt || sub.createdAt)}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem onClick={() => setSelectedSubscription(sub)}>
                            View Full Details
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSelectedSubscription(sub);
                              toast.info('Modify workflow can be added here');
                            }}
                          >
                            Modify Subscription
                          </DropdownMenuItem>
                          {sub.stripeSubscriptionId && sub.billingStatus === 'active' && !sub.cancelAtPeriodEnd && (
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => handleCancelSubscription(sub.subscriptionId)}
                            >
                              <Ban className="h-4 w-4" />
                              Cancel Subscription
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
                {!tabLoading.subscriptions && paginatedSubscriptions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      No subscriptions found
                    </TableCell>
                  </TableRow>
                )}
                  </TableBody>
                </Table>
              </Card>
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>
                  Showing {sortedSubscriptions.length === 0 ? 0 : (subscriptionPage - 1) * subscriptionPageSize + 1}
                  -{Math.min(subscriptionPage * subscriptionPageSize, sortedSubscriptions.length)} of {sortedSubscriptions.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSubscriptionPage((prev) => Math.max(1, prev - 1))}
                    disabled={tabLoading.subscriptions || subscriptionPage <= 1}
                  >
                    Previous
                  </Button>
                  <span className="px-2 flex items-center gap-2">
                    {tabLoading.subscriptions ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Page {subscriptionPage} of {totalSubscriptionPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSubscriptionPage((prev) => Math.min(totalSubscriptionPages, prev + 1))}
                    disabled={tabLoading.subscriptions || subscriptionPage >= totalSubscriptionPages}
                  >
                    Next
                  </Button>
                </div>
              </div>
        </TabsContent>

        {/* Wallets Tab */}
        <TabsContent value="wallets" className="space-y-4">
              <div className="flex items-center justify-end gap-2">
                <Select value={String(walletPageSize)} onValueChange={(value) => setWalletPageSize(parseInt(value, 10))}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10 / page</SelectItem>
                    <SelectItem value="20">20 / page</SelectItem>
                    <SelectItem value="50">50 / page</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Organization</TableHead>
                      <TableHead>Current Balance</TableHead>
                      <TableHead>Total Earned</TableHead>
                      <TableHead>Total Used</TableHead>
                      <TableHead>Last Top-up</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabLoading.wallets ? (
                      <PaginatedTableSkeleton rows={walletPageSize} columns={6} />
                    ) : wallets.map((wallet) => (
                    <TableRow key={wallet.walletId} className="cursor-pointer" onClick={() => setSelectedWallet(wallet)}>
                      <TableCell className="font-medium">{wallet.organizationName}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-lg">
                          {wallet.credits}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-green-600">+{wallet.totalCreditsEarned}</TableCell>
                      <TableCell className="text-orange-600">-{wallet.totalCreditsUsed}</TableCell>
                      <TableCell>{formatDate(wallet.lastTopUp)}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" onClick={(e) => e.stopPropagation()}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                            <DropdownMenuItem onClick={() => setSelectedWallet(wallet)}>View Details</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setAddCreditsModal({
                              open: true,
                              orgId: wallet.organizationId,
                              orgName: wallet.organizationName,
                            })}>
                              Add Credits
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                    ))}
                    {!tabLoading.wallets && wallets.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                          No wallets found
                        </TableCell>
                      </TableRow>
                    )}
                </TableBody>
              </Table>
            </Card>
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                Showing {walletTotal === 0 ? 0 : (walletPage - 1) * walletPageSize + 1}
                -{Math.min(walletPage * walletPageSize, walletTotal)} of {walletTotal}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setWalletPage((p) => Math.max(1, p - 1))} disabled={tabLoading.wallets || walletPage <= 1}>
                  Previous
                </Button>
                <span className="px-2 flex items-center gap-2">
                  {tabLoading.wallets ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Page {walletPage} of {walletTotalPages}
                </span>
                <Button variant="outline" size="sm" onClick={() => setWalletPage((p) => Math.min(walletTotalPages, p + 1))} disabled={tabLoading.wallets || walletPage >= walletTotalPages}>
                  Next
                </Button>
              </div>
            </div>
        </TabsContent>

        {/* Transactions Tab */}
        <TabsContent value="transactions" className="space-y-4">
              <div className="flex items-center justify-between">
                <Select value={transactionFilter} onValueChange={setTransactionFilter}>
                  <SelectTrigger className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Transactions</SelectItem>
                    <SelectItem value="subscription">Subscriptions</SelectItem>
                    <SelectItem value="report_purchase">Report Purchases</SelectItem>
                    <SelectItem value="credit_topup">Credit Top-ups</SelectItem>
                    <SelectItem value="credit_deduction">Credit Usage</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={String(transactionPageSize)} onValueChange={(value) => setTransactionPageSize(parseInt(value, 10))}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10 / page</SelectItem>
                    <SelectItem value="20">20 / page</SelectItem>
                    <SelectItem value="50">50 / page</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <Card>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Organization</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Credits</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabLoading.transactions ? (
                      <PaginatedTableSkeleton rows={transactionPageSize} columns={8} />
                    ) : filteredTransactions.map((t) => {
                  const typeBadge = getTransactionTypeBadge(t.type);
                  return (
                    <TableRow key={t.transactionId} className="cursor-pointer" onClick={() => setSelectedTransaction(t)}>
                      <TableCell>{formatDate(t.createdAt)}</TableCell>
                      <TableCell className="font-medium">{t.organizationName || '-'}</TableCell>
                      <TableCell>
                        <span className={`px-2 py-1 rounded text-xs font-medium ${typeBadge.color}`}>
                          {typeBadge.label}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-xs truncate">{t.description}</TableCell>
                      <TableCell>
                        {t.amount > 0 ? formatCurrency(t.amount) : '-'}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        {t.stripeInvoiceUrl ? (
                          <a
                            href={t.stripeInvoiceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-500 hover:underline text-xs"
                          >
                            Download
                          </a>
                        ) : (
                          <span className="text-muted-foreground text-xs">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {t.credits !== 0 && (
                          <span className={t.credits > 0 ? 'text-green-600' : 'text-orange-600'}>
                            {t.credits > 0 ? '+' : ''}{t.credits}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={getStatusBadgeVariant(t.status)}>
                          {t.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!tabLoading.transactions && filteredTransactions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      No transactions found
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
              </Card>
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>
                  Showing {transactionTotal === 0 ? 0 : (transactionPage - 1) * transactionPageSize + 1}
                  -{Math.min(transactionPage * transactionPageSize, transactionTotal)} of {transactionTotal}
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => setTransactionPage((p) => Math.max(1, p - 1))} disabled={tabLoading.transactions || transactionPage <= 1}>
                    Previous
                  </Button>
                  <span className="px-2 flex items-center gap-2">
                    {tabLoading.transactions ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Page {transactionPage} of {transactionTotalPages}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setTransactionPage((p) => Math.min(transactionTotalPages, p + 1))} disabled={tabLoading.transactions || transactionPage >= transactionTotalPages}>
                    Next
                  </Button>
                </div>
              </div>
        </TabsContent>
      </Tabs>

      <Dialog open={!!selectedSubscription} onOpenChange={(open) => !open && setSelectedSubscription(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Subscription Details</DialogTitle>
            <DialogDescription>
              Full details for {selectedSubscription?.organizationName}
            </DialogDescription>
          </DialogHeader>
          {selectedSubscription && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2 text-sm">
              <div><span className="text-muted-foreground">Organization:</span> {selectedSubscription.organizationName}</div>
              <div><span className="text-muted-foreground">Organization ID:</span> {selectedSubscription.organizationId}</div>
              <div><span className="text-muted-foreground">Subscription ID:</span> {selectedSubscription.subscriptionId}</div>
              <div><span className="text-muted-foreground">Plan:</span> {formatPlanType(selectedSubscription.planType)}</div>
              <div><span className="text-muted-foreground">Status:</span> {selectedSubscription.billingStatus}</div>
              <div><span className="text-muted-foreground">Price:</span> {formatCurrency(selectedSubscription.price / 100)}/yr</div>
              <div><span className="text-muted-foreground">Credits Remaining:</span> {selectedSubscription.creditsRemaining}</div>
              <div><span className="text-muted-foreground">Report Limit:</span> {selectedSubscription.totalReportLimit}</div>
              <div><span className="text-muted-foreground">Reports Used:</span> {selectedSubscription.usedReportLimit}</div>
              <div><span className="text-muted-foreground">Member Limit:</span> {selectedSubscription.memberLimit}</div>
              <div><span className="text-muted-foreground">Renewal Date:</span> {formatDate(selectedSubscription.currentPeriodEnd)}</div>
              <div><span className="text-muted-foreground">Last Update:</span> {formatDate(selectedSubscription.updatedAt || selectedSubscription.createdAt)}</div>
              <div className="md:col-span-2"><span className="text-muted-foreground">Stripe Subscription ID:</span> {selectedSubscription.stripeSubscriptionId || '-'}</div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                toast.info('Modify workflow can be added here');
              }}
            >
              Modify
            </Button>
            {selectedSubscription?.stripeSubscriptionId && selectedSubscription.billingStatus === 'active' && !selectedSubscription.cancelAtPeriodEnd && (
              <Button
                variant="destructive"
                onClick={() => {
                  handleCancelSubscription(selectedSubscription.subscriptionId);
                  setSelectedSubscription(null);
                }}
              >
                Cancel Subscription
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedWallet} onOpenChange={(open) => !open && setSelectedWallet(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Wallet Details</DialogTitle>
            <DialogDescription>
              Full wallet information for {selectedWallet?.organizationName}
            </DialogDescription>
          </DialogHeader>
          {selectedWallet && (
            <div className="grid grid-cols-1 gap-2 text-sm py-2">
              <div><span className="text-muted-foreground">Organization:</span> {selectedWallet.organizationName}</div>
              <div><span className="text-muted-foreground">Organization ID:</span> {selectedWallet.organizationId}</div>
              <div><span className="text-muted-foreground">Current Credits:</span> {selectedWallet.credits}</div>
              <div><span className="text-muted-foreground">Total Earned:</span> {selectedWallet.totalCreditsEarned}</div>
              <div><span className="text-muted-foreground">Total Used:</span> {selectedWallet.totalCreditsUsed}</div>
              <div><span className="text-muted-foreground">Last Top-up:</span> {formatDate(selectedWallet.lastTopUp)}</div>
            </div>
          )}
          <DialogFooter>
            <Button
              onClick={() => {
                if (!selectedWallet) return;
                setAddCreditsModal({
                  open: true,
                  orgId: selectedWallet.organizationId,
                  orgName: selectedWallet.organizationName,
                });
                setSelectedWallet(null);
              }}
            >
              Add Credits
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selectedTransaction} onOpenChange={(open) => !open && setSelectedTransaction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transaction Details</DialogTitle>
            <DialogDescription>
              Full transaction details
            </DialogDescription>
          </DialogHeader>
          {selectedTransaction && (
            <div className="grid grid-cols-1 gap-2 text-sm py-2">
              <div><span className="text-muted-foreground">Transaction ID:</span> {selectedTransaction.transactionId}</div>
              <div><span className="text-muted-foreground">Organization:</span> {selectedTransaction.organizationName || '-'}</div>
              <div><span className="text-muted-foreground">Type:</span> {selectedTransaction.type}</div>
              <div><span className="text-muted-foreground">Status:</span> {selectedTransaction.status}</div>
              <div><span className="text-muted-foreground">Amount:</span> {selectedTransaction.amount > 0 ? formatCurrency(selectedTransaction.amount) : '-'}</div>
              <div><span className="text-muted-foreground">Credits:</span> {selectedTransaction.credits}</div>
              <div><span className="text-muted-foreground">Date:</span> {formatDate(selectedTransaction.createdAt)}</div>
              <div><span className="text-muted-foreground">Description:</span> {selectedTransaction.description}</div>
              <div>
                <span className="text-muted-foreground">Invoice:</span>{' '}
                {selectedTransaction.stripeInvoiceUrl ? (
                  <a
                    href={selectedTransaction.stripeInvoiceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-500 hover:underline"
                  >
                    Download Invoice
                  </a>
                ) : '-'}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Credits Modal */}
      <Dialog open={!!addCreditsModal} onOpenChange={() => setAddCreditsModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Credits</DialogTitle>
            <DialogDescription>
              Add credits to {addCreditsModal?.orgName}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Number of Credits</Label>
              <Input
                type="number"
                value={creditsToAdd}
                onChange={(e) => setCreditsToAdd(parseInt(e.target.value) || 0)}
                min={1}
              />
            </div>
            <div className="space-y-2">
              <Label>Reason (Optional)</Label>
              <Textarea
                value={creditsReason}
                onChange={(e) => setCreditsReason(e.target.value)}
                placeholder="e.g., Compensation for service issue"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddCreditsModal(null)}>
              Cancel
            </Button>
            <Button onClick={handleAddCredits}>
              Add {creditsToAdd} Credits
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

