import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { 
  ArrowLeft, 
  Building2, 
  Users, 
  CreditCard, 
  Mail, 
  Phone, 
  MapPin,
  Calendar,
  Edit2,
  UserPlus,
  Trash2,
  FileText,
  RefreshCcw,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Coins
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { 
  getFirestore, 
  doc, 
  getDoc, 
  collection, 
  getDocs, 
  query, 
  where, 
  updateDoc, 
  Timestamp,
  addDoc
} from "firebase/firestore";
import { listUsers } from "@/services/userDirectory";
import { toast } from "sonner";
import { stripeApi, WalletResponse, type Transaction } from '@/lib/stripe';
import { EditOrganizationDialog } from '@/components/EditOrganizationDialog';
import { EditSubscriptionDialog } from '@/components/EditSubscriptionDialog';
import { StripeInvoiceLinkCell } from '@/components/StripeInvoiceLinkCell';

interface Organization {
  id: string;
  name: string;
  isActive: boolean;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  orgAdmins: string[];
  subscriptionId?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

interface Subscription {
  id: string;
  subscriptionId?: string;
  planType: string;
  billingStatus: string;
  isAutoRenew: boolean;
  isTrial: boolean;
  memberLimit: number;
  period: string;
  price: number;
  customPrice?: number;
  customCredits?: number;
  totalReportLimit: number;
  usedReportLimit?: number;
  startDate: Timestamp | string;
  endDate: Timestamp | string;
  currentPeriodStart?: Timestamp | string;
  currentPeriodEnd?: Timestamp | string;
  stripeSubscriptionId?: string;
  stripeCustomerId?: string;
}

interface Member {
  id: string;
  odcId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  isAdmin: boolean;
}

interface Report {
  id: string;
  projectName: string;
  projectNo: string;
  status: string;
  lastFileGeneratedAt?: Timestamp;
  userEmail: string;
}

export default function AdminOrganizationViewPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [wallet, setWallet] = useState<WalletResponse | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [activeTab, setActiveTab] = useState("details");
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionFilter, setTransactionFilter] = useState("all");
  const [transactionPage, setTransactionPage] = useState(1);
  const [transactionPageSize, setTransactionPageSize] = useState(10);
  const [transactionTotalPages, setTransactionTotalPages] = useState(1);
  const [transactionTotal, setTransactionTotal] = useState(0);

  // Dialog states
  const [editOrgDialogOpen, setEditOrgDialogOpen] = useState(false);
  const [editSubDialogOpen, setEditSubDialogOpen] = useState(false);
  const [addMemberDialogOpen, setAddMemberDialogOpen] = useState(false);
  const [removeMemberDialog, setRemoveMemberDialog] = useState<{ open: boolean; member: Member | null }>({ open: false, member: null });

  // Edit form states
  const [orgForm, setOrgForm] = useState<Partial<Organization>>({});
  const [subForm, setSubForm] = useState<any>({});
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<Member[]>([]);
  const [searchingMembers, setSearchingMembers] = useState(false);

  const [saving, setSaving] = useState(false);

  const fetchOrganization = useCallback(async () => {
    if (!orgId) return;

    setLoading(true);
    try {
      const db = getFirestore();
      
      // Fetch organization
      const orgDoc = await getDoc(doc(db, 'organizations', orgId));
      if (!orgDoc.exists()) {
        toast.error("Organization not found");
        navigate('/admin/organizations');
        return;
      }

      const orgData = { id: orgDoc.id, ...orgDoc.data() } as Organization;
      setOrganization(orgData);
      setOrgForm(orgData);

      // Subscription (direct doc read), wallet API, members, and reports are independent — load in parallel
      const reportsQuery = query(
        collection(db, 'reports'),
        where('organizationId', '==', orgId)
      );

      const subPromise = orgData.subscriptionId
        ? getDoc(doc(db, 'subscriptions', orgData.subscriptionId)).catch((err) => {
            console.error('Error fetching subscription:', err);
            return null;
          })
        : Promise.resolve(null);

      const walletPromise = stripeApi.getWallet(orgId).catch((err) => {
        console.error('Error fetching wallet:', err);
        return null;
      });

      const [subDoc, walletData, orgUsers, reportsSnap] = await Promise.all([
        subPromise,
        walletPromise,
        listUsers({ organizationId: orgId }),
        getDocs(reportsQuery),
      ]);

      if (walletData) {
        setWallet(walletData);
      } else {
        setWallet(null);
      }

      if (!orgData.subscriptionId || !subDoc || !subDoc.exists()) {
        setSubscription(null);
        setSubForm({});
      } else {
        const orgSubscription = { subscriptionId: subDoc.id, ...subDoc.data() } as any;
        const subData: Subscription = {
          id: orgSubscription.subscription_id || orgSubscription.subscriptionId || orgData.subscriptionId,
          subscriptionId: orgSubscription.subscription_id || orgSubscription.subscriptionId,
          planType: orgSubscription.plan_type || orgSubscription.planType || 'basic',
          billingStatus: orgSubscription.billing_status || orgSubscription.billingStatus || 'inactive',
          isAutoRenew: orgSubscription.is_auto_renew ?? orgSubscription.isAutoRenew ?? false,
          isTrial: orgSubscription.is_trial ?? orgSubscription.isTrial ?? false,
          memberLimit: Number(orgSubscription.member_limit || orgSubscription.memberLimit || 0),
          period: orgSubscription.period || '',
          price: Number(orgSubscription.price || 0),
          customPrice: orgSubscription.custom_price || orgSubscription.customPrice,
          customCredits: orgSubscription.custom_credits || orgSubscription.customCredits,
          totalReportLimit: Number(orgSubscription.total_report_limit || orgSubscription.totalReportLimit || 0),
          usedReportLimit: orgSubscription.used_report_limit || orgSubscription.usedReportLimit,
          startDate: orgSubscription.start_date || orgSubscription.startDate || '',
          endDate: orgSubscription.end_date || orgSubscription.endDate || '',
          currentPeriodStart: orgSubscription.current_period_start || orgSubscription.currentPeriodStart,
          currentPeriodEnd: orgSubscription.current_period_end || orgSubscription.currentPeriodEnd,
          stripeSubscriptionId: orgSubscription.stripe_subscription_id || orgSubscription.stripeSubscriptionId,
          stripeCustomerId: orgSubscription.stripe_customer_id || orgSubscription.stripeCustomerId,
        };
        setSubscription(subData);

        const startRaw = subData.currentPeriodStart ?? subData.startDate;
        const endRaw = subData.currentPeriodEnd ?? subData.endDate;
        const startDateValue = typeof startRaw === 'string'
          ? startRaw.split('T')[0]
          : startRaw instanceof Timestamp
            ? startRaw.toDate().toISOString().split('T')[0]
            : '';
        const endDateValue = typeof endRaw === 'string'
          ? endRaw.split('T')[0]
          : endRaw instanceof Timestamp
            ? endRaw.toDate().toISOString().split('T')[0]
            : '';

        const priceInCents = subData.customPrice || subData.price;
        const priceInDollars = priceInCents ? (priceInCents / 100).toFixed(2) : '0.00';

        setSubForm({
          planType: subData.planType,
          billingStatus: subData.billingStatus,
          isAutoRenew: subData.isAutoRenew,
          isTrial: subData.isTrial,
          memberLimit: subData.memberLimit,
          period: subData.period,
          price: priceInDollars,
          customPrice: subData.customPrice ? (subData.customPrice / 100).toFixed(2) : undefined,
          customCredits: subData.customCredits,
          totalReportLimit: subData.totalReportLimit,
          startDate: startDateValue,
          endDate: endDateValue,
        });
      }

      const membersData = orgUsers.map((data) => {
        return {
          id: data.docId,
          odcId: data.userId || data.docId,
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          email: data.email || '',
          role: data.role || 'default',
          status: data.status || 'active',
          isAdmin: orgData.orgAdmins?.includes(data.docId) || orgData.orgAdmins?.includes(data.userId) || false,
        } as Member;
      });
      setMembers(membersData);

      const reportsData = reportsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          projectName: data.projectName || 'Untitled',
          projectNo: data.projectNo || '',
          status: data.status || 'pending',
          lastFileGeneratedAt: data.lastFileGeneratedAt,
          userEmail: data.userEmail || '',
        } as Report;
      }).sort((a, b) => {
        if (!a.lastFileGeneratedAt || !b.lastFileGeneratedAt) return 0;
        return b.lastFileGeneratedAt.toMillis() - a.lastFileGeneratedAt.toMillis();
      });
      setReports(reportsData);

    } catch (err) {
      console.error("Error fetching organization:", err);
      toast.error("Failed to load organization");
    } finally {
      setLoading(false);
    }
  }, [orgId, navigate]);

  useEffect(() => {
    fetchOrganization();
  }, [fetchOrganization]);

  const fetchTransactions = useCallback(async (
    page: number,
    pageSize: number,
    type: string
  ) => {
    if (!orgId) return;
    setTransactionsLoading(true);
    try {
      const transData = await stripeApi.listTransactionsPaginated(
        page,
        pageSize,
        orgId,
        type === 'all' ? undefined : type
      );
      setTransactions(transData.items);
      setTransactionPage(transData.page);
      setTransactionPageSize(transData.page_size);
      setTransactionTotalPages(transData.total_pages);
      setTransactionTotal(transData.total);
    } catch (err) {
      console.error("Error fetching transactions:", err);
      toast.error("Failed to load transactions");
    } finally {
      setTransactionsLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (activeTab !== 'transactions') return;
    fetchTransactions(transactionPage, transactionPageSize, transactionFilter);
  }, [activeTab, transactionPage, transactionPageSize, transactionFilter, fetchTransactions]);

  // Save organization changes
  const handleSaveOrganization = async (form: any) => {
    if (!orgId) return;
    setSaving(true);

    try {
      const db = getFirestore();
      await updateDoc(doc(db, 'organizations', orgId), {
        name: form.name,
        isActive: form.isActive,
        contactEmail: form.contactEmail || '',
        contactPhone: form.contactPhone || '',
        address: form.address || '',
        updatedAt: Timestamp.now(),
      });

      toast.success("Organization updated successfully");
      setEditOrgDialogOpen(false);
      fetchOrganization();
    } catch (err) {
      console.error("Error updating organization:", err);
      toast.error("Failed to update organization");
    } finally {
      setSaving(false);
    }
  };

  // Save subscription changes
  const handleSaveSubscription = async (form: any) => {
    if (!orgId) return;
    setSaving(true);

    try {
      const db = getFirestore();
      
      // Convert price from dollars to cents for storage
      const priceInDollars = parseFloat(form.price) || 0;
      const priceInCents = Math.round(priceInDollars * 100);
      
      // Convert customPrice if it exists (Enterprise plans)
      const customPriceInCents = form.customPrice ? Math.round(parseFloat(form.customPrice) * 100) : undefined;
      
      const subData: any = {
        billingStatus: form.billingStatus,
        isAutoRenew: form.isAutoRenew,
        isTrial: form.isTrial,
        memberLimit: Number(form.memberLimit),
        period: form.period,
        price: priceInCents, // Store in cents
        totalReportLimit: Number(form.totalReportLimit),
        startDate: Timestamp.fromDate(new Date(form.startDate)),
        endDate: Timestamp.fromDate(new Date(form.endDate)),
        updatedAt: Timestamp.now(),
        organizationId: orgId,
      };
      
      // Add planType if provided
      if (form.planType) {
        subData.planType = form.planType;
      }
      
      // Add Enterprise-specific fields
      if (form.planType === 'enterprise' || subscription?.planType === 'enterprise') {
        if (customPriceInCents !== undefined) {
          subData.customPrice = customPriceInCents;
        }
        if (form.customCredits !== undefined) {
          subData.customCredits = Number(form.customCredits);
        }
      }

      if (subscription) {
        // Update existing subscription
        await updateDoc(doc(db, 'subscriptions', subscription.id), subData);
      } else {
        // Create new subscription
        const subRef = await addDoc(collection(db, 'subscriptions'), {
          ...subData,
          createdAt: Timestamp.now(),
        });
        // Update organization with subscription ID
        await updateDoc(doc(db, 'organizations', orgId), {
          subscriptionId: subRef.id,
          updatedAt: Timestamp.now(),
        });
      }

      toast.success("Subscription updated successfully");
      setEditSubDialogOpen(false);
      fetchOrganization();
    } catch (err) {
      console.error("Error updating subscription:", err);
      toast.error("Failed to update subscription");
    } finally {
      setSaving(false);
    }
  };

  const memberSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const memberSearchGenRef = useRef(0);

  // Search for users to add as members (debounced Firestore prefix query)
  const handleMemberSearch = (searchQuery: string) => {
    setMemberSearchQuery(searchQuery);
    if (memberSearchDebounceRef.current) {
      clearTimeout(memberSearchDebounceRef.current);
    }

    if (searchQuery.length < 3) {
      memberSearchGenRef.current += 1;
      setMemberSearchResults([]);
      setSearchingMembers(false);
      return;
    }

    memberSearchDebounceRef.current = setTimeout(async () => {
      const generation = ++memberSearchGenRef.current;
      setSearchingMembers(true);
      try {
        const found = await listUsers({ emailPrefix: searchQuery.toLowerCase() });

        if (generation !== memberSearchGenRef.current) return;

        const results = found
          .filter(data => data.organizationId !== orgId)
          .map(data => {
            return {
              id: data.docId,
              odcId: data.userId || data.docId,
              firstName: data.firstName || '',
              lastName: data.lastName || '',
              email: data.email || '',
              role: data.role || 'default',
              status: data.status || 'active',
              isAdmin: false,
            } as Member;
          });

        setMemberSearchResults(results);
      } catch (err) {
        if (generation !== memberSearchGenRef.current) return;
        console.error("Error searching users:", err);
        toast.error("Failed to search users");
      } finally {
        if (generation === memberSearchGenRef.current) {
          setSearchingMembers(false);
        }
      }
    }, 350);
  };

  // Add member to organization
  const handleAddMember = async (member: Member) => {
    if (!orgId) return;

    try {
      const db = getFirestore();
      await updateDoc(doc(db, 'users', member.id), {
        organizationId: orgId,
        updatedAt: Timestamp.now(),
      });

      toast.success(`${member.email} added to organization`);
      setAddMemberDialogOpen(false);
      setMemberSearchQuery("");
      setMemberSearchResults([]);
      fetchOrganization();
    } catch (err) {
      console.error("Error adding member:", err);
      toast.error("Failed to add member");
    }
  };

  // Remove member from organization
  const handleRemoveMember = async () => {
    const member = removeMemberDialog.member;
    if (!member) return;

    try {
      const db = getFirestore();
      await updateDoc(doc(db, 'users', member.id), {
        organizationId: null,
        updatedAt: Timestamp.now(),
      });

      // Also remove from org admins if they were one
      if (organization && organization.orgAdmins?.includes(member.id)) {
        await updateDoc(doc(db, 'organizations', organization.id), {
          orgAdmins: organization.orgAdmins.filter(id => id !== member.id && id !== member.odcId),
          updatedAt: Timestamp.now(),
        });
      }

      toast.success(`${member.email} removed from organization`);
      setRemoveMemberDialog({ open: false, member: null });
      fetchOrganization();
    } catch (err) {
      console.error("Error removing member:", err);
      toast.error("Failed to remove member");
    }
  };

  // Toggle admin status
  const handleToggleAdmin = async (member: Member) => {
    if (!organization || !orgId) return;

    try {
      const db = getFirestore();
      let newAdmins: string[];

      if (member.isAdmin) {
        // Remove from admins
        newAdmins = organization.orgAdmins.filter(id => id !== member.id && id !== member.odcId);
      } else {
        // Add to admins
        newAdmins = [...organization.orgAdmins, member.id];
      }

      await updateDoc(doc(db, 'organizations', orgId), {
        orgAdmins: newAdmins,
        updatedAt: Timestamp.now(),
      });

      toast.success(member.isAdmin ? "Admin access removed" : "Admin access granted");
      fetchOrganization();
    } catch (err) {
      console.error("Error toggling admin:", err);
      toast.error("Failed to update admin status");
    }
  };

  // Format date helper
  const formatDate = (dateValue: Timestamp | string | null | undefined) => {
    if (!dateValue) return '—';
    try {
      let date: Date;
      if (dateValue instanceof Timestamp) {
        date = dateValue.toDate();
      } else if (typeof dateValue === 'string') {
        date = new Date(dateValue);
      } else {
        return '—';
      }
      if (isNaN(date.getTime())) return '—';
      return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  // Calculate days left
  const getDaysLeft = (endValue: Timestamp | string | undefined) => {
    if (!endValue) return null;
    try {
      let end: Date;
      if (endValue instanceof Timestamp) {
        end = endValue.toDate();
      } else if (typeof endValue === 'string') {
        end = new Date(endValue);
      } else {
        return null;
      }
      if (isNaN(end.getTime())) return null;
      const now = new Date();
      const diff = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      return diff;
    } catch {
      return null;
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(amount / 100);
  };

  const getStatusBadgeVariant = (status: string): "default" | "secondary" | "destructive" | "outline" => {
    switch (status) {
      case 'active':
      case 'completed':
        return 'default';
      case 'past_due':
      case 'failed':
        return 'destructive';
      case 'cancelled':
      case 'inactive':
        return 'secondary';
      default:
        return 'outline';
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

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-10" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (!organization) {
    return (
      <div className="flex flex-col items-center justify-center h-96">
        <AlertTriangle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">Organization not found</h2>
        <Button onClick={() => navigate('/admin/organizations')}>
          Back to Organizations
        </Button>
      </div>
    );
  }

  const endDateToUse = subscription?.currentPeriodEnd || subscription?.endDate;
  const daysLeft = subscription ? getDaysLeft(endDateToUse) : null;
  const isExpired = daysLeft !== null && daysLeft < 0;
  const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/admin/organizations')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold">{organization.name}</h1>
              <Badge variant={organization.isActive ? "default" : "secondary"}>
                {organization.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>
            <p className="text-muted-foreground">Organization Details</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchOrganization}>
            <RefreshCcw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setEditOrgDialogOpen(true)}>
            <Edit2 className="h-4 w-4 mr-2" />
            Edit Organization
          </Button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-5">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Members</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{members.length}</div>
            <p className="text-xs text-muted-foreground">
              {subscription ? `of ${subscription.memberLimit} allowed` : 'No limit set'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Reports Generated</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{reports.length}</div>
            <p className="text-xs text-muted-foreground">
              {subscription ? `of ${subscription.totalReportLimit} allowed` : 'No limit set'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Subscription</CardTitle>
            <CreditCard className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {subscription ? (
              <>
                <div className="text-2xl font-bold capitalize">{subscription.billingStatus}</div>
                <p className="text-xs text-muted-foreground">
                  {subscription.isTrial && <Badge variant="outline" className="mr-1">Trial</Badge>}
                  {subscription.period}
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold text-muted-foreground">None</div>
                <p className="text-xs text-muted-foreground">No active subscription</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card className={isExpired ? "border-red-500" : isExpiringSoon ? "border-orange-500" : ""}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Expires</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {subscription ? (
              <>
                <div className={`text-2xl font-bold ${isExpired ? "text-red-500" : isExpiringSoon ? "text-orange-500" : ""}`}>
                  {isExpired ? "Expired" : daysLeft !== null ? `${daysLeft} days` : '—'}
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDate(endDateToUse)}
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold text-muted-foreground">—</div>
                <p className="text-xs text-muted-foreground">No subscription</p>
              </>
            )}
          </CardContent>
        </Card>

        {/* Wallet Credits Card (Premium/Enterprise only) */}
        {(subscription?.planType === 'premium' || subscription?.planType === 'enterprise') && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Credits</CardTitle>
              <Coins className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              {wallet ? (
                <>
                  <div className="text-2xl font-bold text-[#2DA9DE]">{wallet.credits}</div>
                  <p className="text-xs text-muted-foreground">
                    {wallet.totalCreditsUsed} used / {wallet.totalCreditsEarned} earned
                  </p>
                </>
              ) : (
                <>
                  <div className="text-2xl font-bold text-muted-foreground">—</div>
                  <p className="text-xs text-muted-foreground">No wallet data</p>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="members">Members ({members.length})</TabsTrigger>
          <TabsTrigger value="subscription">Subscription</TabsTrigger>
          <TabsTrigger value="wallet">Wallet</TabsTrigger>
          <TabsTrigger value="transactions">Transactions ({transactionTotal})</TabsTrigger>
          <TabsTrigger value="reports">Reports ({reports.length})</TabsTrigger>
        </TabsList>

        {/* Details Tab */}
        <TabsContent value="details">
          <Card>
            <CardHeader>
              <CardTitle>Organization Information</CardTitle>
              <CardDescription>Basic details and contact information</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Organization Name</label>
                  <p className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-muted-foreground" />
                    {organization.name}
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Status</label>
                  <p>
                    {organization.isActive ? (
                      <Badge variant="default" className="bg-green-500">
                        <CheckCircle className="h-3 w-3 mr-1" />
                        Active
                      </Badge>
                    ) : (
                      <Badge variant="secondary">
                        <XCircle className="h-3 w-3 mr-1" />
                        Inactive
                      </Badge>
                    )}
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Contact Email</label>
                  <p className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-muted-foreground" />
                    {organization.contactEmail || '—'}
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Contact Phone</label>
                  <p className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-muted-foreground" />
                    {organization.contactPhone || '—'}
                  </p>
                </div>
                <div className="space-y-1 md:col-span-2">
                  <label className="text-sm font-medium text-muted-foreground">Address</label>
                  <p className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    {organization.address || '—'}
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Created</label>
                  <p className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    {formatDate(organization.createdAt)}
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Last Updated</label>
                  <p className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    {formatDate(organization.updatedAt)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Members Tab */}
        <TabsContent value="members">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Members</CardTitle>
                <CardDescription>Users belonging to this organization</CardDescription>
              </div>
              <Button size="sm" onClick={() => setAddMemberDialogOpen(true)}>
                <UserPlus className="h-4 w-4 mr-2" />
                Add Member
              </Button>
            </CardHeader>
            <CardContent>
              {members.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No members in this organization</p>
                  <Button variant="outline" className="mt-4" onClick={() => setAddMemberDialogOpen(true)}>
                    Add First Member
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Admin</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => (
                      <TableRow key={member.id}>
                        <TableCell className="font-medium">
                          {member.firstName} {member.lastName}
                        </TableCell>
                        <TableCell>{member.email}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize">
                            {member.role === 'orgAdmin' ? 'Org Admin' : member.role}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={member.status === 'active' ? 'default' : 'secondary'}>
                            {member.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Switch
                            checked={member.isAdmin}
                            onCheckedChange={() => handleToggleAdmin(member)}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-red-500 hover:text-red-700"
                            onClick={() => setRemoveMemberDialog({ open: true, member })}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Subscription Tab */}
        <TabsContent value="subscription">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Subscription</CardTitle>
                <CardDescription>Billing and plan details</CardDescription>
              </div>
              <Button size="sm" onClick={() => setEditSubDialogOpen(true)}>
                <Edit2 className="h-4 w-4 mr-2" />
                {subscription ? 'Edit Subscription' : 'Create Subscription'}
              </Button>
            </CardHeader>
            <CardContent>
              {subscription ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Status</label>
                    <p>
                      <Badge variant={subscription.billingStatus === 'active' ? 'default' : 'secondary'} className="capitalize">
                        {subscription.billingStatus}
                      </Badge>
                      {subscription.isTrial && <Badge variant="outline" className="ml-2">Trial</Badge>}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Period</label>
                    <p className="capitalize">{subscription.period}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Price</label>
                    <p>${((subscription.customPrice || subscription.price) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/{subscription.period}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Member Limit</label>
                    <p>{members.length} / {subscription.memberLimit}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Report Limit</label>
                    <p>{subscription.usedReportLimit || reports.length} / {subscription.totalReportLimit}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Auto Renew</label>
                    <p>{subscription.isAutoRenew ? 'Yes' : 'No'}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Start Date</label>
                    <p>{formatDate(subscription.currentPeriodStart ?? subscription.startDate)}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">End Date</label>
                    <p className={isExpired ? "text-red-500" : isExpiringSoon ? "text-orange-500" : ""}>
                      {formatDate(subscription.currentPeriodEnd ?? subscription.endDate)}
                      {daysLeft !== null && (
                        <span className="ml-2 text-sm">
                          ({isExpired ? 'Expired' : `${daysLeft} days left`})
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <CreditCard className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No active subscription</p>
                  <Button variant="outline" className="mt-4" onClick={() => setEditSubDialogOpen(true)}>
                    Create Subscription
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Wallet Tab */}
        <TabsContent value="wallet">
          <Card>
            <CardHeader>
              <CardTitle>Wallet</CardTitle>
              <CardDescription>Credits and wallet activity for this organization</CardDescription>
            </CardHeader>
            <CardContent>
              {wallet ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Current Credits</label>
                    <p className="text-2xl font-bold text-[#2DA9DE]">{wallet.credits}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Total Earned</label>
                    <p className="text-green-600 font-medium">+{wallet.totalCreditsEarned}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Total Used</label>
                    <p className="text-orange-600 font-medium">-{wallet.totalCreditsUsed}</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-muted-foreground">Last Top-up</label>
                    <p>{formatDate(wallet.lastTopUp)}</p>
                  </div>
                </div>
              ) : (
                <div className="text-center py-8 text-muted-foreground">
                  <Coins className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No wallet data found for this organization</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Transactions Tab */}
        <TabsContent value="transactions" className="space-y-4">
          <div className="flex items-center justify-between">
            <Select value={transactionFilter} onValueChange={(value) => {
              setTransactionFilter(value);
              setTransactionPage(1);
            }}>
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
            <Select value={String(transactionPageSize)} onValueChange={(value) => {
              setTransactionPageSize(parseInt(value, 10));
              setTransactionPage(1);
            }}>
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
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Credits</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactionsLoading ? (
                  <PaginatedTableSkeleton rows={transactionPageSize} columns={7} />
                ) : transactions.map((t) => {
                  const typeBadge = getTransactionTypeBadge(t.type);
                  return (
                    <TableRow key={t.transactionId}>
                      <TableCell>{formatDate(t.createdAt)}</TableCell>
                      <TableCell>
                        <span className={`px-2 py-1 rounded text-xs font-medium ${typeBadge.color}`}>
                          {typeBadge.label}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-xs truncate">{t.description}</TableCell>
                      <TableCell>{t.amount > 0 ? formatCurrency(t.amount) : '-'}</TableCell>
                      <TableCell>
                        <StripeInvoiceLinkCell
                          stripeInvoiceUrl={t.stripeInvoiceUrl}
                          stripeInvoiceId={t.stripeInvoiceId}
                          linkClassName="text-blue-500 hover:underline text-xs"
                          urlLabel="Payment link"
                        />
                      </TableCell>
                      <TableCell>
                        {t.credits !== 0 ? (
                          <span className={t.credits > 0 ? 'text-green-600' : 'text-orange-600'}>
                            {t.credits > 0 ? '+' : ''}{t.credits}
                          </span>
                        ) : '-'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={getStatusBadgeVariant(t.status)}>
                          {t.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!transactionsLoading && transactions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground">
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
              <Button variant="outline" size="sm" onClick={() => setTransactionPage((p) => Math.max(1, p - 1))} disabled={transactionsLoading || transactionPage <= 1}>
                Previous
              </Button>
              <span className="px-2 flex items-center gap-2">
                {transactionsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Page {transactionPage} of {transactionTotalPages}
              </span>
              <Button variant="outline" size="sm" onClick={() => setTransactionPage((p) => Math.min(transactionTotalPages, p + 1))} disabled={transactionsLoading || transactionPage >= transactionTotalPages}>
                Next
              </Button>
            </div>
          </div>
        </TabsContent>

        {/* Reports Tab */}
        <TabsContent value="reports">
          <Card>
            <CardHeader>
              <CardTitle>Reports</CardTitle>
              <CardDescription>Reports generated by this organization</CardDescription>
            </CardHeader>
            <CardContent>
              {reports.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>No reports generated yet</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project Name</TableHead>
                      <TableHead>Project ID</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Generated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {reports.slice(0, 20).map((report) => (
                      <TableRow key={report.id}>
                        <TableCell className="font-medium">{report.projectName}</TableCell>
                        <TableCell>{report.projectNo}</TableCell>
                        <TableCell>{report.userEmail}</TableCell>
                        <TableCell>
                          <Badge variant={report.status === 'completed' ? 'default' : 'secondary'} className="capitalize">
                            {report.status}
                          </Badge>
                        </TableCell>
                        <TableCell>{formatDate(report.lastFileGeneratedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {reports.length > 20 && (
                <p className="text-sm text-muted-foreground text-center mt-4">
                  Showing 20 of {reports.length} reports
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Organization Dialog */}
      <EditOrganizationDialog
        open={editOrgDialogOpen}
        onOpenChange={setEditOrgDialogOpen}
        organization={orgForm}
        onSave={handleSaveOrganization}
        saving={saving}
      />

      {/* Edit Subscription Dialog */}
      <EditSubscriptionDialog
        open={editSubDialogOpen}
        onOpenChange={setEditSubDialogOpen}
        subscription={subForm}
        onSave={handleSaveSubscription}
        saving={saving}
        isEdit={!!subscription}
      />

      {/* Add Member Dialog */}
      <Dialog open={addMemberDialogOpen} onOpenChange={setAddMemberDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Member</DialogTitle>
            <DialogDescription>Search for a user to add to this organization</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              placeholder="Search by email (min 3 characters)..."
              value={memberSearchQuery}
              onChange={(e) => handleMemberSearch(e.target.value)}
            />
            {searchingMembers ? (
              <div className="text-center py-4 text-muted-foreground">Searching...</div>
            ) : memberSearchResults.length > 0 ? (
              <div className="max-h-60 overflow-y-auto space-y-2">
                {memberSearchResults.map((user) => (
                  <div key={user.id} className="flex items-center justify-between p-2 border rounded hover:bg-muted">
                    <div>
                      <p className="font-medium">{user.firstName} {user.lastName}</p>
                      <p className="text-sm text-muted-foreground">{user.email}</p>
                    </div>
                    <Button size="sm" onClick={() => handleAddMember(user)}>
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            ) : memberSearchQuery.length >= 3 ? (
              <div className="text-center py-4 text-muted-foreground">No users found</div>
            ) : null}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Member Confirmation */}
      <AlertDialog open={removeMemberDialog.open} onOpenChange={(open) => !open && setRemoveMemberDialog({ open: false, member: null })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove Member</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove {removeMemberDialog.member?.email} from this organization?
              They will lose access to organization resources.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemoveMember} className="bg-red-500 hover:bg-red-600">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
