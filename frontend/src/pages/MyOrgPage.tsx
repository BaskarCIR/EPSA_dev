import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { User, UserUpdate, getAllUsers, updateUser } from '../services/api';
import { cn } from '../lib/utils';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";
import { UserRole, RoleLabels, canChangeRoleOf, rolesAssignableBy } from '@/lib/roles';
import { UserStatus, statusLabels } from '@/lib/user-status';
import { LoadingScreen } from '@/components/loading-screen';
import { useAuth } from '@/contexts/auth-context';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
  getFilteredRowModel,
  ColumnFiltersState,
} from '@tanstack/react-table';
import { Search, Wallet, Loader2 } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getFirestore, getDoc, doc, updateDoc } from 'firebase/firestore';
import { stripeApi, WalletResponse } from '@/lib/stripe';
import { validateUserProfileFields } from '@/schemas/userProfile';
import { clearFieldError, type FieldErrors } from '@/lib/validation';
import { approvedOrgJoinUserFields } from '@/lib/org-pending';

// Helper function to format Firestore timestamp
const formatFirestoreDate = (date: any) => {
  if (!date) return 'N/A';
  // Handle Firestore Timestamp
  if (date.seconds) {
    return new Date(date.seconds * 1000).toLocaleDateString();
  }
  // Handle ISO string
  return new Date(date).toLocaleDateString();
};

export default function MyOrgPage() {
  const navigate = useNavigate();
  const { user, userRole } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState<UserUpdate>({});
  const [editFieldErrors, setEditFieldErrors] = useState<FieldErrors<'firstName' | 'lastName' | 'phoneNumber'>>({});
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [orgData, setOrgData] = useState<any>(null);
  const [subscriptionData, setSubscriptionData] = useState<any>(null);
  const [walletData, setWalletData] = useState<WalletResponse | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [pendingJoinRequests, setPendingJoinRequests] = useState<User[]>([]);
  const [joinRequestAction, setJoinRequestAction] = useState<{
    userId: string;
    type: 'approve' | 'reject';
  } | null>(null);
  const joinRequestActionRef = useRef<string | null>(null);

  // Check access: Only Enterprise plan org admins (or superadmins) can access
  useEffect(() => {
    const checkAccess = async () => {
      if (!user) {
        navigate("/", { replace: true });
        return;
      }

      // Superadmins always have access
      if (userRole === UserRole.SUPER_ADMIN) {
        setAccessChecked(true);
        return;
      }

      // Must be org admin
      if (userRole !== UserRole.ORG_ADMIN) {
        navigate("/no-access/unassigned-role", { replace: true });
        return;
      }

      // Check if user's organization has Enterprise plan
      try {
        const db = getFirestore();
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        const userData = userDoc.data();
        const orgId = userData?.organizationId;

        if (!orgId) {
          navigate("/no-access/no-organization-account", { replace: true });
          return;
        }

        const orgDoc = await getDoc(doc(db, 'organizations', orgId));
        if (!orgDoc.exists()) {
          navigate("/no-access/no-organization-account", { replace: true });
          return;
        }

        const orgDataTemp = orgDoc.data();
        const subscriptionId = orgDataTemp.subscriptionId;

        if (!subscriptionId) {
          // No subscription = Basic plan - not allowed
          navigate("/no-access/no-subscription", { replace: true });
          return;
        }

        const subscriptionDoc = await getDoc(doc(db, 'subscriptions', subscriptionId));
        if (!subscriptionDoc.exists()) {
          navigate("/no-access/no-subscription", { replace: true });
          return;
        }

        const subData = subscriptionDoc.data();
        const planType = subData.planType;

        // Only Enterprise plan is allowed
        if (planType !== 'enterprise') {
          navigate("/no-access/inactive-subscription", { 
            replace: true,
            state: { 
              reason: 'enterprise-only',
              message: 'This page is only available for Enterprise plan organizations. Please upgrade to Enterprise plan to access organization management features.'
            }
          });
          return;
        }

        // Access granted - Enterprise plan org admin
        setAccessChecked(true);
      } catch (err) {
        console.error('Error checking access:', err);
        navigate("/no-access/api-error", { replace: true });
      }
    };

    checkAccess();
  }, [user, userRole, navigate]);

  // Redirect if not authorized (before access check completes)
  if (!user || (userRole !== UserRole.SUPER_ADMIN && userRole !== UserRole.ORG_ADMIN)) {
    return <Navigate to="/" replace />;
  }

  // Don't render content until access is checked
  if (!accessChecked && userRole !== UserRole.SUPER_ADMIN) {
    return <LoadingScreen fullScreen={false} />;
  }

  const fetchGenerationRef = useRef(0);

  const fetchData = useCallback(async (generation: number) => {
    if (!user) return;
    try {
      setLoading(true);
      
      // Get all users first
      const allUsers = await getAllUsers();
      if (generation !== fetchGenerationRef.current) return;
      
      // Get organization data
      const db = getFirestore();
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      if (generation !== fetchGenerationRef.current) return;
      const userData = userDoc.data();
      const orgId = userData?.organizationId;

      if (orgId) {
        const orgDoc = await getDoc(doc(db, 'organizations', orgId));
        if (orgDoc.exists()) {
          const orgDataTemp = orgDoc.data();
          setOrgData({
            id: orgDoc.id,
            name: orgDataTemp.name || '',
            isActive: orgDataTemp.isActive ?? true,
            contactEmail: orgDataTemp.contactEmail,
            contactPhone: orgDataTemp.contactPhone,
            address: orgDataTemp.address,
            createdAt: orgDataTemp.createdAt,
            updatedAt: orgDataTemp.updatedAt,
            subscriptionId: orgDataTemp.subscriptionId
          });
          
          // Fetch subscription data if subscriptionId exists
          if (orgDataTemp.subscriptionId) {
            try {
              const subscriptionDoc = await getDoc(doc(db, 'subscriptions', orgDataTemp.subscriptionId));
              if (subscriptionDoc.exists()) {
                const subData = subscriptionDoc.data();
                setSubscriptionData({
                  subscriptionId: subscriptionDoc.id,
                  planType: subData.planType || 'basic',
                  billingStatus: subData.billingStatus || 'inactive',
                  isAutoRenew: subData.isAutoRenew ?? false,
                  isTrial: subData.isTrial ?? false,
                  memberLimit: subData.memberLimit || 0,
                  period: subData.period || '',
                  price: subData.price || 0,
                  customPrice: subData.customPrice || subData.price || 0,
                  customCredits: subData.customCredits || 0,
                  totalReportLimit: subData.totalReportLimit || 0,
                  usedReportLimit: subData.usedReportLimit || 0,
                  startDate: subData.currentPeriodStart ?? subData.startDate ?? '',
                  endDate: subData.currentPeriodEnd ?? subData.endDate ?? '',
                  currentPeriodStart: subData.currentPeriodStart ?? '',
                  currentPeriodEnd: subData.currentPeriodEnd ?? '',
                  createdAt: subData.createdAt || '',
                  updatedAt: subData.updatedAt || ''
                });
              }
            } catch (subErr) {
              console.error('Error fetching subscription data:', subErr);
            }
          } else {
            // No subscription = Basic plan
            setSubscriptionData({
              subscriptionId: '',
              planType: 'basic',
              billingStatus: 'active',
              isAutoRenew: false,
              isTrial: false,
              memberLimit: 1,
              period: 'free',
              price: 0,
              customPrice: 0,
              customCredits: 0,
              totalReportLimit: 0,
              usedReportLimit: 0,
              startDate: null,
              endDate: null,
              currentPeriodStart: null,
              currentPeriodEnd: null,
              createdAt: null,
              updatedAt: null
            });
          }
          
          // Fetch wallet data for Premium/Enterprise plans
          try {
            const walletData = await stripeApi.getMyWallet();
            setWalletData(walletData);
          } catch (err: any) {
            // Wallet might not exist for Basic plan, that's okay
            console.log('Wallet fetch error (may be normal for Basic plan):', err);
            setWalletData(null);
          }
        }
      }
      
      // Filter users based on role
      let filteredUsers = allUsers;
      let pendingUsers: User[] = [];

      if (userRole === UserRole.ORG_ADMIN) {
        // For org_admin, only show users from their organization and exclude superadmins
        if (orgId) {
          filteredUsers = allUsers.filter(u => 
            u.organizationId === orgId && 
            u.role !== UserRole.SUPER_ADMIN
          );
          pendingUsers = allUsers.filter(u =>
            u.requestedOrganizationId === orgId &&
            (
              (u.status || '').toLowerCase() === UserStatus.PENDING ||
              u.orgJoinApprovalStatus === 'pending'
            )
          );
        } else {
          filteredUsers = [];
          pendingUsers = [];
        }
      } else if (userRole === UserRole.SUPER_ADMIN) {
        // For superadmin, show users from the selected organization
        if (orgId) {
          filteredUsers = allUsers.filter(u => u.organizationId === orgId);
          pendingUsers = allUsers.filter(u =>
            u.requestedOrganizationId === orgId &&
            (
              (u.status || '').toLowerCase() === UserStatus.PENDING ||
              u.orgJoinApprovalStatus === 'pending'
            )
          );
        } else {
          filteredUsers = [];
          pendingUsers = [];
        }
      }
      
      if (generation !== fetchGenerationRef.current) return;
      setUsers(filteredUsers);
      setPendingJoinRequests(pendingUsers);
      
    } catch (err) {
      if (generation !== fetchGenerationRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to fetch data');
      toast.error("Failed to load data");
    } finally {
      if (generation === fetchGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [user, userRole]);

  const handleApproveJoinRequest = async (pendingUser: User) => {
    if (joinRequestActionRef.current === pendingUser.userId) return;
    joinRequestActionRef.current = pendingUser.userId;
    setJoinRequestAction({ userId: pendingUser.userId, type: 'approve' });
    try {
      const db = getFirestore();
      const orgId = orgData?.id;
      if (!orgId) throw new Error("Organization not loaded");
      await updateDoc(doc(db, 'users', pendingUser.userId), {
        organizationId: orgId,
        status: UserStatus.ACTIVE,
        role: 'member',
        ...approvedOrgJoinUserFields(),
        updatedAt: new Date().toISOString(),
      });
      setPendingJoinRequests((prev) => prev.filter((u) => u.userId !== pendingUser.userId));
      toast.success(`Approved ${pendingUser.email}`);
      reloadData();
    } catch (e: any) {
      toast.error("Failed to approve request", { description: e?.message || "Please try again." });
    } finally {
      joinRequestActionRef.current = null;
      setJoinRequestAction(null);
    }
  };

  const handleRejectJoinRequest = async (pendingUser: User) => {
    if (joinRequestActionRef.current === pendingUser.userId) return;
    joinRequestActionRef.current = pendingUser.userId;
    setJoinRequestAction({ userId: pendingUser.userId, type: 'reject' });
    try {
      const db = getFirestore();
      await updateDoc(doc(db, 'users', pendingUser.userId), {
        requestedOrganizationId: null,
        requestedOrganizationName: null,
        orgJoinApprovalStatus: 'rejected',
        status: UserStatus.INACTIVE,
        updatedAt: new Date().toISOString(),
      });
      setPendingJoinRequests((prev) => prev.filter((u) => u.userId !== pendingUser.userId));
      toast.success(`Rejected ${pendingUser.email}`);
      reloadData();
    } catch (e: any) {
      toast.error("Failed to reject request", { description: e?.message || "Please try again." });
    } finally {
      joinRequestActionRef.current = null;
      setJoinRequestAction(null);
    }
  };

  const reloadData = useCallback(() => {
    const generation = ++fetchGenerationRef.current;
    void fetchData(generation);
  }, [fetchData]);

  useEffect(() => {
    if (!user) return;
    const generation = ++fetchGenerationRef.current;
    void fetchData(generation);
    return () => {
      fetchGenerationRef.current += 1;
    };
  }, [user, fetchData]);

  const handleEditClick = (user: User) => {
    setEditingUser(user);
    setEditForm({
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email,
      phoneNumber: user.phoneNumber || '',
      organizationName: user.organizationName || '',
      organizationId: user.organizationId || '',
      role: user.role as UserRole,
      status: user.status as UserStatus || (user.isActive ? UserStatus.ACTIVE : UserStatus.INACTIVE)
    });
    setIsModalOpen(true);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    const field = name as 'firstName' | 'lastName' | 'phoneNumber';
    setEditForm(prev => ({ ...prev, [name]: value }));
    setEditFieldErrors((prev) => clearFieldError(prev, field));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const errors = validateUserProfileFields({
      firstName: editForm.firstName || '',
      lastName: editForm.lastName || '',
      phoneNumber: editForm.phoneNumber || '',
      requireEmail: false,
    });
    const { email: _e, organizationName: _o, ...relevantErrors } = errors;
    setEditFieldErrors(relevantErrors);
    if (Object.keys(relevantErrors).length > 0) return;
    
    setIsSaving(true);
    try {
      const payload = {
        ...editForm,
        firstName: (editForm.firstName || '').trim(),
        lastName: (editForm.lastName || '').trim(),
        phoneNumber: editForm.phoneNumber?.trim() || '',
      };
      const updatedUser = await updateUser(editingUser.userId, payload);
      setUsers(users.map(user => user.userId === updatedUser.userId ? updatedUser : user));
      setIsModalOpen(false);
      toast.success("User updated successfully");
    } catch (err) {
      toast.error("Failed to update user");
    } finally {
      setIsSaving(false);
    }
  };

  const getRoleBadgeStyle = (role: string) => {
    switch (role) {
      case UserRole.SUPER_ADMIN:
        return "bg-purple-500/20 text-purple-500";
      case UserRole.ORG_ADMIN:
        return "bg-blue-500/20 text-blue-500";
      case UserRole.MEMBER:
        return "bg-green-500/20 text-green-500";
      default:
        return "bg-gray-500/20 text-gray-500";
    }
  };

  const getStatusBadgeStyle = (status?: string) => {
    switch (status) {
      case UserStatus.ACTIVE:
        return "bg-green-500/20 text-green-500";
      case UserStatus.INACTIVE:
        return "bg-red-500/20 text-red-500";
      default:
        return "bg-gray-500/20 text-gray-500";
    }
  };

  // Define columns using column helper
  const columnHelper = createColumnHelper<User>();
  const columns = useMemo(() => [
    columnHelper.accessor('firstName', {
      header: 'Name',
      cell: info => (
        <div className="flex items-center gap-2">
          <Avatar className="h-8 w-8">
            <AvatarImage src={info.row.original.avatarUrl} />
            <AvatarFallback>
              {`${info.row.original.firstName.toUpperCase().charAt(0)} ${info.row.original.lastName.toUpperCase().charAt(0)}`}
            </AvatarFallback>
          </Avatar>
          <div>
            <div className="font-medium">{`${info.row.original.firstName} ${info.row.original.lastName}`}</div>
            <div className="text-sm text-muted-foreground">{info.row.original.email}</div>
          </div>
        </div>
      ),
      filterFn: (row, id, filterValue) => {
        const firstName = row.getValue(id) as string;
        const lastName = row.original.lastName as string;
        const fullName = `${firstName} ${lastName}`.toLowerCase();
        return fullName.includes(filterValue.toLowerCase());
      },
    }),
    columnHelper.accessor('phoneNumber', {
      header: 'Phone',
      cell: info => (
        <div className="text-muted-foreground">
          <span className="text-foreground">{info.getValue() || '-'}</span>
        </div>
      ),
      filterFn: (row, id, filterValue) => {
        const value = row.getValue(id) as string;
        return value?.toLowerCase().includes(filterValue.toLowerCase());
      },
    }),
    columnHelper.accessor('role', {
      header: 'Role',
      cell: info => (
        <span className={cn(
          "px-2 py-1 text-xs font-medium rounded",
          getRoleBadgeStyle(info.getValue())
        )}>
          {RoleLabels[info.getValue() as UserRole] || info.getValue()}
        </span>
      ),
      filterFn: (row, id, filterValue) => {
        const value = row.getValue(id) as string;
        return value.toLowerCase().includes(filterValue.toLowerCase());
      },
    }),
    columnHelper.accessor('status', {
      header: 'Status',
      cell: info => {
        const status = info.getValue() as UserStatus;
        return (
          <span className={cn(
            "px-2 py-1 text-xs font-medium rounded",
            getStatusBadgeStyle(status)
          )}>
            {statusLabels[status] || status || 'Unknown'}
          </span>
        );
      },
      filterFn: (row, id, filterValue) => {
        const value = row.getValue(id) as string;
        return value.toLowerCase().includes(filterValue.toLowerCase());
      },
    }),
    columnHelper.display({
      id: 'actions',
      header: 'Actions',
      cell: props => (
        <Button
          onClick={() => handleEditClick(props.row.original)}
          variant="outline"
          size="sm"
        >
          Edit
        </Button>
      ),
    }),
  ], []);

  // Initialize table
  const table = useReactTable({
    data: users,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    state: {
      columnFilters,
      globalFilter,
    },
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
  });

  // Get available roles based on user role (only a superadmin grants org admin)
  const getAvailableRoles = () => rolesAssignableBy(userRole);

  // Check if user can edit role: an org admin changes plain members only
  const canEditRole = (targetUser: User | null) =>
    !!targetUser && canChangeRoleOf(userRole, targetUser.role);

  if (loading) {
    return <LoadingScreen fullScreen={false} />;
  }

  if (error) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-2xl font-bold mb-2">Error</h2>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (!orgData) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h2 className="text-2xl font-bold mb-2">No Organization Found</h2>
          <p>Please contact your administrator to set up your organization.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-auto">
      <div className="p-8">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-bold">My Organization</h1>
          <Button onClick={reloadData} variant="outline">
            Refresh
          </Button>
        </div>
        
        <Tabs defaultValue="users" className="space-y-6">
          <TabsList>
            <TabsTrigger value="users">Users</TabsTrigger>
            <TabsTrigger value="requests">Join Requests</TabsTrigger>
            <TabsTrigger value="organization">Organization</TabsTrigger>
          </TabsList>

          <TabsContent value="users" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Team Members</CardTitle>
                <CardDescription>Manage your organization's team members</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-muted-foreground" />
                    <Input
                      placeholder="Search users..."
                      value={globalFilter ?? ''}
                      onChange={(e) => setGlobalFilter(e.target.value)}
                      className="max-w-sm"
                    />
                  </div>

                  <div className="rounded-md border">
                    <table className="w-full caption-bottom text-sm">
                      <thead className="[&_tr]:border-b">
                        {table.getHeaderGroups().map((headerGroup) => (
                          <tr key={headerGroup.id} className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted">
                            {headerGroup.headers.map((header) => (
                              <th key={header.id} className="h-12 px-4 text-left align-middle font-medium text-muted-foreground">
                                {header.isPlaceholder
                                  ? null
                                  : flexRender(
                                      header.column.columnDef.header,
                                      header.getContext()
                                    )}
                              </th>
                            ))}
                          </tr>
                        ))}
                      </thead>
                      <tbody className="[&_tr:last-child]:border-0">
                        {table.getRowModel().rows.length ? (
                          table.getRowModel().rows.map((row) => (
                            <tr
                              key={row.id}
                              className="border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted"
                            >
                              {row.getVisibleCells().map((cell) => (
                                <td key={cell.id} className="p-4 align-middle">
                                  {flexRender(
                                    cell.column.columnDef.cell,
                                    cell.getContext()
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={columns.length} className="h-24 text-center">
                              No results.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="requests" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Pending Join Requests</CardTitle>
                <CardDescription>
                  Users who registered and requested to join your organization.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {pendingJoinRequests.length === 0 ? (
                  <div className="text-sm text-muted-foreground">No pending requests.</div>
                ) : (
                  pendingJoinRequests.map((u) => {
                    const isRowBusy = joinRequestAction?.userId === u.userId;
                    const isApproving = isRowBusy && joinRequestAction?.type === 'approve';
                    const isRejecting = isRowBusy && joinRequestAction?.type === 'reject';
                    const actionsDisabled = joinRequestAction !== null;

                    return (
                    <div key={u.userId} className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-lg border p-4">
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {(u.firstName || u.lastName) ? `${u.firstName || ''} ${u.lastName || ''}`.trim() : u.email}
                        </div>
                        <div className="text-sm text-muted-foreground truncate">{u.email}</div>
                        <div className="text-xs text-muted-foreground">
                          Requested org: {u.requestedOrganizationName || '—'}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          disabled={actionsDisabled}
                          onClick={() => handleApproveJoinRequest(u)}
                        >
                          {isApproving ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                          ) : null}
                          {isApproving ? 'Approving…' : 'Approve'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionsDisabled}
                          onClick={() => handleRejectJoinRequest(u)}
                        >
                          {isRejecting ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                          ) : null}
                          {isRejecting ? 'Rejecting…' : 'Reject'}
                        </Button>
                      </div>
                    </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="organization" className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle>Organization Details</CardTitle>
                    <CardDescription>View and manage your organization's details</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/billing')}
                  >
                    View Billing & Plans
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="rounded-lg border p-4 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-lg">{orgData?.name || 'No organization'}</h3>
                      <p className="text-sm text-muted-foreground">
                        Organization Status: {orgData?.isActive ? 'Active' : 'Inactive'}
                      </p>
                    </div>
                    <Badge variant={orgData?.isActive ? 'default' : 'destructive'}>
                      {orgData?.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </Badge>
                  </div>
                </div>

                {/* Subsection Info */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Team Overview</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Total Members</span>
                        <span className="font-medium">{users.length}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Created Date</span>
                        <span className="font-medium">{formatFirestoreDate(orgData?.createdAt)}</span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Contact Information</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Email</span>
                        <span className="font-medium">{orgData?.contactEmail || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Phone</span>
                        <span className="font-medium">{orgData?.contactPhone || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Address</span>
                        <span className="font-medium">{orgData?.address || 'N/A'}</span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Organization Settings</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Organization ID</span>
                        <span className="font-medium">{orgData?.id || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Type</span>
                        <span className="font-medium">{orgData?.type || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Last Updated</span>
                        <span className="font-medium">{formatFirestoreDate(orgData?.updatedAt)}</span>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">Subscription Details</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Plan Type</span>
                        <Badge variant={
                          subscriptionData?.planType === 'premium' ? 'default' :
                          subscriptionData?.planType === 'enterprise' ? 'default' :
                          subscriptionData?.planType === 'trial' ? 'secondary' : 'outline'
                        }>
                          {subscriptionData?.planType === 'premium' ? 'Premium' :
                           subscriptionData?.planType === 'enterprise' ? 'Enterprise' :
                           subscriptionData?.planType === 'trial' ? 'Trial' :
                           subscriptionData?.planType === 'basic' ? 'Basic' : 'N/A'}
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Status</span>
                        <Badge variant={
                          subscriptionData?.billingStatus === 'active' || subscriptionData?.billingStatus === 'trialing' ? 'default' : 
                          subscriptionData?.billingStatus === 'past_due' ? 'destructive' : 'secondary'
                        }>
                          {subscriptionData?.billingStatus === 'trialing' ? 'Trialing' :
                           subscriptionData?.billingStatus === 'active' ? 'Active' :
                           subscriptionData?.billingStatus === 'past_due' ? 'Past Due' :
                           subscriptionData?.billingStatus === 'cancelled' ? 'Cancelled' :
                           subscriptionData?.billingStatus || 'N/A'}
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Period</span>
                        <Badge variant="outline">
                          {subscriptionData?.period === 'yearly' ? 'Yearly' :
                           subscriptionData?.period === 'monthly' ? 'Monthly' :
                           subscriptionData?.period === 'one-time' ? 'One-time' :
                           subscriptionData?.period === 'free' ? 'Free' :
                           subscriptionData?.period || 'N/A'}
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Price</span>
                        <span className="font-medium">
                          {subscriptionData?.planType === 'enterprise' && subscriptionData?.customPrice ? 
                            `$${(subscriptionData.customPrice / 100).toFixed(2)}` :
                            subscriptionData?.price ? 
                            `$${(subscriptionData.price / 100).toFixed(2)}` : 
                            subscriptionData?.planType === 'basic' ? 'Free' : 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Start Date</span>
                        <span className="font-medium">
                          {formatFirestoreDate(subscriptionData?.currentPeriodStart ?? subscriptionData?.startDate) || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">End Date</span>
                        <span className="font-medium">
                          {formatFirestoreDate(subscriptionData?.currentPeriodEnd ?? subscriptionData?.endDate) || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Auto Renew</span>
                        <Badge variant={subscriptionData?.isAutoRenew ? 'default' : 'secondary'}>
                          {subscriptionData?.isAutoRenew ? 'Yes' : 'No'}
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Trial</span>
                        <Badge variant={subscriptionData?.isTrial ? 'default' : 'secondary'}>
                          {subscriptionData?.isTrial ? 'Yes' : 'No'}
                        </Badge>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Member Limit</span>
                        <span className="font-medium">
                          {subscriptionData?.memberLimit || 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted-foreground">Credits Included</span>
                        <span className="font-medium">
                          {subscriptionData?.planType === 'enterprise' && subscriptionData?.customCredits ? 
                            subscriptionData.customCredits :
                            subscriptionData?.planType === 'premium' ? '360' :
                            subscriptionData?.planType === 'basic' ? '0' :
                            subscriptionData?.totalReportLimit || '0'}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                  
                  {/* Wallet/Credit Balance Card (for Premium/Enterprise) */}
                  {(subscriptionData?.planType === 'premium' || subscriptionData?.planType === 'enterprise') && (
                    <Card>
                      <CardHeader>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Wallet className="h-5 w-5" />
                            <CardTitle className="text-base">Credit Balance</CardTitle>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={reloadData}
                            className="text-xs"
                          >
                            Refresh
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-2">
                        {walletData ? (
                          <>
                            <div className="flex justify-between items-center">
                              <span className="text-sm text-muted-foreground">Available Credits</span>
                              <span className="text-2xl font-bold text-[#2DA9DE]">{walletData.credits}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-sm text-muted-foreground">Total Earned</span>
                              <span className="font-medium">{walletData.totalCreditsEarned}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-sm text-muted-foreground">Total Used</span>
                              <span className="font-medium">{walletData.totalCreditsUsed}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-sm text-muted-foreground">Last Top-up</span>
                              <span className="font-medium">
                                {walletData.lastTopUp ? formatFirestoreDate(new Date(walletData.lastTopUp)) : 'Never'}
                              </span>
                            </div>
                            {walletData.credits < 10 && (
                              <div className="mt-4 p-3 bg-orange-500/10 border border-orange-500/20 rounded-lg">
                                <p className="text-sm text-orange-500">
                                  Low credit balance. Consider topping up to continue generating reports.
                                </p>
                                <Button
                                  size="sm"
                                  className="mt-2"
                                  onClick={() => navigate('/billing')}
                                >
                                  Top Up Credits
                                </Button>
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="text-sm text-muted-foreground">
                            Loading wallet data...
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Edit User</DialogTitle>
              <DialogDescription>
                Make changes to the user's profile information below.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="firstName">First Name</Label>
                  <Input
                    id="firstName"
                    name="firstName"
                    value={editForm.firstName}
                    onChange={handleInputChange}
                    aria-invalid={!!editFieldErrors.firstName}
                  />
                  {editFieldErrors.firstName ? (
                    <p className="text-sm text-destructive" role="alert">{editFieldErrors.firstName}</p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Last Name</Label>
                  <Input
                    id="lastName"
                    name="lastName"
                    value={editForm.lastName}
                    onChange={handleInputChange}
                    aria-invalid={!!editFieldErrors.lastName}
                  />
                  {editFieldErrors.lastName ? (
                    <p className="text-sm text-destructive" role="alert">{editFieldErrors.lastName}</p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={editForm.email}
                    onChange={handleInputChange}
                    disabled
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phoneNumber">Phone Number</Label>
                  <Input
                    id="phoneNumber"
                    name="phoneNumber"
                    value={editForm.phoneNumber}
                    onChange={handleInputChange}
                    aria-invalid={!!editFieldErrors.phoneNumber}
                  />
                  {editFieldErrors.phoneNumber ? (
                    <p className="text-sm text-destructive" role="alert">{editFieldErrors.phoneNumber}</p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="role">Role</Label>
                  <Select
                    value={editForm.role}
                    onValueChange={(value) => setEditForm(prev => ({ ...prev, role: value }))}
                    disabled={!canEditRole(editingUser)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select a role" />
                    </SelectTrigger>
                    <SelectContent>
                      {getAvailableRoles().map((role) => (
                        <SelectItem key={role} value={role}>
                          {RoleLabels[role as UserRole]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="status">Status</Label>
                  <Select
                    value={editForm.status}
                    onValueChange={(value) => setEditForm(prev => ({ ...prev, status: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select a status" />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.values(UserStatus).map((status) => (
                        <SelectItem key={status} value={status}>
                          {statusLabels[status as UserStatus]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex justify-end gap-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
} 