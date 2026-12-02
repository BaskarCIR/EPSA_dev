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
import { ArrowUpDown, ChevronDown, Loader2 } from "lucide-react";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { stripeApi } from '@/lib/stripe';
import { Timestamp } from 'firebase/firestore';

const formatDate = (dateValue: string | Timestamp | null | undefined): string => {
  if (!dateValue) return '-';
  try {
    let date: Date;
    if (dateValue instanceof Timestamp) {
      date = dateValue.toDate();
    } else if (typeof dateValue === 'string') {
      date = new Date(dateValue);
    } else {
      return '-';
    }
    if (isNaN(date.getTime())) return '-';
    return date.toLocaleDateString();
  } catch {
    return '-';
  }
};

const calculateDaysLeft = (endValue: string | Timestamp | null | undefined): string => {
  if (!endValue) return '';
  try {
    let endDate: Date;
    if (endValue instanceof Timestamp) {
      endDate = endValue.toDate();
    } else if (typeof endValue === 'string') {
      endDate = new Date(endValue);
    } else {
      return '';
    }
    if (isNaN(endDate.getTime())) return '';
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const diffTime = endDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (!isNaN(diffDays) && diffDays >= 0) {
      return ` (${diffDays} days left)`;
    }
  } catch {
    return '';
  }
  return '';
};

type Subscription = {
  subscriptionId: string;
  organizationId: string;
  organizationName?: string;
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
  startDate: string | Timestamp;
  endDate: string | Timestamp;
  currentPeriodStart?: string | Timestamp;
  currentPeriodEnd?: string | Timestamp;
  createdAt: string | Timestamp;
  updatedAt: string | Timestamp;
  stripeSubscriptionId?: string;
  stripeCustomerId?: string;
};

export default function AdminSubscriptionsPage() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  useEffect(() => {
    const fetchSubscriptions = async () => {
      try {
        setLoading(true);
        const subsData = await stripeApi.listSubscriptions();
        
        // Transform API response to match our Subscription type
        const transformedSubs: Subscription[] = subsData.map((sub: any) => ({
          subscriptionId: sub.subscription_id || sub.subscriptionId || '',
          organizationId: sub.organization_id || sub.organizationId || '',
          organizationName: sub.organization_name || sub.organizationName || '',
          planType: sub.plan_type || sub.planType || 'basic',
          billingStatus: sub.billing_status || sub.billingStatus || 'inactive',
          isAutoRenew: sub.is_auto_renew ?? sub.isAutoRenew ?? false,
          isTrial: sub.is_trial ?? sub.isTrial ?? false,
          memberLimit: Number(sub.member_limit || sub.memberLimit || 0),
          period: sub.period || '',
          price: Number(sub.price || 0),
          customPrice: sub.custom_price || sub.customPrice,
          customCredits: sub.custom_credits || sub.customCredits,
          totalReportLimit: Number(sub.total_report_limit || sub.totalReportLimit || 0),
          usedReportLimit: sub.used_report_limit || sub.usedReportLimit,
          startDate: sub.start_date || sub.startDate || '',
          endDate: sub.end_date || sub.endDate || '',
          currentPeriodStart: sub.current_period_start || sub.currentPeriodStart,
          currentPeriodEnd: sub.current_period_end || sub.currentPeriodEnd,
          createdAt: sub.created_at || sub.createdAt || '',
          updatedAt: sub.updated_at || sub.updatedAt || '',
          stripeSubscriptionId: sub.stripe_subscription_id || sub.stripeSubscriptionId,
          stripeCustomerId: sub.stripe_customer_id || sub.stripeCustomerId,
        }));

        setSubscriptions(transformedSubs);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to fetch subscriptions';
        setError(errorMessage);
        toast.error('Failed to fetch subscriptions');
      } finally {
        setLoading(false);
      }
    };

    fetchSubscriptions();
  }, []);

  const columns: ColumnDef<Subscription>[] = [
    {
      accessorKey: "subscriptionId",
      header: "Subscription ID",
      cell: ({ row }) => <div className="font-medium">{row.getValue("subscriptionId")}</div>,
    },
    {
      accessorKey: "organizationName",
      header: "Organization",
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.getValue("organizationName") || 'N/A'}</div>
          <div className="text-xs text-muted-foreground">{row.original.organizationId}</div>
        </div>
      ),
    },
    {
      accessorKey: "planType",
      header: "Plan Type",
      cell: ({ row }) => (
        <span className="capitalize px-2 py-1 text-xs font-medium rounded bg-primary/20 text-primary">
          {row.getValue("planType")}
        </span>
      ),
    },
    {
      accessorKey: "billingStatus",
      header: "Status",
      cell: ({ row }) => {
        const status = row.getValue("billingStatus") as string;
        const isTrial = row.original.isTrial;
        const statusColors: Record<string, string> = {
          active: "bg-green-500/20 text-green-500",
          trialing: "bg-blue-500/20 text-blue-500",
          past_due: "bg-yellow-500/20 text-yellow-500",
          cancelled: "bg-gray-500/20 text-gray-500",
          incomplete: "bg-orange-500/20 text-orange-500",
          unpaid: "bg-red-500/20 text-red-500",
        };
        return (
          <div className="flex flex-col gap-1">
            <span className={`px-2 py-1 text-xs font-medium rounded ${
              statusColors[status] || "bg-gray-500/20 text-gray-500"
            }`}>
              {status}
            </span>
            {isTrial && (
              <span className="px-2 py-0.5 text-xs font-medium rounded bg-purple-500/20 text-purple-500">
                Trial
              </span>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "period",
      header: "Period",
      cell: ({ row }) => <div className="capitalize">{row.getValue("period")}</div>,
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
        const price = row.getValue("price") as number;
        const customPrice = row.original.customPrice;
        const planType = row.original.planType;
        // Prices are stored in cents, convert to dollars for display
        const displayPriceCents = planType === 'enterprise' && customPrice ? customPrice : price;
        const displayPriceDollars = displayPriceCents / 100;
        return <div>${displayPriceDollars.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>;
      },
    },
    {
      accessorKey: "memberLimit",
      header: "Member Limit",
      cell: ({ row }) => <div>{row.getValue("memberLimit")}</div>,
    },
    {
      accessorKey: "totalReportLimit",
      header: "Report Limit",
      cell: ({ row }) => <div>{row.getValue("totalReportLimit")}</div>,
    },
    {
      accessorKey: "isAutoRenew",
      header: "Auto Renew",
      cell: ({ row }) => <div>{row.getValue("isAutoRenew") ? "Yes" : "No"}</div>,
    },
    {
      accessorKey: "startDate",
      header: "Start Date",
      cell: ({ row }) => {
        const startValue = row.original.currentPeriodStart ?? row.getValue("startDate");
        return <div>{formatDate(startValue)}</div>;
      },
    },
    {
      accessorKey: "endDate",
      header: "End Date",
      cell: ({ row }) => {
        const endValue = row.getValue("endDate") as string | Timestamp;
        const currentPeriodEnd = row.original.currentPeriodEnd;
        const dateToUse = currentPeriodEnd || endValue;
        const formattedDate = formatDate(dateToUse);
        const remainingDays = calculateDaysLeft(dateToUse);
        return <div>{formattedDate}{remainingDays}</div>;
      },
    },
  ];

  const table = useReactTable({
    data: subscriptions,
    columns,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onColumnVisibilityChange: setColumnVisibility,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
    },
  });

  if (error && !loading) {
    return <div className="p-8 text-center text-destructive">{error}</div>;
  }

  return (
    <div className="w-full">
      <div className="flex items-center py-4">
        <Input
          placeholder="Filter by organization ID..."
          value={(table.getColumn("organizationId")?.getFilterValue() as string) ?? ""}
          onChange={(event) =>
            table.getColumn("organizationId")?.setFilterValue(event.target.value)
          }
          className="max-w-sm"
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="ml-auto">
              Columns <ChevronDown className="ml-2 h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {table
              .getAllColumns()
              .filter((column) => column.getCanHide())
              .map((column) => {
                return (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    className="capitalize"
                    checked={column.getIsVisible()}
                    onCheckedChange={(value) =>
                      column.toggleVisibility(!!value)
                    }
                  >
                    {column.id}
                  </DropdownMenuCheckboxItem>
                );
              })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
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
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-24 text-center">
                  No results.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-end space-x-2 py-4">
        {loading ? (
          <span className="text-sm text-muted-foreground flex items-center gap-2 mr-auto">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading subscriptions…
          </span>
        ) : null}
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
  );
}