import { useState, useEffect } from "react";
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
import { ArrowUpDown, ChevronDown, Edit, Trash2, Search } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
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
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { toast } from "sonner";
import { stripeApi, PlanConfig, PlanFeature } from "@/lib/stripe";
import { getFirestore, doc, updateDoc, Timestamp } from "firebase/firestore";

interface PlanFormData {
  planName: string;
  planType: string;
  price: number; // in cents
  priceDisplay: string;
  priceDetail: string;
  period: string;
  creditsIncluded: number;
  creditTopUpPrice: number; // in cents
  reportPrice: number; // in cents
  features: PlanFeature[];
  memberLimit: number;
  reportLimit: number;
  isActive: boolean;
  isRecommended: boolean;
  description: string;
}

const defaultFormData: PlanFormData = {
  planName: "",
  planType: "basic",
  price: 0,
  priceDisplay: "Free",
  priceDetail: "",
  period: "year",
  creditsIncluded: 0,
  creditTopUpPrice: 2500, // $25
  reportPrice: 99900, // $999
  features: [],
  memberLimit: 1,
  reportLimit: 0,
  isActive: true,
  isRecommended: false,
  description: "",
};

const availableFeatures = [
  "Access to EPSA Platform",
  "LeadGen (Find Parcel)",
  "Constraints Map",
  "Map Data Access",
  "DDR Reports",
  "Report Credits",
  "Custom Logo in Reports",
  "Priority Support",
  "Advanced Analytics",
  "API Access",
  "Dedicated Account Manager",
  "Early Access to New Features",
  "24/7 Instant Support",
];

export default function AdminPlansPage() {
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'planName', desc: false }]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [globalFilter, setGlobalFilter] = useState("");
  
  // Dialog states
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanConfig | null>(null);
  const [formData, setFormData] = useState<PlanFormData>(defaultFormData);
  const [saving, setSaving] = useState(false);
  
  // Delete confirmation state
  const [deleteDialog, setDeleteDialog] = useState<{ open: boolean; plan: PlanConfig | null }>({ open: false, plan: null });

  useEffect(() => {
    fetchPlans();
  }, []);

  const fetchPlans = async () => {
    try {
      setLoading(true);
      const plansData = await stripeApi.getPlans(false); // Get all plans, including inactive
      setPlans(plansData);
    } catch (error) {
      console.error('Error fetching plans:', error);
      toast.error('Failed to fetch plans');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePlan = async () => {
    if (!editingPlan) return;
    if (!formData.planName.trim()) {
      toast.error("Plan name is required");
      return;
    }

    setSaving(true);
    try {
      const db = getFirestore();
      const planRef = doc(db, 'plan_configs', editingPlan.planId);
      
      await updateDoc(planRef, {
        planName: formData.planName,
        planType: formData.planType,
        price: formData.price,
        priceDisplay: formData.priceDisplay,
        priceDetail: formData.priceDetail,
        period: formData.period,
        creditsIncluded: formData.creditsIncluded,
        creditTopUpPrice: formData.creditTopUpPrice,
        reportPrice: formData.reportPrice,
        features: formData.features,
        memberLimit: formData.memberLimit,
        reportLimit: formData.reportLimit,
        isActive: formData.isActive,
        isRecommended: formData.isRecommended,
        description: formData.description,
        updatedAt: Timestamp.now(),
      });

      toast.success('Plan updated successfully');
      setIsEditDialogOpen(false);
      setEditingPlan(null);
      setFormData(defaultFormData);
      fetchPlans();
    } catch (error) {
      console.error('Error updating plan:', error);
      toast.error('Failed to update plan');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (plan: PlanConfig, newStatus: boolean) => {
    try {
      const db = getFirestore();
      const planRef = doc(db, 'plan_configs', plan.planId);
      await updateDoc(planRef, { 
        isActive: newStatus, 
        updatedAt: Timestamp.now() 
      });
      toast.success(`Plan ${newStatus ? 'activated' : 'deactivated'}`);
      fetchPlans();
    } catch (error) {
      console.error('Error updating plan status:', error);
      toast.error('Failed to update plan status');
    }
  };

  const handleEditClick = (plan: PlanConfig) => {
    setEditingPlan(plan);
    setFormData({
      planName: plan.planName,
      planType: plan.planType,
      price: plan.price,
      priceDisplay: plan.priceDisplay,
      priceDetail: plan.priceDetail,
      period: plan.period,
      creditsIncluded: plan.creditsIncluded,
      creditTopUpPrice: plan.creditTopUpPrice,
      reportPrice: plan.reportPrice,
      features: plan.features || [],
      memberLimit: plan.memberLimit,
      reportLimit: plan.reportLimit,
      isActive: plan.isActive,
      isRecommended: plan.isRecommended,
      description: plan.description || "",
    });
    setIsEditDialogOpen(true);
  };

  const handleFeatureToggle = (featureText: string, checked: boolean) => {
    if (checked) {
      setFormData(prev => ({
        ...prev,
        features: [...prev.features, { text: featureText, included: true }]
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        features: prev.features.filter(f => f.text !== featureText)
      }));
    }
  };

  const formatPrice = (priceInCents: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(priceInCents / 100);
  };

  const columns: ColumnDef<PlanConfig>[] = [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected()}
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
      accessorKey: "planName",
      header: ({ column }) => (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Name
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.getValue("planName")}</span>
          <span className="text-xs text-muted-foreground truncate max-w-[200px]">
            {row.original.description || "No description"}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "price",
      header: ({ column }) => (
        <Button
          variant="ghost"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          Price
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      ),
      cell: ({ row }) => {
        const plan = row.original;
        return (
          <div className="font-medium">
            {plan.priceDisplay} {plan.priceDetail}
          </div>
        );
      },
    },
    {
      accessorKey: "planType",
      header: "Type",
      cell: ({ row }) => (
        <Badge variant="outline">
          {row.getValue("planType")}
        </Badge>
      ),
    },
    {
      accessorKey: "creditsIncluded",
      header: "Credits",
      cell: ({ row }) => (
        <span>{row.getValue("creditsIncluded")} credits</span>
      ),
    },
    {
      accessorKey: "reportLimit",
      header: "Report Limit",
      cell: ({ row }) => {
        const limit = row.getValue("reportLimit") as number;
        return <span>{limit === 0 ? "Unlimited" : `${limit} reports`}</span>;
      },
    },
    {
      accessorKey: "features",
      header: "Features",
      cell: ({ row }) => {
        const features = row.original.features || [];
        const includedCount = features.filter(f => f.included).length;
        return (
          <span className="text-sm text-muted-foreground">
            {includedCount} features
          </span>
        );
      },
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => {
        const plan = row.original;
        return (
          <div className="flex items-center gap-2">
            <Switch
              checked={plan.isActive}
              onCheckedChange={(checked) => handleToggleStatus(plan, checked)}
            />
            <Badge variant={plan.isActive ? "default" : "secondary"}>
              {plan.isActive ? "Active" : "Inactive"}
            </Badge>
          </div>
        );
      },
    },
    {
      id: "actions",
      enableHiding: false,
      cell: ({ row }) => {
        const plan = row.original;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-8 w-8 p-0">
                <span className="sr-only">Open menu</span>
                <ChevronDown className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => handleEditClick(plan)}>
                <Edit className="mr-2 h-4 w-4" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem 
                onClick={() => setDeleteDialog({ open: true, plan })}
                className="text-red-600"
                disabled
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete (Disabled)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const table = useReactTable({
    data: plans,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      globalFilter,
    },
  });

  // Plan Form Dialog Content
  const PlanFormContent = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2">
          <label className="text-sm font-medium">Plan Name *</label>
          <Input
            value={formData.planName}
            onChange={(e) => setFormData(prev => ({ ...prev, planName: e.target.value }))}
            placeholder="Enter plan name"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Plan Type</label>
          <Select
            value={formData.planType}
            onValueChange={(value) => setFormData(prev => ({ ...prev, planType: value }))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="basic">Basic</SelectItem>
              <SelectItem value="premium">Premium</SelectItem>
              <SelectItem value="enterprise">Enterprise</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium">Period</label>
          <Select
            value={formData.period}
            onValueChange={(value) => setFormData(prev => ({ ...prev, period: value }))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="one-time">One-time</SelectItem>
              <SelectItem value="month">Monthly</SelectItem>
              <SelectItem value="year">Yearly</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-sm font-medium">Price (cents)</label>
          <Input
            type="number"
            value={formData.price}
            onChange={(e) => {
              const price = parseInt(e.target.value) || 0;
              setFormData(prev => ({ 
                ...prev, 
                price,
                priceDisplay: formatPrice(price)
              }));
            }}
            placeholder="0"
          />
          <p className="text-xs text-muted-foreground mt-1">
            Display: {formatPrice(formData.price)}
          </p>
        </div>
        <div>
          <label className="text-sm font-medium">Price Detail</label>
          <Input
            value={formData.priceDetail}
            onChange={(e) => setFormData(prev => ({ ...prev, priceDetail: e.target.value }))}
            placeholder="/year or /report"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Credits Included</label>
          <Input
            type="number"
            value={formData.creditsIncluded}
            onChange={(e) => setFormData(prev => ({ ...prev, creditsIncluded: parseInt(e.target.value) || 0 }))}
            placeholder="0"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Credit Top-up Price (cents)</label>
          <Input
            type="number"
            value={formData.creditTopUpPrice}
            onChange={(e) => setFormData(prev => ({ ...prev, creditTopUpPrice: parseInt(e.target.value) || 0 }))}
            placeholder="2500"
          />
          <p className="text-xs text-muted-foreground mt-1">
            {formatPrice(formData.creditTopUpPrice)} per credit
          </p>
        </div>
        <div>
          <label className="text-sm font-medium">Report Price (cents)</label>
          <Input
            type="number"
            value={formData.reportPrice}
            onChange={(e) => setFormData(prev => ({ ...prev, reportPrice: parseInt(e.target.value) || 0 }))}
            placeholder="99900"
          />
          <p className="text-xs text-muted-foreground mt-1">
            {formatPrice(formData.reportPrice)} per report
          </p>
        </div>
        <div>
          <label className="text-sm font-medium">Member Limit</label>
          <Input
            type="number"
            value={formData.memberLimit}
            onChange={(e) => setFormData(prev => ({ ...prev, memberLimit: parseInt(e.target.value) || 1 }))}
            placeholder="1"
          />
        </div>
        <div>
          <label className="text-sm font-medium">Report Limit</label>
          <Input
            type="number"
            value={formData.reportLimit}
            onChange={(e) => setFormData(prev => ({ ...prev, reportLimit: parseInt(e.target.value) || 0 }))}
            placeholder="0 = unlimited"
          />
        </div>
        <div className="flex items-center justify-between col-span-2">
          <label className="text-sm font-medium">Active Status</label>
          <Switch
            checked={formData.isActive}
            onCheckedChange={(checked) => setFormData(prev => ({ ...prev, isActive: checked }))}
          />
        </div>
        <div className="flex items-center justify-between col-span-2">
          <label className="text-sm font-medium">Recommended</label>
          <Switch
            checked={formData.isRecommended}
            onCheckedChange={(checked) => setFormData(prev => ({ ...prev, isRecommended: checked }))}
          />
        </div>
      </div>
      <div>
        <label className="text-sm font-medium">Description</label>
        <Textarea
          value={formData.description}
          onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
          placeholder="Enter plan description"
          rows={3}
        />
      </div>
      <div>
        <label className="text-sm font-medium">Features</label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto mt-2 p-3 border rounded-md">
          {availableFeatures.map((feature) => {
            const isIncluded = formData.features.some(f => f.text === feature && f.included);
            return (
            <div key={feature} className="flex items-center space-x-2">
              <Checkbox
                id={`feature-${feature}`}
                  checked={isIncluded}
                onCheckedChange={(checked) => handleFeatureToggle(feature, !!checked)}
              />
              <label htmlFor={`feature-${feature}`} className="text-sm cursor-pointer">
                {feature}
              </label>
            </div>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          {formData.features.filter(f => f.included).length} features selected
        </p>
      </div>
      <div className="bg-muted p-3 rounded-md">
        <p className="text-xs text-muted-foreground">
          <strong>Note:</strong> Stripe Price IDs are configured in environment variables, not in plan configurations.
        </p>
      </div>
    </div>
  );

  return (
    <Card className="w-full">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Plans Management</CardTitle>
            <CardDescription>Manage subscription plans and pricing from Firestore</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {/* Search and Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search plans..."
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
                      No plans found.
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

      {/* Edit Plan Dialog */}
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Plan</DialogTitle>
            <DialogDescription>
              Update plan details and features. Stripe Price IDs are managed via environment variables.
            </DialogDescription>
          </DialogHeader>
          <PlanFormContent />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button onClick={handleUpdatePlan} disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialog.open} onOpenChange={(open) => !open && setDeleteDialog({ open: false, plan: null })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Plan</AlertDialogTitle>
            <AlertDialogDescription>
              Plan deletion is disabled. Plans should be deactivated instead of deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Close</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
