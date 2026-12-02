import { useState, useEffect, useMemo } from "react";
import {
  RefreshCcw,
  Calendar,
  Building2,
  TrendingUp,
  Database,
  Layers,
  User,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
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
import { toast } from "sonner";
import { api } from "@/lib/api";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

// EPSA Brand Colors
const COLORS = {
  primary: "#2DA9DE",
  secondary: "#1E88C7",
  parcel: "#2DA9DE",
  warning: "#FF9800",
  muted: "#6B7280",
};

// Date range options
const DATE_RANGES = [
  { label: "Last 7 Days", value: "7d" },
  { label: "Last 30 Days", value: "30d" },
  { label: "Last 90 Days", value: "90d" },
  { label: "This Month", value: "month" },
  { label: "All Time", value: "all" },
  { label: "Custom", value: "custom" },
];

interface UsageSummary {
  total_parcel_credits: number;
  parcel_requests: number;
  daily_average_parcels: number;
  date_range: {
    start: string | null;
    end: string | null;
    days: number;
  };
}

interface Organization {
  id: string;
  name: string;
  isActive: boolean;
}

interface OrganizationUsage {
  organization_id: string;
  organization_name: string;
  parcel_credits: number;
  parcel_requests: number;
}

interface UserUsage {
  user_id: string | null;
  user_email: string | null;
  parcel_credits: number;
  last_active: string | null;
}

interface TimelineData {
  date: string;
  parcel_credits: number;
}

// Quota limits (these could be fetched from config in the future)
const QUOTA_LIMITS = {
  parcel: 46495,
};

export default function AdminApiCreditsPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [orgDetailsLoading, setOrgDetailsLoading] = useState(false);
  const [dateRange, setDateRange] = useState("30d");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [selectedOrg, setSelectedOrg] = useState<string>("all");

  // Data state
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [orgUsageList, setOrgUsageList] = useState<OrganizationUsage[]>([]);
  const [userUsageList, setUserUsageList] = useState<UserUsage[]>([]);
  const [timeline, setTimeline] = useState<TimelineData[]>([]);
  const [selectedOrgDetails, setSelectedOrgDetails] = useState<{
    organization: Organization;
    totals: { parcel_credits: number };
  } | null>(null);

  // Calculate date range
  const { startDate, endDate } = useMemo(() => {
    const now = new Date();
    let start: Date | null = null;
    let end: Date | null = null;

    switch (dateRange) {
      case "7d":
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        end = now;
        break;
      case "30d":
        start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        end = now;
        break;
      case "90d":
        start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
        end = now;
        break;
      case "month":
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = now;
        break;
      case "custom":
        if (customStartDate) start = new Date(customStartDate);
        if (customEndDate) end = new Date(customEndDate);
        break;
    }

    return {
      startDate: start ? start.toISOString().split("T")[0] : undefined,
      endDate: end ? end.toISOString().split("T")[0] : undefined,
    };
  }, [dateRange, customStartDate, customEndDate]);

  // Fetch all data
  const fetchData = async () => {
    setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (startDate) params.append("start_date", startDate);
      if (endDate) params.append("end_date", endDate);

      // Fetch summary, organizations list, and timeline in parallel
      const [summaryRes, orgsRes, orgUsageRes, timelineRes] = await Promise.all(
        [
          api.get(`/admin/reportall-usage/summary?${params.toString()}`),
          api.get("/admin/reportall-usage/all-organizations"),
          api.get(`/admin/reportall-usage/organizations?${params.toString()}`),
          api.get(
            `/admin/reportall-usage/timeline?${params.toString()}&granularity=day`
          ),
        ]
      );

      setSummary(summaryRes.data.data);
      setOrganizations(orgsRes.data.data || []);
      setOrgUsageList(orgUsageRes.data.data || []);
      setTimeline(timelineRes.data.data || []);

      // If an organization is selected, fetch its details
      if (selectedOrg && selectedOrg !== "all") {
        await fetchOrgDetails(selectedOrg, params.toString());
      } else {
        setUserUsageList([]);
        setSelectedOrgDetails(null);
      }
    } catch (err) {
      console.error("Error fetching API credits data:", err);
      toast.error("Failed to load API credits data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const fetchOrgDetails = async (orgId: string, params: string) => {
    setOrgDetailsLoading(true);
    try {
      const res = await api.get(
        `/admin/reportall-usage/organization/${orgId}?${params}`
      );
      const data = res.data.data;
      setSelectedOrgDetails({
        organization: data.organization,
        totals: data.totals,
      });
      setUserUsageList(data.users || []);
    } catch (err) {
      console.error("Error fetching organization details:", err);
    } finally {
      setOrgDetailsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [startDate, endDate]);

  useEffect(() => {
    if (selectedOrg && selectedOrg !== "all" && !loading) {
      const params = new URLSearchParams();
      if (startDate) params.append("start_date", startDate);
      if (endDate) params.append("end_date", endDate);
      fetchOrgDetails(selectedOrg, params.toString());
    } else if (selectedOrg === "all") {
      setUserUsageList([]);
      setSelectedOrgDetails(null);
    }
  }, [selectedOrg]);

  // Calculate percentages
  const parcelPercentage = summary
    ? Math.min((summary.total_parcel_credits / QUOTA_LIMITS.parcel) * 100, 100)
    : 0;

  // Format relative time
  const formatRelativeTime = (dateStr: string | null) => {
    if (!dateStr) return "Never";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-10 w-32" />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <Database className="h-8 w-8 text-primary" />
            API Credits Usage
          </h1>
          <p className="text-muted-foreground">
            Track ReportAll API consumption by organization and user
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchData}
          disabled={refreshing}
        >
          <RefreshCcw
            className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row items-start md:items-end gap-4">
            {/* Organization Selector */}
            <div className="flex-1 min-w-[200px]">
              <Label className="flex items-center gap-2 mb-2">
                <Building2 className="h-4 w-4" />
                Organization
              </Label>
              <Select value={selectedOrg} onValueChange={setSelectedOrg}>
                <SelectTrigger>
                  <SelectValue placeholder="Select organization" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Organizations</SelectItem>
                  {organizations.map((org) => (
                    <SelectItem key={org.id} value={org.id}>
                      {org.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Date Range */}
            <div className="flex-1 min-w-[200px]">
              <Label className="flex items-center gap-2 mb-2">
                <Calendar className="h-4 w-4" />
                Date Range
              </Label>
              <Select value={dateRange} onValueChange={setDateRange}>
                <SelectTrigger>
                  <SelectValue placeholder="Select range" />
                </SelectTrigger>
                <SelectContent>
                  {DATE_RANGES.map((range) => (
                    <SelectItem key={range.value} value={range.value}>
                      {range.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {dateRange === "custom" && (
              <>
                <div className="flex-1 min-w-[150px]">
                  <Label className="mb-2 block">Start Date</Label>
                  <Input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                  />
                </div>
                <div className="flex-1 min-w-[150px]">
                  <Label className="mb-2 block">End Date</Label>
                  <Input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Quota Progress Card */}
      <Card className="border-l-4 border-l-[#2DA9DE]">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#2DA9DE]" />
              Parcels Used
            </CardTitle>
            <Badge
              variant={parcelPercentage > 80 ? "destructive" : "secondary"}
            >
              {parcelPercentage.toFixed(1)}%
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <Progress value={parcelPercentage} className="h-3 mb-2" />
          <div className="flex justify-between text-sm">
            <span className="text-2xl font-bold">
              {summary?.total_parcel_credits.toLocaleString() || 0}
            </span>
            <span className="text-muted-foreground">
              / {QUOTA_LIMITS.parcel.toLocaleString()}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Summary Stats */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Total Requests</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {(summary?.parcel_requests || 0).toLocaleString()}
            </div>
            <p className="text-xs text-muted-foreground">API calls made</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Daily Average
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {summary?.daily_average_parcels || 0}
            </div>
            <p className="text-xs text-muted-foreground">Credits per day</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Time Period</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {summary?.date_range?.days || 0}
            </div>
            <p className="text-xs text-muted-foreground">Days tracked</p>
          </CardContent>
        </Card>
      </div>

      {/* Timeline Chart */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" />
            Usage Timeline
          </CardTitle>
          <CardDescription>Daily parcel credit consumption</CardDescription>
        </CardHeader>
        <CardContent>
          {timeline.length > 0 ? (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={timeline}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value) => {
                    const date = new Date(value);
                    return `${(date.getMonth() + 1)
                      .toString()
                      .padStart(2, "0")}/${date
                      .getDate()
                      .toString()
                      .padStart(2, "0")}`;
                  }}
                />
                <YAxis />
                <Tooltip
                  labelFormatter={(value) =>
                    new Date(value).toLocaleDateString()
                  }
                />
                <Legend />
                <Bar
                  dataKey="parcel_credits"
                  name="Parcel Credits"
                  fill={COLORS.parcel}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[300px] text-muted-foreground">
              <p>No usage data available for the selected period</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Organization / User Breakdown */}
      {selectedOrg === "all" ? (
        // Show all organizations
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              Usage by Organization
            </CardTitle>
            <CardDescription>
              Click an organization to see user breakdown
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Organization</TableHead>
                    <TableHead className="text-right">Parcel Credits</TableHead>
                    <TableHead className="text-right">Requests</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {refreshing ? (
                    <PaginatedTableSkeleton rows={8} columns={3} />
                  ) : orgUsageList.length > 0 ? (
                  orgUsageList.map((org) => (
                    <TableRow
                      key={org.organization_id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => setSelectedOrg(org.organization_id)}
                    >
                      <TableCell className="font-medium">
                        {org.organization_name}
                      </TableCell>
                      <TableCell className="text-right font-bold">
                        {org.parcel_credits.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        {org.parcel_requests.toLocaleString()}
                      </TableCell>
                    </TableRow>
                  ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground h-[200px]">
                        No organization usage data available
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
          </CardContent>
        </Card>
      ) : (
        // Show selected organization's user breakdown
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <User className="h-5 w-5 text-primary" />
                  User Breakdown: {selectedOrgDetails?.organization.name}
                </CardTitle>
                <CardDescription>
                  Usage by individual users in this organization
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedOrg("all")}
              >
                View All Orgs
              </Button>
            </div>
            {selectedOrgDetails && (
              <div className="flex gap-4 mt-4">
                <Badge
                  variant="outline"
                  className="text-[#2DA9DE] border-[#2DA9DE]"
                >
                  Total Parcel Credits:{" "}
                  {selectedOrgDetails.totals.parcel_credits.toLocaleString()}
                </Badge>
              </div>
            )}
          </CardHeader>
          <CardContent>
            <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User Email</TableHead>
                    <TableHead className="text-right">Parcel Credits</TableHead>
                    <TableHead className="text-right">Last Active</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orgDetailsLoading || refreshing ? (
                    <PaginatedTableSkeleton rows={8} columns={3} />
                  ) : userUsageList.length > 0 ? (
                  userUsageList.map((user, index) => (
                    <TableRow key={user.user_email || index}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          {user.user_email || "Unknown"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-bold">
                        {user.parcel_credits.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1 text-muted-foreground">
                          <Clock className="h-3 w-3" />
                          {formatRelativeTime(user.last_active)}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground h-[200px]">
                        No user usage data available for this organization
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
