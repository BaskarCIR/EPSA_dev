import { useState, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  SortingState,
  ColumnFiltersState,
  VisibilityState,
} from "@tanstack/react-table";
import { 
  ChevronDown, 
  MoreHorizontal, 
  RefreshCcw as RefreshIcon, 
  Plus, 
  Eye, 
  Edit2, 
  CreditCard,
  Trash2,
  Users,
  Building2,
  Search,
  FileText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
  DialogDescription,
} from "@/components/ui/dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { getFirestore, collection, getDocs, getDoc, doc, Timestamp, updateDoc, addDoc } from "firebase/firestore";
import { listUsers, getUserById } from "@/services/userDirectory";
import { toast } from "sonner";
import { stripeApi, Transaction, PaginatedResponse } from "@/lib/stripe";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EditOrganizationDialog } from '@/components/EditOrganizationDialog';
import { EditSubscriptionDialog } from '@/components/EditSubscriptionDialog';
import { StripeInvoiceLinkCell } from '@/components/StripeInvoiceLinkCell';
import { validateOrganizationName } from '@/schemas/userProfile';
import { emailSchema } from '@/schemas/email';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

const calculateDaysLeft = (endTimestamp: Timestamp | null | undefined): number | null => {
  if (!endTimestamp || !(endTimestamp instanceof Timestamp)) return null;
  try {
    const endDate = endTimestamp.toDate();
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  } catch {
    return null;
  }
};

/** Firestore Timestamp, ISO string, or API sync payload → yyyy-MM-dd for &lt;input type="date" /&gt; */
function subscriptionDateToInputValue(value: unknown): string | undefined {
  if (value == null || value === '') return undefined;
  if (typeof value === 'string') {
    const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const d = new Date(value.trim());
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString().split('T')[0];
  }
  if (value instanceof Timestamp) {
    return value.toDate().toISOString().split('T')[0];
  }
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString().split('T')[0];
    } catch {
      return undefined;
    }
  }
  return undefined;
}

type Organization = {
  organizationId: string;
  name: string;
  isActive: boolean;
  orgAdmins: string[];
  memberCount?: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  subscriptionId?: string;
  subscription?: {
    subscriptionId: string;
    planType?: string;
    billingStatus: string;
    isAutoRenew: boolean;
    isTrial: boolean;
    memberLimit: number;
    period: string;
    price: number;
    stripeSubscriptionId?: string;
    stripePriceId?: string;
    totalReportLimit: number;
    startDate?: Timestamp;
    endDate?: Timestamp;
  };
};

// Actions Cell Component
function OrganizationActionsCell({ 
  org, 
  onView, 
  onEdit,
  onEditSubscription,
  onDeleteSubscription,
  onOnboard,
  onViewSubscriptionTransactions,
}: { 
  org: Organization;
  onView: () => void;
  onEdit: () => void;
  onEditSubscription: () => void;
  onDeleteSubscription: () => void;
  onOnboard: () => void;
  onViewSubscriptionTransactions: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-8 w-8 p-0">
          <span className="sr-only">Open menu</span>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        <DropdownMenuItem onClick={onView}>
          <Eye className="mr-2 h-4 w-4" />
          View Details
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onEdit}>
          <Edit2 className="mr-2 h-4 w-4" />
          Edit Organization
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEditSubscription}>
          <CreditCard className="mr-2 h-4 w-4" />
          {org.subscription ? 'Edit Subscription' : 'Create Subscription'}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onViewSubscriptionTransactions}>
          <FileText className="mr-2 h-4 w-4" />
          View Subscription Transactions
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onDeleteSubscription}
          disabled={!org.subscription}
          className="text-red-500 focus:text-red-500"
        >
          <Trash2 className="mr-2 h-4 w-4" />
          Delete Subscription
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onOnboard}>
          <Users className="mr-2 h-4 w-4" />
          Onboard Customer
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function AdminOrganizationsPage() {
  const navigate = useNavigate();
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState({});
  const [globalFilter, setGlobalFilter] = useState("");

  // Dialog states
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<Organization | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [createOrgErrors, setCreateOrgErrors] = useState<{ name?: string; contactEmail?: string }>({});
  const [editSubscriptionDialogOpen, setEditSubscriptionDialogOpen] = useState(false);
  const [onboardDialogOpen, setOnboardDialogOpen] = useState(false);
  const [onboardingOrgId, setOnboardingOrgId] = useState<string | null>(null);
  const [editingOrgId, setEditingOrgId] = useState<string | null>(null);
  const [editingSubscription, setEditingSubscription] = useState<any>(null);
  const [transactionsDialogOpen, setTransactionsDialogOpen] = useState(false);
  const [selectedOrgForTransactions, setSelectedOrgForTransactions] = useState<Organization | null>(null);
  const [orgSubscriptionTransactions, setOrgSubscriptionTransactions] = useState<Transaction[]>([]);
  const [transactionsLoading, setTransactionsLoading] = useState(false);
  const [transactionsPage, setTransactionsPage] = useState(1);
  const [transactionsTotalPages, setTransactionsTotalPages] = useState(1);
  const [transactionsTotal, setTransactionsTotal] = useState(0);
  const [saving, setSaving] = useState(false);
  /** Full-screen prep while syncing Stripe + building edit form (avoids null date crashes) */
  const [preparingSubscriptionEdit, setPreparingSubscriptionEdit] = useState(false);
  const [orgAdminUsers, setOrgAdminUsers] = useState<Array<{userId: string; name: string; email: string}>>([]);
  const [orgAdminSearchQuery, setOrgAdminSearchQuery] = useState<string>('');
  const [orgAdminSearchResults, setOrgAdminSearchResults] = useState<Array<{userId: string; name: string; email: string}>>([]);
  const [searchingOrgAdmins, setSearchingOrgAdmins] = useState(false);
  const [addingOrgAdmin, setAddingOrgAdmin] = useState<string | null>(null);

  /** After creating a paid Stripe invoice from Custom Plan onboarding */
  const [customPlanInvoiceResult, setCustomPlanInvoiceResult] = useState<{
    invoice_url?: string;
    invoice_id?: string;
  } | null>(null);

  // Form states
  const [orgForm, setOrgForm] = useState<Partial<Organization>>({});
  const [subForm, setSubForm] = useState<any>({});
  
  // Onboarding form states
  const [trialForm, setTrialForm] = useState({
    credits: 10,
    days: 14,
    memberLimit: 1,
    description: '',
  });
  
  const [customPlanForm, setCustomPlanForm] = useState({
    planName: '',
    credits: 50,
    price: 0, // in dollars, will convert to cents
    period: 'yearly' as 'yearly' | 'monthly' | 'one-time',
    memberLimit: 1,
    description: '',
    startDate: '',
    endDate: '',
  });

  const fetchOrganizations = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = getFirestore();
      const orgsRef = collection(db, 'organizations');
      const snapshot = await getDocs(orgsRef);

      // Count members per org from users (org.memberCount is often unset in Firestore)
      const allUsers = await listUsers();
      const userCounts: Record<string, number> = {};
      allUsers.forEach((u) => {
        const oid = u.organizationId as string | undefined;
        if (oid) {
          userCounts[oid] = (userCounts[oid] || 0) + 1;
        }
      });

      const orgsData = await Promise.all(snapshot.docs.map(async (docSnapshot) => {
        const data = docSnapshot.data();
        let subscription: Organization['subscription'] = undefined;

        if (data.subscriptionId) {
          try {
            const subSnapshot = await getDoc(doc(db, 'subscriptions', data.subscriptionId));
            if (subSnapshot.exists()) {
              const subData = subSnapshot.data();
              const now = Timestamp.now();
              subscription = {
                subscriptionId: subSnapshot.id,
                planType: subData.planType || 'basic',
                billingStatus: subData.billingStatus || 'inactive',
                isAutoRenew: subData.isAutoRenew ?? false,
                isTrial: subData.isTrial ?? false,
                memberLimit: Number(subData.memberLimit) || 0,
                period: subData.period || '',
                price: Number(subData.price) || 0,
                stripeSubscriptionId: subData.stripeSubscriptionId || undefined,
                stripePriceId: subData.stripePriceId || undefined,
                totalReportLimit: Number(subData.totalReportLimit) || 0,
                startDate: (subData.currentPeriodStart ?? subData.startDate) instanceof Timestamp ? (subData.currentPeriodStart ?? subData.startDate) : now,
                endDate: (subData.currentPeriodEnd ?? subData.endDate) instanceof Timestamp ? (subData.currentPeriodEnd ?? subData.endDate) : now,
              };
            }
          } catch (subErr) {
            console.error('Error fetching subscription:', subErr);
          }
        }

        const now = Timestamp.now();
        return {
          organizationId: docSnapshot.id,
          name: data.name || '',
          isActive: data.isActive ?? true,
          orgAdmins: data.orgAdmins || [],
          memberCount: userCounts[docSnapshot.id] ?? Number(data.memberCount || 0),
          createdAt: data.createdAt instanceof Timestamp ? data.createdAt : now,
          updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : now,
          contactEmail: data.contactEmail || '',
          contactPhone: data.contactPhone || '',
          address: data.address || '',
          subscriptionId: data.subscriptionId,
          subscription
        } as Organization;
      }));

      setOrganizations(orgsData);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch organizations';
      setError(errorMessage);
      toast.error("Failed to fetch organizations");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  // Handle edit organization
  const handleEditOrg = async (org: Organization) => {
    setEditingOrg(org);
    setOrgForm({
      name: org.name,
      isActive: org.isActive,
      contactEmail: org.contactEmail,
      contactPhone: org.contactPhone,
      address: org.address,
    });
    
    // Fetch user details for org admins
    try {
      const adminUserPromises = (org.orgAdmins || []).map(async (userId) => {
        try {
          const userData = await getUserById(userId);
          return {
            userId,
            name: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || 'Unknown',
            email: userData.email || 'No email'
          };
        } catch (err: any) {
          if (err?.response?.status === 404) {
            return { userId, name: 'User not found', email: 'N/A' };
          }
          return { userId, name: 'Error loading', email: 'N/A' };
        }
      });
      
      const adminUsers = await Promise.all(adminUserPromises);
      setOrgAdminUsers(adminUsers);
    } catch (err) {
      console.error('Error fetching user details:', err);
      toast.error('Failed to load user details');
    }
    
    setEditDialogOpen(true);
  };

  const orgAdminSearchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orgAdminSearchGenRef = useRef(0);

  // Search for users to add as org admin (debounced Firestore prefix query)
  const handleOrgAdminSearch = (searchQuery: string) => {
    setOrgAdminSearchQuery(searchQuery);
    if (orgAdminSearchDebounceRef.current) {
      clearTimeout(orgAdminSearchDebounceRef.current);
    }

    if (searchQuery.length < 3) {
      orgAdminSearchGenRef.current += 1;
      setOrgAdminSearchResults([]);
      setSearchingOrgAdmins(false);
      return;
    }

    orgAdminSearchDebounceRef.current = setTimeout(async () => {
      const generation = ++orgAdminSearchGenRef.current;
      setSearchingOrgAdmins(true);
      try {
        const found = await listUsers({ emailPrefix: searchQuery.toLowerCase() });

        if (generation !== orgAdminSearchGenRef.current) return;

        const results = found
          .filter(data => !editingOrg?.orgAdmins?.includes(data.docId))
          .map(data => {
            const userId = data.userId || data.docId;
            return {
              userId,
              name: `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.email || 'Unknown',
              email: data.email || 'No email',
            };
          });

        setOrgAdminSearchResults(results);
      } catch (err) {
        if (generation !== orgAdminSearchGenRef.current) return;
        console.error("Error searching users:", err);
        toast.error("Failed to search users");
      } finally {
        if (generation === orgAdminSearchGenRef.current) {
          setSearchingOrgAdmins(false);
        }
      }
    }, 350);
  };

  // Handle trial subscription creation
  const handleCreateTrial = async () => {
    if (!onboardingOrgId) return;
    
    setSaving(true);
    try {
      await stripeApi.createTrialSubscription(
        onboardingOrgId,
        trialForm.credits,
        trialForm.days,
        trialForm.memberLimit,
        trialForm.description || undefined
      );
      
      toast.success(`Trial subscription created: ${trialForm.days} days with ${trialForm.credits} credits`);
      setOnboardDialogOpen(false);
      setOnboardingOrgId(null);
      setTrialForm({ credits: 10, days: 14, memberLimit: 1, description: '' });
      fetchOrganizations();
    } catch (error: any) {
      toast.error(error.message || 'Failed to create trial subscription');
    } finally {
      setSaving(false);
    }
  };

  // Handle custom plan creation (free = Firestore only; paid = Stripe Subscription + hosted invoice)
  const handleCreateCustomPlan = async () => {
    if (!onboardingOrgId) return;

    const priceUsd = Number(customPlanForm.price) || 0;

    setSaving(true);
    try {
      const result = await stripeApi.createCustomPlan(
        onboardingOrgId,
        customPlanForm.planName,
        customPlanForm.credits,
        Math.round(priceUsd * 100),
        customPlanForm.period,
        customPlanForm.memberLimit,
        customPlanForm.description || undefined,
        customPlanForm.startDate || undefined,
        customPlanForm.endDate || undefined
      );

      if (priceUsd > 0) {
        if (result.invoice_url) {
          setCustomPlanInvoiceResult({
            invoice_url: result.invoice_url,
            invoice_id: result.invoice_id,
          });
          toast.success(
            'Stripe subscription created. Share the payment link; the organization stays pending until paid.'
          );
        } else {
          toast.success(
            'Stripe subscription created. Use Stripe Dashboard → Invoices or Subscriptions to open the pay link.'
          );
          setOnboardDialogOpen(false);
          setOnboardingOrgId(null);
          setCustomPlanInvoiceResult(null);
          setCustomPlanForm({
            planName: '',
            credits: 50,
            price: 0,
            period: 'yearly',
            memberLimit: 1,
            description: '',
            startDate: '',
            endDate: '',
          });
        }
      } else {
        toast.success(`Custom plan "${customPlanForm.planName}" created successfully`);
        setOnboardDialogOpen(false);
        setOnboardingOrgId(null);
        setCustomPlanInvoiceResult(null);
        setCustomPlanForm({
          planName: '',
          credits: 50,
          price: 0,
          period: 'yearly',
          memberLimit: 1,
          description: '',
          startDate: '',
          endDate: '',
        });
      }
      await fetchOrganizations();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to create custom plan';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };


  // Add org admin
  const handleAddOrgAdmin = async (user: {userId: string; name: string; email: string}) => {
    if (!editingOrg || addingOrgAdmin) return;
    
    setAddingOrgAdmin(user.userId);
    try {
      // Get auth token from Firebase
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Not authenticated');
      }
      const token = await currentUser.getIdToken();
      
      const response = await fetch(
        `${API_BASE_URL}/organizations/${editingOrg.organizationId}/admins/${user.userId}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail || 'Failed to add org admin');
      }
      
      toast.success(`${user.email} added as org admin successfully`);
      setOrgAdminSearchQuery('');
      setOrgAdminSearchResults([]);
      // Refresh the org admins list
      await handleEditOrg(editingOrg);
      fetchOrganizations();
    } catch (err: any) {
      toast.error(err.message || 'Failed to add org admin');
    } finally {
      setAddingOrgAdmin(null);
    }
  };

  // Remove org admin
  const handleRemoveOrgAdmin = async (userId: string) => {
    if (!editingOrg) return;
    
    if (!confirm('Are you sure you want to remove this org admin?')) return;
    
    try {
      // Get auth token from Firebase
      const { getAuth } = await import('firebase/auth');
      const auth = getAuth();
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Not authenticated');
      }
      const token = await currentUser.getIdToken();
      
      const response = await fetch(
        `${API_BASE_URL}/organizations/${editingOrg.organizationId}/admins/${userId}`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        }
      );
      
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail || 'Failed to remove org admin');
      }
      
      toast.success('Org admin removed successfully');
      // Refresh the org admins list
      await handleEditOrg(editingOrg);
      fetchOrganizations();
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove org admin');
    }
  };

  // Save organization
  const handleSaveOrganization = async (form: any) => {
    if (!editingOrg) return;
    setSaving(true);

    try {
      const db = getFirestore();
      await updateDoc(doc(db, 'organizations', editingOrg.organizationId), {
        name: form.name,
        isActive: form.isActive,
        contactEmail: form.contactEmail || '',
        contactPhone: form.contactPhone || '',
        address: form.address || '',
        updatedAt: Timestamp.now(),
      });

      toast.success("Organization updated successfully");
      setEditDialogOpen(false);
      fetchOrganizations();
    } catch (err) {
      toast.error("Failed to update organization");
    } finally {
      setSaving(false);
    }
  };

  // Create organization
  const handleCreateOrganization = async () => {
    const nameCheck = validateOrganizationName(orgForm.name || '');
    if (!nameCheck.ok) {
      setCreateOrgErrors({ name: nameCheck.message });
      return;
    }

    const errors: { contactEmail?: string } = {};
    if (orgForm.contactEmail?.trim()) {
      const emailCheck = emailSchema.safeParse(orgForm.contactEmail.trim());
      if (!emailCheck.success) {
        errors.contactEmail = emailCheck.error.issues[0]?.message ?? 'Invalid email.';
      }
    }
    if (Object.keys(errors).length > 0) {
      setCreateOrgErrors(errors);
      return;
    }
    setCreateOrgErrors({});

    setSaving(true);

    try {
      const db = getFirestore();
      const now = Timestamp.now();
      await addDoc(collection(db, 'organizations'), {
        name: nameCheck.value,
        isActive: orgForm.isActive ?? true,
        orgAdmins: [],
        contactEmail: orgForm.contactEmail?.trim() || '',
        contactPhone: orgForm.contactPhone?.trim() || '',
        address: orgForm.address?.trim() || '',
        createdAt: now,
        updatedAt: now,
      });

      toast.success("Organization created successfully");
      setCreateDialogOpen(false);
      setOrgForm({});
      setCreateOrgErrors({});
      fetchOrganizations();
    } catch (err) {
      toast.error("Failed to create organization");
    } finally {
      setSaving(false);
    }
  };

  // Edit subscription dialog
  const handleEditSubscription = async (org: Organization) => {
    setEditingOrgId(org.organizationId);
    setPreparingSubscriptionEdit(true);
    try {
      if (org.subscription) {
        const firestorePlanType = (org.subscription.planType || '').toLowerCase();
        let sourceSub: Record<string, unknown> = { ...org.subscription };
        if (org.subscription.stripeSubscriptionId) {
          try {
            const syncResult = await stripeApi.syncSubscription(org.subscription.subscriptionId);
            if (syncResult?.subscription) {
              sourceSub = {
                ...sourceSub,
                ...syncResult.subscription,
              };
              // Stripe price-ID mapping only knows Pro/Premium catalog — never let it replace Enterprise/Trial.
              if (firestorePlanType === 'enterprise' || firestorePlanType === 'trial') {
                sourceSub.planType = org.subscription.planType;
              }
            }
          } catch (syncErr) {
            console.error('Error syncing Stripe subscription:', syncErr);
            toast.error('Could not sync latest Stripe data');
          }
        }

        setEditingSubscription(sourceSub);

        const startStr =
          subscriptionDateToInputValue(sourceSub.currentPeriodStart) ??
          subscriptionDateToInputValue(sourceSub.startDate) ??
          new Date().toISOString().split('T')[0];
        const endStr =
          subscriptionDateToInputValue(sourceSub.currentPeriodEnd) ??
          subscriptionDateToInputValue(sourceSub.endDate) ??
          new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        const dialogPlanType =
          firestorePlanType === 'enterprise' || firestorePlanType === 'trial'
            ? org.subscription.planType || 'basic'
            : (sourceSub.planType as string) || 'basic';

        setSubForm({
          planType: dialogPlanType,
          billingStatus: sourceSub.billingStatus as string,
          isAutoRenew: sourceSub.isAutoRenew as boolean,
          isTrial: sourceSub.isTrial as boolean,
          memberLimit: sourceSub.memberLimit as number,
          period: sourceSub.period as string,
          price: (sourceSub.price as number) || 0,
          totalReportLimit: sourceSub.totalReportLimit as number,
          customPrice: sourceSub.customPrice as number | undefined,
          customCredits: sourceSub.customCredits as number | undefined,
          startDate: startStr,
          endDate: endStr,
        });
      } else {
        setEditingSubscription(null);
        setSubForm({
          planType: 'basic',
          billingStatus: 'active',
          isAutoRenew: true,
          isTrial: false,
          memberLimit: 1,
          period: 'yearly',
          price: '0.00', // Store in dollars
          totalReportLimit: 100,
          startDate: new Date().toISOString().split('T')[0],
          endDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        });
      }
      setEditSubscriptionDialogOpen(true);
    } finally {
      setPreparingSubscriptionEdit(false);
    }
  };

  // Save subscription
  const handleSaveSubscription = async (form: any) => {
    if (!editingOrgId) return;
    setSaving(true);

    try {
      const normalizedPlanType = (form.planType || editingSubscription?.planType || '').toLowerCase();
      const isStripeManagedPlan = normalizedPlanType === 'pro' || normalizedPlanType === 'premium';
      const hasLinkedStripeSub = Boolean(editingSubscription?.stripeSubscriptionId);
      const prevPlanType = (editingSubscription?.planType || '').toLowerCase();

      if (hasLinkedStripeSub) {
        if (normalizedPlanType !== 'pro' && normalizedPlanType !== 'premium') {
          toast.error(
            'This organization has a Stripe subscription. Cancel it in Stripe (or unlink) before choosing Basic, Trial, or Enterprise.'
          );
          return;
        }
        const switchingPaidTier =
          (prevPlanType === 'pro' || prevPlanType === 'premium') &&
          (normalizedPlanType === 'pro' || normalizedPlanType === 'premium') &&
          prevPlanType !== normalizedPlanType;

        if (switchingPaidTier) {
          await stripeApi.changeSubscriptionPlan(
            editingOrgId,
            normalizedPlanType as 'pro' | 'premium'
          );
          toast.success(
            'Plan updated in Stripe. A prorated charge may appear on the next invoice.'
          );
          setEditSubscriptionDialogOpen(false);
          fetchOrganizations();
          return;
        }

        await stripeApi.syncSubscription(editingSubscription.subscriptionId);
        toast.info('Pro/Premium is Stripe-managed. Synced from Stripe.');
        setEditSubscriptionDialogOpen(false);
        fetchOrganizations();
        return;
      }

      if (isStripeManagedPlan && !hasLinkedStripeSub) {
        toast.error("Pro/Premium subscriptions must be created and priced via Stripe checkout.");
        return;
      }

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
        currentPeriodStart: Timestamp.fromDate(new Date(form.startDate)),
        currentPeriodEnd: Timestamp.fromDate(new Date(form.endDate)),
        updatedAt: Timestamp.now(),
        organizationId: editingOrgId,
      };
      
      // Add planType if provided
      if (form.planType) {
        subData.planType = form.planType;
      }
      
      // Add Enterprise-specific fields
      if (form.planType === 'enterprise') {
        if (customPriceInCents !== undefined) {
          subData.customPrice = customPriceInCents;
        }
        if (form.customCredits !== undefined) {
          subData.customCredits = Number(form.customCredits);
        }
      }

      if (editingSubscription) {
        await updateDoc(doc(db, 'subscriptions', editingSubscription.subscriptionId), subData);
      } else {
        const subRef = await addDoc(collection(db, 'subscriptions'), {
          ...subData,
          planType: form.planType || 'basic',
          createdAt: Timestamp.now(),
        });
        await updateDoc(doc(db, 'organizations', editingOrgId), {
          subscriptionId: subRef.id,
          updatedAt: Timestamp.now(),
        });
      }

      toast.success("Subscription saved successfully");
      setEditSubscriptionDialogOpen(false);
      fetchOrganizations();
    } catch (err) {
      toast.error("Failed to save subscription");
    } finally {
      setSaving(false);
    }
  };

  const fetchSubscriptionTransactionsForOrg = useCallback(async (org: Organization, page: number = 1) => {
    setTransactionsLoading(true);
    try {
      const res: PaginatedResponse<Transaction> = await stripeApi.listTransactionsPaginated(
        page,
        10,
        org.organizationId
      );
      const stripeOnly = (res.items || []).filter((t) =>
        Boolean(t.stripePaymentIntentId || t.stripeInvoiceId || t.stripeInvoiceUrl)
      );
      setOrgSubscriptionTransactions(stripeOnly);
      setTransactionsPage(res.page || 1);
      setTransactionsTotalPages(res.total_pages || 1);
      setTransactionsTotal(res.total || stripeOnly.length);
    } catch (err) {
      console.error('Error loading subscription transactions:', err);
      toast.error('Failed to load subscription transactions');
    } finally {
      setTransactionsLoading(false);
    }
  }, []);

  const handleViewSubscriptionTransactions = async (org: Organization) => {
    setSelectedOrgForTransactions(org);
    setTransactionsDialogOpen(true);
    await fetchSubscriptionTransactionsForOrg(org, 1);
  };

  const handleDeleteSubscription = async (org: Organization) => {
    if (!org.subscription?.subscriptionId) {
      toast.error("No active subscription found for this organization");
      return;
    }

    const confirmed = window.confirm(
      `Delete subscription for ${org.name}?\n\n` +
      `This will cancel it in Stripe (if linked), archive it, and remove it from active subscriptions.`
    );
    if (!confirmed) return;

    try {
      setSaving(true);
      await stripeApi.deleteSubscription(org.subscription.subscriptionId);
      toast.success("Subscription deleted and archived");
      await fetchOrganizations();
    } catch (err) {
      console.error("Error deleting subscription:", err);
      toast.error(err instanceof Error ? err.message : "Failed to delete subscription");
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<Organization>[] = [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && "indeterminate")}
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Select all"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Select row"
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      accessorKey: "name",
      header: "Organization",
      cell: ({ row }) => (
        <div 
          className="flex items-center gap-2 cursor-pointer hover:text-primary"
          onClick={() => navigate(`/admin/organizations/${row.original.organizationId}`)}
        >
          <Building2 className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={row.original.isActive ? "default" : "secondary"}>
          {row.original.isActive ? "Active" : "Inactive"}
        </Badge>
      ),
    },
    {
      id: "planType",
      header: "Plan",
      cell: ({ row }) => {
        const sub = row.original.subscription;
        if (!sub?.planType) {
          return <span className="text-sm text-muted-foreground">—</span>;
        }
        const pt = (sub.planType || 'basic').toLowerCase();
        return (
          <Badge variant="outline" className="capitalize font-normal">
            {pt}
          </Badge>
        );
      },
    },
    {
      accessorKey: "memberCount",
      header: "Members",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Users className="h-4 w-4 text-muted-foreground" />
          <span>{row.original.memberCount || 0}</span>
          {row.original.subscription && (
            <span className="text-muted-foreground">/ {row.original.subscription.memberLimit}</span>
          )}
        </div>
      ),
    },
    {
      id: "subscription",
      header: "Subscription",
      cell: ({ row }) => {
        const sub = row.original.subscription;
        if (!sub) return <Badge variant="outline">No Subscription</Badge>;
        
        const periodEnd = (sub as any).currentPeriodEnd ?? sub.endDate;
        const daysLeft = calculateDaysLeft(periodEnd);
        const isExpired = daysLeft !== null && daysLeft < 0;
        const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;
        
        return (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Badge 
                variant={sub.billingStatus === 'active' ? 'default' : 'secondary'}
                className={isExpired ? 'bg-red-500' : isExpiringSoon ? 'bg-orange-500' : ''}
              >
                {sub.billingStatus}
              </Badge>
              {sub.isTrial && <Badge variant="outline">Trial</Badge>}
            </div>
            {daysLeft !== null && (
              <span className={`text-xs ${isExpired ? 'text-red-500' : isExpiringSoon ? 'text-orange-500' : 'text-muted-foreground'}`}>
                {isExpired ? 'Expired' : `${daysLeft} days left`}
              </span>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "contactEmail",
      header: "Contact",
      cell: ({ row }) => (
        <span className="text-sm">{row.original.contactEmail || "—"}</span>
      ),
    },
    {
      id: "orgAdmins",
      header: "Org Admins",
      cell: ({ row }) => {
        const admins = row.original.orgAdmins || [];
        if (admins.length === 0) {
          return <span className="text-sm text-muted-foreground">—</span>;
        }
        return (
          <div className="flex items-center gap-1">
            <Users className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm">{admins.length} admin{admins.length !== 1 ? 's' : ''}</span>
          </div>
        );
      },
    },
    {
      id: "actions",
      enableHiding: false,
      cell: ({ row }) => (
        <OrganizationActionsCell
          org={row.original}
          onView={() => navigate(`/admin/organizations/${row.original.organizationId}`)}
          onEdit={() => handleEditOrg(row.original)}
          onEditSubscription={() => handleEditSubscription(row.original)}
          onDeleteSubscription={() => handleDeleteSubscription(row.original)}
          onViewSubscriptionTransactions={() => handleViewSubscriptionTransactions(row.original)}
          onOnboard={() => {
            setOnboardingOrgId(row.original.organizationId);
            setCustomPlanInvoiceResult(null);
            setOnboardDialogOpen(true);
          }}
        />
      ),
    },
  ];

  const table = useReactTable({
    data: organizations,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onGlobalFilterChange: setGlobalFilter,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter,
    },
    initialState: {
      pagination: {
        pageSize: 20,
      },
    },
  });

  if (error) {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Organizations</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-red-500">Error: {error}</div>
          <Button onClick={fetchOrganizations} className="mt-4">Try Again</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {preparingSubscriptionEdit && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 rounded-lg border bg-card px-8 py-6 shadow-lg">
            <RefreshIcon className="h-8 w-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Loading subscription…</p>
          </div>
        </div>
      )}
    <Card className="w-full">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Organizations</CardTitle>
            <CardDescription>Manage organizations and their subscriptions</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={fetchOrganizations} disabled={loading}>
              <RefreshIcon className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => {
              setOrgForm({ isActive: true });
              setCreateDialogOpen(true);
            }}>
              <Plus className="h-4 w-4 mr-2" />
              Add Organization
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Search and Filter */}
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search organizations..."
              value={globalFilter ?? ""}
              onChange={(e) => setGlobalFilter(e.target.value)}
              className="pl-9"
            />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                Columns <ChevronDown className="ml-2 h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {table.getAllColumns().filter((column) => column.getCanHide()).map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.id}
                  className="capitalize"
                  checked={column.getIsVisible()}
                  onCheckedChange={(value) => column.toggleVisibility(!!value)}
                >
                  {column.id}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Table */}
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {loading ? (
                  <PaginatedTableSkeleton rows={10} columns={columns.length} />
                ) : table.getRowModel().rows?.length ? (
                  table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id} data-state={row.getIsSelected() && "selected"}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={columns.length} className="h-24 text-center">
                      No organizations found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

        {/* Pagination */}
        <div className="flex items-center justify-between pt-4">
          <div className="text-sm text-muted-foreground">
            {table.getFilteredSelectedRowModel().rows.length} of {table.getFilteredRowModel().rows.length} row(s) selected.
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={loading || !table.getCanPreviousPage()}
            >
              Previous
            </Button>
            <span className="text-sm text-muted-foreground">
              Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.nextPage()}
              disabled={loading || !table.getCanNextPage()}
            >
              Next
            </Button>
          </div>
        </div>
      </CardContent>

      {/* Edit Organization Dialog */}
      <EditOrganizationDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        organization={orgForm}
        onSave={handleSaveOrganization}
        saving={saving}
        showOrgAdmins={true}
        orgAdmins={orgAdminUsers}
        onAddOrgAdmin={handleAddOrgAdmin}
        onRemoveOrgAdmin={handleRemoveOrgAdmin}
        orgAdminSearchQuery={orgAdminSearchQuery}
        onOrgAdminSearch={handleOrgAdminSearch}
        orgAdminSearchResults={orgAdminSearchResults}
        searchingOrgAdmins={searchingOrgAdmins}
        addingOrgAdmin={addingOrgAdmin || undefined}
      />

      {/* Create Organization Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Organization</DialogTitle>
            <DialogDescription>Add a new organization</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handleCreateOrganization(); }} className="space-y-4">
            <div>
              <label className="text-sm font-medium">Name *</label>
              <Input
                value={orgForm.name || ''}
                onChange={(e) => {
                  setOrgForm({ ...orgForm, name: e.target.value });
                  if (createOrgErrors.name) setCreateOrgErrors((prev) => ({ ...prev, name: undefined }));
                }}
                aria-invalid={!!createOrgErrors.name}
                required
                placeholder="Organization name"
              />
              {createOrgErrors.name ? (
                <p className="text-sm text-destructive mt-1" role="alert">{createOrgErrors.name}</p>
              ) : null}
            </div>
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">Active Status</label>
              <Switch
                checked={orgForm.isActive ?? true}
                onCheckedChange={(checked) => setOrgForm({ ...orgForm, isActive: checked })}
              />
            </div>
            <div>
              <label className="text-sm font-medium">Contact Email</label>
              <Input
                type="email"
                value={orgForm.contactEmail || ''}
                onChange={(e) => {
                  setOrgForm({ ...orgForm, contactEmail: e.target.value });
                  if (createOrgErrors.contactEmail) {
                    setCreateOrgErrors((prev) => ({ ...prev, contactEmail: undefined }));
                  }
                }}
                aria-invalid={!!createOrgErrors.contactEmail}
                placeholder="contact@example.com"
              />
              {createOrgErrors.contactEmail ? (
                <p className="text-sm text-destructive mt-1" role="alert">{createOrgErrors.contactEmail}</p>
              ) : null}
            </div>
            <div>
              <label className="text-sm font-medium">Contact Phone</label>
              <Input
                value={orgForm.contactPhone || ''}
                onChange={(e) => setOrgForm({ ...orgForm, contactPhone: e.target.value })}
                placeholder="+1 (555) 000-0000"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Address</label>
              <Input
                value={orgForm.address || ''}
                onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })}
                placeholder="123 Main St, City, State"
              />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" type="button">Cancel</Button>
              </DialogClose>
              <Button type="submit" disabled={saving}>
                {saving ? "Creating..." : "Create Organization"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Subscription Dialog */}
      <EditSubscriptionDialog
        open={editSubscriptionDialogOpen}
        onOpenChange={setEditSubscriptionDialogOpen}
        subscription={subForm}
        onSave={handleSaveSubscription}
        saving={saving}
        isEdit={!!editingSubscription}
        stripeSubscriptionId={editingSubscription?.stripeSubscriptionId ?? null}
        initialPlanType={editingSubscription?.planType ?? null}
      />

      {/* Onboard Customer Dialog */}
      <Dialog
        open={onboardDialogOpen}
        onOpenChange={(open) => {
          setOnboardDialogOpen(open);
          if (!open) {
            setOnboardingOrgId(null);
            setCustomPlanInvoiceResult(null);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Onboard Customer</DialogTitle>
            <DialogDescription>
              Create a trial subscription or custom plan for this organization after a demo call
            </DialogDescription>
          </DialogHeader>
          
          <Tabs defaultValue="trial" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="trial">Trial Subscription</TabsTrigger>
              <TabsTrigger value="custom">Custom Plan</TabsTrigger>
            </TabsList>
            
            {/* Trial Subscription Tab */}
            <TabsContent value="trial" className="space-y-4 mt-4">
              <div className="bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg">
                <p className="text-sm text-blue-900 dark:text-blue-100">
                  <strong>Trial Subscription:</strong> Create a free trial with limited duration and credits. 
                  Perfect for onboarding new customers after demo calls.
                </p>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="trial-credits">Credits *</Label>
                  <Input
                    id="trial-credits"
                    type="number"
                    min="1"
                    value={trialForm.credits}
                    onChange={(e) => setTrialForm({ ...trialForm, credits: parseInt(e.target.value) || 0 })}
                    placeholder="10"
                  />
                  <p className="text-xs text-muted-foreground mt-1">Number of report credits</p>
                </div>
                
                <div>
                  <Label htmlFor="trial-days">Trial Duration (Days) *</Label>
                  <Input
                    id="trial-days"
                    type="number"
                    min="1"
                    value={trialForm.days}
                    onChange={(e) => setTrialForm({ ...trialForm, days: parseInt(e.target.value) || 0 })}
                    placeholder="14"
                  />
                  <p className="text-xs text-muted-foreground mt-1">Trial period in days</p>
                </div>
                
                <div>
                  <Label htmlFor="trial-members">Member Limit</Label>
                  <Input
                    id="trial-members"
                    type="number"
                    min="1"
                    value={trialForm.memberLimit}
                    onChange={(e) => setTrialForm({ ...trialForm, memberLimit: parseInt(e.target.value) || 1 })}
                    placeholder="1"
                  />
                </div>
              </div>
              
              <div>
                <Label htmlFor="trial-description">Description (Optional)</Label>
                <Textarea
                  id="trial-description"
                  value={trialForm.description}
                  onChange={(e) => setTrialForm({ ...trialForm, description: e.target.value })}
                  placeholder="e.g., Post-demo trial for ABC Company"
                  rows={3}
                />
              </div>
              
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline" type="button">Cancel</Button>
                </DialogClose>
                <Button onClick={handleCreateTrial} disabled={saving || !trialForm.credits || !trialForm.days}>
                  {saving ? "Creating..." : "Create Trial"}
                </Button>
              </DialogFooter>
            </TabsContent>
            
            {/* Custom Plan Tab */}
            <TabsContent value="custom" className="space-y-4 mt-4">
              <div className="bg-purple-50 dark:bg-purple-950/20 p-4 rounded-lg">
                <p className="text-sm text-purple-900 dark:text-purple-100">
                  <strong>Custom Plan:</strong> Set <strong>Price</strong> to <strong>0</strong> for a free custom plan in
                  the app. With <strong>price &gt; 0</strong>, we create a real <strong>Stripe Subscription</strong> (see
                  Subscriptions in Stripe) and a <strong>hosted invoice</strong> to pay; billing period follows{' '}
                  <strong>Billing Period</strong> below (Yearly / Monthly / One-time).
                </p>
              </div>

              {customPlanInvoiceResult?.invoice_url ? (
                <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
                  <p className="text-sm text-muted-foreground">
                    Share this payment link with the customer. Access fully activates after successful payment (Stripe
                    webhook).
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      readOnly
                      value={customPlanInvoiceResult.invoice_url}
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => {
                        void navigator.clipboard.writeText(customPlanInvoiceResult.invoice_url || '');
                        toast.success('Payment link copied');
                      }}
                    >
                      Copy
                    </Button>
                  </div>
                  {customPlanInvoiceResult.invoice_id && (
                    <p className="text-xs text-muted-foreground">
                      Invoice ID: {customPlanInvoiceResult.invoice_id}
                    </p>
                  )}
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() =>
                      window.open(customPlanInvoiceResult.invoice_url, '_blank', 'noopener,noreferrer')
                    }
                  >
                    Open payment page
                  </Button>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <Label htmlFor="custom-plan-name">Plan Name *</Label>
                  <Input
                    id="custom-plan-name"
                    value={customPlanForm.planName}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, planName: e.target.value });
                    }}
                    placeholder="e.g., Enterprise Starter, Custom Package"
                  />
                </div>
                
                <div>
                  <Label htmlFor="custom-credits">Credits *</Label>
                  <Input
                    id="custom-credits"
                    type="number"
                    min="1"
                    value={customPlanForm.credits}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, credits: parseInt(e.target.value) || 0 });
                    }}
                    placeholder="50"
                  />
                </div>
                
                <div>
                  <Label htmlFor="custom-price">Price (USD) *</Label>
                  <Input
                    id="custom-price"
                    type="number"
                    min="0"
                    step="0.01"
                    value={customPlanForm.price}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, price: parseFloat(e.target.value) || 0 });
                    }}
                    placeholder="0.00"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    0 = free plan only; &gt; 0 = Stripe Subscription + pay link (pending until paid)
                  </p>
                </div>
                
                <div>
                  <Label htmlFor="custom-period">Billing Period</Label>
                  <Select
                    value={customPlanForm.period}
                    onValueChange={(value: 'yearly' | 'monthly' | 'one-time') => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, period: value });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="yearly">Yearly</SelectItem>
                      <SelectItem value="monthly">Monthly</SelectItem>
                      <SelectItem value="one-time">One-time</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                
                <div>
                  <Label htmlFor="custom-members">Member Limit</Label>
                  <Input
                    id="custom-members"
                    type="number"
                    min="1"
                    value={customPlanForm.memberLimit}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, memberLimit: parseInt(e.target.value) || 1 });
                    }}
                    placeholder="1"
                  />
                </div>
                
                <div>
                  <Label htmlFor="custom-start-date">Start Date (Optional)</Label>
                  <Input
                    id="custom-start-date"
                    type="date"
                    value={customPlanForm.startDate}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, startDate: e.target.value });
                    }}
                  />
                </div>
                
                <div>
                  <Label htmlFor="custom-end-date">End Date (Optional)</Label>
                  <Input
                    id="custom-end-date"
                    type="date"
                    value={customPlanForm.endDate}
                    onChange={(e) => {
                      setCustomPlanInvoiceResult(null);
                      setCustomPlanForm({ ...customPlanForm, endDate: e.target.value });
                    }}
                  />
                  <p className="text-xs text-muted-foreground mt-1">Auto-calculated if not set</p>
                </div>
              </div>
              
              <div>
                <Label htmlFor="custom-description">Description (Optional)</Label>
                <Textarea
                  id="custom-description"
                  value={customPlanForm.description}
                  onChange={(e) => {
                    setCustomPlanInvoiceResult(null);
                    setCustomPlanForm({ ...customPlanForm, description: e.target.value });
                  }}
                  placeholder="e.g., Custom enterprise plan for ABC Company with specific requirements"
                  rows={3}
                />
              </div>
              
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline" type="button">Cancel</Button>
                </DialogClose>
                {customPlanInvoiceResult?.invoice_url ? (
                  <Button type="button" onClick={() => setOnboardDialogOpen(false)}>
                    Done
                  </Button>
                ) : (
                  <Button
                    onClick={handleCreateCustomPlan}
                    disabled={
                      saving ||
                      !customPlanForm.planName?.trim() ||
                      !customPlanForm.credits ||
                      customPlanForm.credits < 1
                    }
                  >
                    {saving
                      ? 'Creating...'
                      : (Number(customPlanForm.price) || 0) > 0
                        ? 'Create subscription & invoice'
                        : 'Create Custom Plan'}
                  </Button>
                )}
              </DialogFooter>
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <Dialog open={transactionsDialogOpen} onOpenChange={setTransactionsDialogOpen}>
        <DialogContent className="flex max-h-[90vh] w-[min(96vw,1400px)] max-w-[min(96vw,1400px)] flex-col gap-4 overflow-hidden p-6 sm:max-w-[min(96vw,1400px)]">
          <DialogHeader className="shrink-0 space-y-1 pr-8 text-left">
            <DialogTitle className="text-xl">Subscription Transactions</DialogTitle>
            <DialogDescription>
              {selectedOrgForTransactions
                ? `Stripe transactions for ${selectedOrgForTransactions.name}`
                : 'Stripe transactions'}
            </DialogDescription>
          </DialogHeader>
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              <div className="min-h-0 flex-1 overflow-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-nowrap">Date</TableHead>
                      <TableHead className="whitespace-nowrap">Type</TableHead>
                      <TableHead className="min-w-[220px]">Description</TableHead>
                      <TableHead className="whitespace-nowrap">Amount</TableHead>
                      <TableHead className="whitespace-nowrap">Status</TableHead>
                      <TableHead className="whitespace-nowrap">Invoice</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactionsLoading ? (
                      <PaginatedTableSkeleton rows={10} columns={6} />
                    ) : orgSubscriptionTransactions.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                          No Stripe transactions found
                        </TableCell>
                      </TableRow>
                    ) : (
                      orgSubscriptionTransactions.map((t) => (
                        <TableRow key={t.transactionId}>
                          <TableCell className="align-top whitespace-nowrap">
                            {new Date(t.createdAt).toLocaleDateString()}
                          </TableCell>
                          <TableCell className="align-top capitalize whitespace-nowrap">
                            {t.type.replace('_', ' ')}
                          </TableCell>
                          <TableCell className="align-top max-w-md break-words">
                            {t.description || '-'}
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            {t.amount ? `$${t.amount.toFixed(2)}` : '-'}
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            <Badge variant={t.status === 'completed' ? 'default' : 'secondary'}>
                              {t.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            <StripeInvoiceLinkCell
                              stripeInvoiceUrl={t.stripeInvoiceUrl}
                              stripeInvoiceId={t.stripeInvoiceId}
                              urlLabel="View invoice"
                            />
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-2">
                <span className="text-sm text-muted-foreground">
                  Page {transactionsPage} of {transactionsTotalPages} ({transactionsTotal} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={transactionsLoading || transactionsPage <= 1 || !selectedOrgForTransactions}
                    onClick={() =>
                      selectedOrgForTransactions &&
                      fetchSubscriptionTransactionsForOrg(selectedOrgForTransactions, transactionsPage - 1)
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={transactionsLoading || transactionsPage >= transactionsTotalPages || !selectedOrgForTransactions}
                    onClick={() =>
                      selectedOrgForTransactions &&
                      fetchSubscriptionTransactionsForOrg(selectedOrgForTransactions, transactionsPage + 1)
                    }
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
        </DialogContent>
      </Dialog>

    </Card>
    </>
  );
}