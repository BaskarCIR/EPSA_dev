import { useState, useEffect, useMemo } from "react";
import { 
  Users, 
  Building2, 
  FolderKanban, 
  FileText, 
  TrendingUp, 
  Download,
  Calendar,
  RefreshCcw,
  Activity,
  UserCheck,
  UserX,
  Sparkles,
  BarChart3,
  PieChart as PieChartIcon,
  Clock,
  Rocket
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { api } from "@/lib/api";
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Area,
  AreaChart,
} from "recharts";

// EPSA Brand Colors
const COLORS = {
  primary: '#2DA9DE',
  secondary: '#1E88C7',
  accent: '#00C853',
  warning: '#FF9800',
  error: '#F44336',
  purple: '#9C27B0',
  teal: '#009688',
  indigo: '#3F51B5',
};

const CHART_COLORS = [COLORS.primary, COLORS.accent, COLORS.warning, COLORS.purple, COLORS.teal, COLORS.indigo];

interface AnalyticsData {
  platform_start_date: string | null;
  total_users: number;
  active_users: number;
  inactive_users: number;
  total_organizations: number;
  active_organizations: number;
  total_projects: number;
  total_reports: number;
  completed_reports: number;
  users_by_role: Record<string, number>;
  users_by_status: Record<string, number>;
  projects_by_type: Record<string, number>;
  users_over_time: Array<{ month: string; count: number }>;
  projects_over_time: Array<{ month: string; count: number }>;
  reports_over_time: Array<{ month: string; count: number }>;
  top_organizations: Array<{ id: string; name: string; userCount: number; projectCount: number; isActive: boolean }>;
  recent_activity: Array<{ type: string; date: string; description: string; icon: string }>;
  growth_metrics: {
    new_users_last_7_days: number;
    new_users_last_30_days: number;
    new_projects_last_7_days: number;
    new_projects_last_30_days: number;
    user_growth_rate: number;
    project_growth_rate: number;
  };
}

// Quick date range options
const DATE_RANGES = [
  { label: "All Time", value: "all" },
  { label: "Last 7 Days", value: "7d" },
  { label: "Last 30 Days", value: "30d" },
  { label: "Last 90 Days", value: "90d" },
  { label: "Last 6 Months", value: "6m" },
  { label: "Last Year", value: "1y" },
  { label: "Custom", value: "custom" },
];

export default function AdminAnalyticsPage() {
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [dateRange, setDateRange] = useState("all");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");

  // Calculate date range based on selection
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
      case "6m":
        start = new Date(now.getTime() - 180 * 24 * 60 * 60 * 1000);
        end = now;
        break;
      case "1y":
        start = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
        end = now;
        break;
      case "custom":
        if (customStartDate) start = new Date(customStartDate);
        if (customEndDate) end = new Date(customEndDate);
        break;
    }

    return {
      startDate: start ? start.toISOString().split('T')[0] : undefined,
      endDate: end ? end.toISOString().split('T')[0] : undefined,
    };
  }, [dateRange, customStartDate, customEndDate]);

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const response = await api.get(`/analytics/metrics?${params.toString()}`);
      setAnalytics(response.data);
    } catch (err) {
      console.error("Error fetching analytics:", err);
      toast.error("Failed to load analytics data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, [startDate, endDate]);

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const params = new URLSearchParams();
      if (startDate) params.append('start_date', startDate);
      if (endDate) params.append('end_date', endDate);

      const response = await api.get(`/analytics/download-report?${params.toString()}`, {
        responseType: 'blob',
      });

      // Create download link
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      
      // Generate filename
      const dateStr = new Date().toISOString().split('T')[0];
      let filename = `EPSA_Analytics_Report_${dateStr}.pdf`;
      if (startDate && endDate) {
        filename = `EPSA_Analytics_Report_${startDate}_to_${endDate}.pdf`;
      }
      
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success("Report downloaded successfully!");
    } catch (err) {
      console.error("Error downloading report:", err);
      toast.error("Failed to download report");
    } finally {
      setDownloading(false);
    }
  };

  // Transform data for charts
  const roleChartData = useMemo(() => {
    if (!analytics?.users_by_role) return [];
    return Object.entries(analytics.users_by_role).map(([name, value]) => ({
      name: name.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase()),
      value,
    }));
  }, [analytics]);

  const projectTypeData = useMemo(() => {
    if (!analytics?.projects_by_type) return [];
    return Object.entries(analytics.projects_by_type).map(([name, value]) => ({
      name: name.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase()),
      value,
    }));
  }, [analytics]);

  // Combined trend data
  const combinedTrendData = useMemo(() => {
    const monthsSet = new Set([
      ...(analytics?.users_over_time?.map(i => i.month) || []),
      ...(analytics?.projects_over_time?.map(i => i.month) || []),
    ]);
    
    const sortedMonths = Array.from(monthsSet).sort();
    
    return sortedMonths.map(month => {
      const userItem = analytics?.users_over_time?.find(i => i.month === month);
      const projectItem = analytics?.projects_over_time?.find(i => i.month === month);
      return {
        month,
        users: userItem?.count || 0,
        projects: projectItem?.count || 0,
      };
    });
  }, [analytics]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-10 w-32" />
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <BarChart3 className="h-8 w-8 text-primary" />
            Analytics Dashboard
          </h1>
          <p className="text-muted-foreground">
            Platform metrics and insights for marketing
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchAnalytics} disabled={loading}>
            <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button 
            onClick={handleDownloadReport} 
            disabled={downloading}
            className="bg-gradient-to-r from-[#2DA9DE] to-[#1E88C7] hover:from-[#1E88C7] hover:to-[#2DA9DE]"
          >
            <Download className={`h-4 w-4 mr-2 ${downloading ? 'animate-bounce' : ''}`} />
            {downloading ? 'Generating...' : 'Download Report'}
          </Button>
        </div>
      </div>

      {/* Date Range Filter */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4">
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
                  {DATE_RANGES.map(range => (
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

            {analytics?.platform_start_date && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 px-3 py-2 rounded-md">
                <Rocket className="h-4 w-4 text-primary" />
                <span>Platform started: <strong>{analytics.platform_start_date}</strong></span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Key Metrics Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-[#2DA9DE] hover:shadow-lg transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Users</CardTitle>
            <Users className="h-5 w-5 text-[#2DA9DE]" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{analytics?.total_users || 0}</div>
            <div className="flex items-center gap-2 mt-2">
              <Badge variant="default" className="bg-green-500">
                <UserCheck className="h-3 w-3 mr-1" />
                {analytics?.active_users || 0} active
              </Badge>
              <Badge variant="secondary">
                <UserX className="h-3 w-3 mr-1" />
                {analytics?.inactive_users || 0} inactive
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-[#00C853] hover:shadow-lg transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Organizations</CardTitle>
            <Building2 className="h-5 w-5 text-[#00C853]" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{analytics?.total_organizations || 0}</div>
            <p className="text-xs text-muted-foreground mt-2">
              {analytics?.active_organizations || 0} active organizations
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-[#FF9800] hover:shadow-lg transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Projects</CardTitle>
            <FolderKanban className="h-5 w-5 text-[#FF9800]" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{analytics?.total_projects || 0}</div>
            <p className="text-xs text-muted-foreground mt-2">
              Energy projects created
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-[#9C27B0] hover:shadow-lg transition-shadow">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Reports</CardTitle>
            <FileText className="h-5 w-5 text-[#9C27B0]" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{analytics?.total_reports || 0}</div>
            <p className="text-xs text-muted-foreground mt-2">
              {analytics?.completed_reports || 0} completed DDR reports
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Growth Metrics */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-gradient-to-br from-blue-50 to-white dark:from-blue-950 dark:to-background">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-blue-500" />
              User Growth (30d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">
              +{analytics?.growth_metrics?.new_users_last_30_days || 0}
            </div>
            <p className="text-xs text-muted-foreground">
              {analytics?.growth_metrics?.user_growth_rate || 0}% growth rate
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-green-50 to-white dark:from-green-950 dark:to-background">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Activity className="h-4 w-4 text-green-500" />
              New Users (7d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              +{analytics?.growth_metrics?.new_users_last_7_days || 0}
            </div>
            <p className="text-xs text-muted-foreground">
              Last week registrations
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-orange-50 to-white dark:from-orange-950 dark:to-background">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-orange-500" />
              Project Growth (30d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">
              +{analytics?.growth_metrics?.new_projects_last_30_days || 0}
            </div>
            <p className="text-xs text-muted-foreground">
              {analytics?.growth_metrics?.project_growth_rate || 0}% growth rate
            </p>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-purple-50 to-white dark:from-purple-950 dark:to-background">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-500" />
              New Projects (7d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-purple-600">
              +{analytics?.growth_metrics?.new_projects_last_7_days || 0}
            </div>
            <p className="text-xs text-muted-foreground">
              Last week projects
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* User Roles Pie Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PieChartIcon className="h-5 w-5 text-primary" />
              Users by Role
            </CardTitle>
            <CardDescription>Distribution of user roles</CardDescription>
          </CardHeader>
          <CardContent>
            {roleChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <PieChart>
                  <Pie
                    data={roleChartData}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    outerRadius={100}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {roleChartData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                No user data available
              </div>
            )}
          </CardContent>
        </Card>

        {/* Project Types Bar Chart */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              Projects by Type
            </CardTitle>
            <CardDescription>Distribution of project types</CardDescription>
          </CardHeader>
          <CardContent>
            {projectTypeData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={projectTypeData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="value" fill={COLORS.primary} radius={[4, 4, 0, 0]}>
                    {projectTypeData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-[300px] text-muted-foreground">
                No project data available
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Growth Trend Chart */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" />
            Platform Growth Trend
          </CardTitle>
          <CardDescription>Monthly user and project growth</CardDescription>
        </CardHeader>
        <CardContent>
          {combinedTrendData.length > 0 ? (
            <ResponsiveContainer width="100%" height={350}>
              <AreaChart data={combinedTrendData}>
                <defs>
                  <linearGradient id="colorUsers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COLORS.primary} stopOpacity={0.8}/>
                    <stop offset="95%" stopColor={COLORS.primary} stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorProjects" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={COLORS.accent} stopOpacity={0.8}/>
                    <stop offset="95%" stopColor={COLORS.accent} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Area 
                  type="monotone" 
                  dataKey="users" 
                  stroke={COLORS.primary} 
                  fillOpacity={1} 
                  fill="url(#colorUsers)" 
                  name="New Users"
                />
                <Area 
                  type="monotone" 
                  dataKey="projects" 
                  stroke={COLORS.accent} 
                  fillOpacity={1} 
                  fill="url(#colorProjects)" 
                  name="New Projects"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[350px] text-muted-foreground">
              No trend data available
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top Organizations & Recent Activity */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Top Organizations */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              Top Organizations
            </CardTitle>
            <CardDescription>By project count</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {analytics?.top_organizations?.slice(0, 5).map((org, index) => (
                <div 
                  key={org.id} 
                  className="flex items-center justify-between p-3 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-sm ${
                      index === 0 ? 'bg-yellow-500' : 
                      index === 1 ? 'bg-gray-400' : 
                      index === 2 ? 'bg-amber-600' : 'bg-primary'
                    }`}>
                      {index + 1}
                    </div>
                    <div>
                      <p className="font-medium">{org.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {org.userCount} users
                      </p>
                    </div>
                  </div>
                  <Badge variant="outline">
                    {org.projectCount} projects
                  </Badge>
                </div>
              ))}
              {(!analytics?.top_organizations || analytics.top_organizations.length === 0) && (
                <p className="text-muted-foreground text-center py-4">No organizations yet</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-primary" />
              Recent Activity
            </CardTitle>
            <CardDescription>Latest platform events</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 max-h-[350px] overflow-y-auto">
              {analytics?.recent_activity?.map((activity, index) => (
                <div 
                  key={index}
                  className="flex items-start gap-3 p-2 rounded-lg hover:bg-muted/50 transition-colors"
                >
                  <div className={`p-2 rounded-full ${
                    activity.type === 'user_joined' ? 'bg-blue-100 text-blue-600' : 'bg-green-100 text-green-600'
                  }`}>
                    {activity.type === 'user_joined' ? (
                      <Users className="h-4 w-4" />
                    ) : (
                      <FolderKanban className="h-4 w-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{activity.description}</p>
                    <p className="text-xs text-muted-foreground">{activity.date}</p>
                  </div>
                </div>
              ))}
              {(!analytics?.recent_activity || analytics.recent_activity.length === 0) && (
                <p className="text-muted-foreground text-center py-4">No recent activity</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Download Section */}
      <Card className="bg-gradient-to-r from-[#2DA9DE]/10 to-[#00C853]/10 border-2 border-dashed border-primary/30">
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-full bg-primary/10">
                <FileText className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h3 className="text-lg font-semibold">Download Marketing Report</h3>
                <p className="text-sm text-muted-foreground">
                  Get a beautifully designed PDF with charts, graphs, and EPSA branding for your marketing team
                </p>
              </div>
            </div>
            <Button 
              size="lg"
              onClick={handleDownloadReport} 
              disabled={downloading}
              className="bg-gradient-to-r from-[#2DA9DE] to-[#00C853] hover:from-[#1E88C7] hover:to-[#00A844] text-white shadow-lg"
            >
              <Download className={`h-5 w-5 mr-2 ${downloading ? 'animate-bounce' : ''}`} />
              {downloading ? 'Generating PDF...' : 'Download PDF Report'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

