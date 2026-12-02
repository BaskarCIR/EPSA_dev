import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { MoreHorizontal, Search as SearchIcon, RefreshCcw as RefreshIcon, UserPlus, Edit2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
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
import { getFirestore, collection, getDocs, doc, updateDoc, addDoc, Timestamp } from 'firebase/firestore';
import { listUsers, getUserById } from '@/services/userDirectory';
import { toast } from "sonner";
import { useAuth } from "@/contexts/auth-context";
import { api } from "@/lib/api";
import { UserRole, hasPendingOrgAdminRequest } from "@/lib/roles";
import { UserStatus } from "@/lib/user-status";
import { validateUserProfileFields, type UserProfileFieldErrors } from "@/schemas/userProfile";
import { clearFieldError } from "@/lib/validation";
import {
  approvedOrgJoinUserFields,
  shouldClearPendingOrgJoinOnAssign,
} from "@/lib/org-pending";

type User = {
  odcId: string;
  odcIdstring: string;
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  organizationName: string;
  organization?: { name?: string; id?: string };
  organizationId?: string;
  role: string;
  status: string;
  createdAt?: Timestamp;
  orgAdminRequest?: { status?: string } | null;
};

// User Edit Dialog Component
function UserEditDialog({ 
  userId, 
  open, 
  onOpenChange, 
  onSaved,
  organizations 
}: { 
  userId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
  organizations: { id: string; name: string }[];
}) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Record<string, any>>({});
  const [fieldErrors, setFieldErrors] = useState<UserProfileFieldErrors>({});
  const [sendApprovalEmail, setSendApprovalEmail] = useState(false);

  const fetchGenerationRef = useRef(0);

  useEffect(() => {
    if (!userId || !open) return;
    const generation = ++fetchGenerationRef.current;
    setLoading(true);
    setSendApprovalEmail(false);

    const fetchUserDetails = async () => {
      try {
        let found;
        try {
          found = await getUserById(userId);
        } catch (lookupErr: any) {
          if (lookupErr?.response?.status !== 404) throw lookupErr;
        }

        if (generation !== fetchGenerationRef.current) return;

        if (!found) {
          toast.error("User not found");
          onOpenChange(false);
          return;
        }

        const userData = found as unknown as User;
        if (generation !== fetchGenerationRef.current) return;
        setUser(userData);
        setForm({
          firstName: userData.firstName || "",
          lastName: userData.lastName || "",
          phoneNumber: userData.phoneNumber || "",
          email: userData.email || "",
          role: userData.role || "",
          status: userData.status || "",
          organizationId: userData.organizationId || userData.organization?.id || "_none",
        });
      } catch (err) {
        if (generation !== fetchGenerationRef.current) return;
        console.error(err);
        toast.error("Failed to fetch user details");
      } finally {
        if (generation === fetchGenerationRef.current) {
          setLoading(false);
        }
      }
    };

    void fetchUserDetails();
    return () => {
      fetchGenerationRef.current += 1;
    };
  }, [userId, open, onOpenChange]);

  useEffect(() => {
    if (form.status === 'active' && form.role && form.organizationId && form.organizationId !== '_none' && user?.status !== 'active') {
      setSendApprovalEmail(true);
    }
  }, [form.status, form.role, form.organizationId, user?.status]);

  const handleSave = async () => {
    if (!userId) return;

    const errors = validateUserProfileFields({
      firstName: form.firstName || '',
      lastName: form.lastName || '',
      email: form.email || '',
      phoneNumber: form.phoneNumber || '',
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);

    try {
      const db = getFirestore();
      // Resolve the Firestore doc id server-side (other users aren't readable from the client).
      const userDoc = { id: (await getUserById(userId)).docId };
      const organizationId = form.organizationId === "_none" ? "" : form.organizationId;
      const clearPendingOrgJoin = shouldClearPendingOrgJoinOnAssign(organizationId, form.status);
      await updateDoc(doc(db, 'users', userDoc.id), {
        ...form,
        firstName: String(form.firstName).trim(),
        lastName: String(form.lastName).trim(),
        email: String(form.email).trim(),
        phoneNumber: String(form.phoneNumber || '').trim(),
        organizationId,
        updatedAt: new Date().toISOString(),
        ...(clearPendingOrgJoin ? approvedOrgJoinUserFields() : {}),
      });

      toast.success("User updated successfully");

      if (sendApprovalEmail) {
        try {
          const response = await api.post('/user/send-approval-email', {
            user_id: userId,
            send_email: true
          });

          if (response.status === 200) {
            toast.success("Approval email sent to user");
          } else {
            toast.warning("User updated but email failed to send");
          }
        } catch (emailErr) {
          console.error("Failed to send approval email:", emailErr);
          toast.warning("User updated but email failed to send");
        }
      }

      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error("Failed to update user");
    } finally {
      setSaving(false);
    }
  };

  const ROLE_OPTIONS = [
    { value: "superadmin", label: "Super Admin" },
    { value: "orgAdmin", label: "Org Admin" },
    { value: "member", label: "Member" },
    { value: "default", label: "Default" },
  ];
  
  const STATUS_OPTIONS = [
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit User</DialogTitle>
          <DialogDescription>
            Make changes to the user's profile information below.
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="space-y-3">
            {[...Array(6)].map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : user ? (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); handleSave(); }}>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">First Name</label>
                <Input 
                  name="firstName" 
                  value={form.firstName} 
                  onChange={e => {
                    setForm({ ...form, firstName: e.target.value });
                    setFieldErrors((prev) => clearFieldError(prev, 'firstName'));
                  }}
                  aria-invalid={!!fieldErrors.firstName}
                  required 
                />
                {fieldErrors.firstName ? (
                  <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.firstName}</p>
                ) : null}
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Last Name</label>
                <Input 
                  name="lastName" 
                  value={form.lastName} 
                  onChange={e => {
                    setForm({ ...form, lastName: e.target.value });
                    setFieldErrors((prev) => clearFieldError(prev, 'lastName'));
                  }}
                  aria-invalid={!!fieldErrors.lastName}
                  required 
                />
                {fieldErrors.lastName ? (
                  <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.lastName}</p>
                ) : null}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <Input 
                name="email" 
                value={form.email} 
                onChange={e => {
                  setForm({ ...form, email: e.target.value });
                  setFieldErrors((prev) => clearFieldError(prev, 'email'));
                }}
                aria-invalid={!!fieldErrors.email}
                required 
                type="email" 
              />
              {fieldErrors.email ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.email}</p>
              ) : null}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Phone</label>
              <Input 
                name="phoneNumber" 
                value={form.phoneNumber} 
                onChange={e => {
                  setForm({ ...form, phoneNumber: e.target.value });
                  setFieldErrors((prev) => clearFieldError(prev, 'phoneNumber'));
                }}
                aria-invalid={!!fieldErrors.phoneNumber}
              />
              {fieldErrors.phoneNumber ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.phoneNumber}</p>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Role</label>
                <Select value={form.role} onValueChange={val => setForm({ ...form, role: val })}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLE_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Status</label>
                <Select value={form.status} onValueChange={val => setForm({ ...form, status: val })}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map(opt => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Organization</label>
              <Select 
                value={form.organizationId} 
                onValueChange={val => setForm({ ...form, organizationId: val })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">No Organization</SelectItem>
                  {organizations.map(org => (
                    <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center space-x-2 pt-2 pb-2 px-4 bg-green-50 dark:bg-green-950 rounded-md border border-green-200 dark:border-green-800">
              <Checkbox 
                id="send-approval-email" 
                checked={sendApprovalEmail} 
                onCheckedChange={(checked) => setSendApprovalEmail(!!checked)}
              />
              <label 
                htmlFor="send-approval-email" 
                className="text-sm font-medium leading-none cursor-pointer"
              >
                Send activation email to user
              </label>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" type="button">Cancel</Button>
              </DialogClose>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// User Create Dialog Component
function UserCreateDialog({ 
  open, 
  onOpenChange, 
  onCreated,
  organizations 
}: { 
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
  organizations: { id: string; name: string }[];
}) {
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<UserProfileFieldErrors>({});
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phoneNumber: "",
    role: "default",
    status: "active",
    organizationId: "_none",
  });

  const handleCreate = async () => {
    const errors = validateUserProfileFields({
      firstName: form.firstName,
      lastName: form.lastName,
      email: form.email,
      phoneNumber: form.phoneNumber,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const db = getFirestore();
      const usersRef = collection(db, 'users');
      
      const trimmedEmail = form.email.trim();
      const existingUser = await listUsers({ email: trimmedEmail });
      if (existingUser.length > 0) {
        toast.error("A user with this email already exists");
        setSaving(false);
        return;
      }

      const now = Timestamp.now();
      const createData = {
        ...form,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: trimmedEmail,
        phoneNumber: form.phoneNumber.trim(),
        organizationId: form.organizationId === "_none" ? "" : form.organizationId,
        userId: `manual_${Date.now()}`,
        createdAt: now,
        updatedAt: now,
      };
      await addDoc(usersRef, createData);

      toast.success("User created successfully");
      onCreated?.();
      onOpenChange(false);
      setForm({
        firstName: "",
        lastName: "",
        email: "",
        phoneNumber: "",
        role: "default",
        status: "active",
        organizationId: "_none",
      });
      setFieldErrors({});
    } catch (err) {
      console.error(err);
      toast.error("Failed to create user");
    } finally {
      setSaving(false);
    }
  };

  const ROLE_OPTIONS = [
    { value: "superadmin", label: "Super Admin" },
    { value: "orgAdmin", label: "Org Admin" },
    { value: "member", label: "Member" },
    { value: "default", label: "Default" },
  ];
  
  const STATUS_OPTIONS = [
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Create New User</DialogTitle>
          <DialogDescription>
            Add a new user to the platform.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); handleCreate(); }}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">First Name *</label>
              <Input 
                value={form.firstName} 
                onChange={e => {
                  setForm({ ...form, firstName: e.target.value });
                  setFieldErrors((prev) => clearFieldError(prev, 'firstName'));
                }}
                aria-invalid={!!fieldErrors.firstName}
                required 
                placeholder="John"
              />
              {fieldErrors.firstName ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.firstName}</p>
              ) : null}
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Last Name *</label>
              <Input 
                value={form.lastName} 
                onChange={e => {
                  setForm({ ...form, lastName: e.target.value });
                  setFieldErrors((prev) => clearFieldError(prev, 'lastName'));
                }}
                aria-invalid={!!fieldErrors.lastName}
                required 
                placeholder="Doe"
              />
              {fieldErrors.lastName ? (
                <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.lastName}</p>
              ) : null}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Email *</label>
            <Input 
              value={form.email} 
              onChange={e => {
                setForm({ ...form, email: e.target.value });
                setFieldErrors((prev) => clearFieldError(prev, 'email'));
              }}
              aria-invalid={!!fieldErrors.email}
              required 
              type="email" 
              placeholder="john@example.com"
            />
            {fieldErrors.email ? (
              <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.email}</p>
            ) : null}
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Phone</label>
            <Input 
              value={form.phoneNumber} 
              onChange={e => {
                setForm({ ...form, phoneNumber: e.target.value });
                setFieldErrors((prev) => clearFieldError(prev, 'phoneNumber'));
              }}
              aria-invalid={!!fieldErrors.phoneNumber}
              placeholder="+1 (555) 000-0000"
            />
            {fieldErrors.phoneNumber ? (
              <p className="text-xs text-destructive mt-1" role="alert">{fieldErrors.phoneNumber}</p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Role</label>
              <Select value={form.role} onValueChange={val => setForm({ ...form, role: val })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Status</label>
              <Select value={form.status} onValueChange={val => setForm({ ...form, status: val })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Organization</label>
            <Select 
              value={form.organizationId} 
              onValueChange={val => setForm({ ...form, organizationId: val })}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select organization (optional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_none">No Organization</SelectItem>
                {organizations.map(org => (
                  <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" type="button">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create User"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Action Cell Component (to avoid hooks in column definition)
function UserActionsCell({ 
  user, 
  onEdit, 
  onStatusChange 
}: { 
  user: User;
  onEdit: (userId: string) => void;
  onStatusChange: (userId: string, newStatus: string) => void;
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
        <DropdownMenuItem onClick={() => onEdit(user.odcId)}>
          <Edit2 className="mr-2 h-4 w-4" />
          Edit user
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {user.status === 'active' ? (
          <DropdownMenuItem 
            onClick={() => onStatusChange(user.odcId, 'inactive')}
            className="text-orange-600"
          >
            Deactivate user
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem 
            onClick={() => onStatusChange(user.odcId, 'active')}
            className="text-green-600"
          >
            Activate user
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [organizations, setOrganizations] = useState<{ id: string; name: string }[]>([]);
  const { user: currentUser } = useAuth();

  // Search and filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [orgFilter, setOrgFilter] = useState<string>("all");

  // Dialogs
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [statusChangeDialog, setStatusChangeDialog] = useState<{ open: boolean; userId: string; newStatus: string }>({
    open: false,
    userId: "",
    newStatus: "",
  });

  // Table state
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [rowSelection, setRowSelection] = useState({});

  // Fetch organizations for dropdown
  useEffect(() => {
    const fetchOrganizations = async () => {
      try {
        const db = getFirestore();
        const orgsRef = collection(db, 'organizations');
        const snapshot = await getDocs(orgsRef);
        const orgsData = snapshot.docs
          .map(doc => ({
            id: doc.id,
            name: doc.data().name || '',
            isActive: doc.data().isActive ?? true
          }))
          .filter(org => org.isActive);
        setOrganizations(orgsData);
      } catch (err) {
        console.error('Error fetching organizations:', err);
        toast.error('Could not load organizations for the create-user form.');
      }
    };
    fetchOrganizations();
  }, []);

  // Fetch all users
  const fetchUsers = useCallback(async () => {
    if (!currentUser) return;

    setLoading(true);
    setError(null);
    try {
      const allDirectoryUsers = await listUsers();

      const usersData = allDirectoryUsers.map(data => {
        return {
          odcId: data.userId || data.docId,
          odcIdstring: data.docId,
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          email: data.email || '',
          phoneNumber: data.phoneNumber || '',
          organizationName: data.organizationName || '',
          organizationId: data.organizationId || '',
          role: data.role || UserRole.DEFAULT,
          status: data.status || UserStatus.ACTIVE,
          organization: data.organization,
          createdAt: data.createdAt,
          orgAdminRequest: data.orgAdminRequest ?? null,
        } as User;
      });

      setAllUsers(usersData);
      setUsers(usersData);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : "Failed to fetch users";
      setError(errorMessage);
      toast.error("Failed to fetch users");
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Live filtering
  useEffect(() => {
    let filtered = [...allUsers];

    // Text search
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = filtered.filter(u => 
        u.email.toLowerCase().includes(query) ||
        u.firstName.toLowerCase().includes(query) ||
        u.lastName.toLowerCase().includes(query) ||
        `${u.firstName} ${u.lastName}`.toLowerCase().includes(query)
      );
    }

    // Role filter
    if (roleFilter !== "all") {
      filtered = filtered.filter(u => u.role === roleFilter);
    }

    // Status filter
    if (statusFilter !== "all") {
      filtered = filtered.filter(u => u.status === statusFilter);
    }

    // Organization filter
    if (orgFilter === "none") {
      filtered = filtered.filter(u => !u.organizationId && !u.organization?.id);
    } else if (orgFilter !== "all") {
      filtered = filtered.filter(u => u.organizationId === orgFilter || u.organization?.id === orgFilter);
    }

    setUsers(filtered);
  }, [searchQuery, roleFilter, statusFilter, orgFilter, allUsers]);

  // Handle status change
  const handleStatusChange = async () => {
    const { userId, newStatus } = statusChangeDialog;
    if (!userId) return;

    try {
      const db = getFirestore();
      const target = await getUserById(userId);

      if (target) {
        await updateDoc(doc(db, 'users', target.docId), {
          status: newStatus,
          updatedAt: new Date().toISOString()
        });
        toast.success(`User ${newStatus === 'active' ? 'activated' : 'deactivated'} successfully`);
        fetchUsers();
      }
    } catch (err) {
      toast.error("Failed to update user status");
    } finally {
      setStatusChangeDialog({ open: false, userId: "", newStatus: "" });
    }
  };

  // Column definitions
  const columns = useMemo<ColumnDef<User>[]>(() => [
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
      accessorKey: "fullName",
      header: "Name",
      cell: ({ row }) => {
        const firstName = row.original.firstName || "";
        const lastName = row.original.lastName || "";
        return (
          <div className="flex flex-col">
            <span className="font-medium">{`${firstName} ${lastName}`.trim() || "—"}</span>
            <span className="text-xs text-muted-foreground">{row.original.email}</span>
          </div>
        );
      },
    },
    {
      accessorKey: "role",
      header: "Role",
      cell: ({ row }) => {
        const role = row.getValue("role") as string;
        const roleLabels: Record<string, string> = {
          superadmin: "Super Admin",
          orgAdmin: "Org Admin",
          member: "Member",
          default: "Default",
        };
        return (
          <div className="flex flex-wrap gap-1">
            <Badge variant={role === "superadmin" ? "default" : "secondary"}>
              {roleLabels[role] || role}
            </Badge>
            {hasPendingOrgAdminRequest(row.original) && (
              <Badge variant="outline" title="Set the role to Org Admin to approve">
                Org admin requested
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.getValue("status") as string;
        return (
          <Badge variant={status === "active" ? "default" : "outline"} className={status === "active" ? "bg-green-500" : ""}>
            {status === "active" ? "Active" : "Inactive"}
          </Badge>
        );
      },
    },
    {
      accessorKey: "organizationName",
      header: "Organization",
      cell: ({ row }) => {
        const org = row.original.organization;
        const orgName = org?.name || row.original.organizationName;
        return <span className="text-sm">{orgName || "—"}</span>;
      },
    },
    {
      id: "actions",
      header: "Actions",
      enableHiding: false,
      cell: ({ row }) => (
        <UserActionsCell
          user={row.original}
          onEdit={(userId) => {
            setEditingUserId(userId);
            setEditDialogOpen(true);
          }}
          onStatusChange={(userId, newStatus) => {
            setStatusChangeDialog({ open: true, userId, newStatus });
          }}
        />
      ),
    },
  ], []);

  const table = useReactTable({
    data: users,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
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
          <CardTitle>Users</CardTitle>
          <CardDescription>Manage user accounts, roles, and status</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-red-500">Error: {error}</div>
          <Button onClick={fetchUsers} className="mt-4">Try Again</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Users</CardTitle>
            <CardDescription>Manage user accounts, roles, and status</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={fetchUsers} disabled={loading}>
              <RefreshIcon className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setCreateDialogOpen(true)}>
              <UserPlus className="h-4 w-4 mr-2" />
              Add User
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Search and Filters */}
        <div className="flex flex-col gap-4 mb-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <SearchIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by name or email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="w-full sm:w-[150px]">
                <SelectValue placeholder="Role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                <SelectItem value="superadmin">Super Admin</SelectItem>
                <SelectItem value="orgAdmin">Org Admin</SelectItem>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="default">Default</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[150px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
            <Select value={orgFilter} onValueChange={setOrgFilter}>
              <SelectTrigger className="w-full sm:w-[180px]">
                <SelectValue placeholder="Organization" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Organizations</SelectItem>
                <SelectItem value="none">No Organization</SelectItem>
                {organizations.map(org => (
                  <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="text-sm text-muted-foreground">
            Showing {users.length} of {allUsers.length} users
          </div>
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
                      No users found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
      </CardContent>
      <CardFooter className="flex items-center justify-between">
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
      </CardFooter>

      {/* Edit User Dialog */}
      <UserEditDialog
        userId={editingUserId}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        onSaved={fetchUsers}
        organizations={organizations}
      />

      {/* Create User Dialog */}
      <UserCreateDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={fetchUsers}
        organizations={organizations}
      />

      {/* Status Change Confirmation */}
      <AlertDialog open={statusChangeDialog.open} onOpenChange={(open) => !open && setStatusChangeDialog({ open: false, userId: "", newStatus: "" })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {statusChangeDialog.newStatus === 'active' ? 'Activate User' : 'Deactivate User'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {statusChangeDialog.newStatus === 'active' 
                ? 'This will allow the user to access the platform.'
                : 'This will prevent the user from accessing the platform.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStatusChange}>
              {statusChangeDialog.newStatus === 'active' ? 'Activate' : 'Deactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
