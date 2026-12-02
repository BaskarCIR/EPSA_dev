import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { collection, getDocs, query, orderBy, limit } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { 
  Users, 
  FileText, 
  TrendingUp, 
  Building2, 
  Activity,
  Calendar,
  MapPin,
  Clock
} from 'lucide-react';
import { 
  LineChart, 
  Line, 
  PieChart, 
  Pie, 
  Cell,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer 
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { format, subDays, startOfDay } from 'date-fns';
import { stripeApi } from '@/lib/stripe';
import { LoadErrorCard } from '@/components/LoadErrorCard';
import { listUsers, toDateOrNull } from '@/services/userDirectory';

interface DashboardStats {
  totalUsers: number;
  newUsersThisMonth: number;
  totalReports: number;
  reportsToday: number;
  reportsThisWeek: number;
  reportsThisMonth: number;
  totalProjects: number;
  activeProjects: number;
  totalOrganizations: number;
  totalCreditsUsed: number;
  avgReportTime: number;
}

interface RecentActivity {
  id: string;
  type: 'user' | 'report' | 'project';
  action: string;
  timestamp: Date;
  user?: string;
  details?: string;
}

interface LocationData {
  state: string;
  count: number;
}

interface ChartData {
  name: string;
  reports: number;
  users?: number;
}

interface ReportStatusData {
  name: string;
  value: number;
  color: string;
}

const COLORS = {
  primary: '#2DA9DE',
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#ef4444',
  purple: '#a855f7',
  blue: '#3b82f6',
};

const STATUS_COLORS: Record<string, string> = {
  completed: COLORS.success,
  data_generated: COLORS.primary,
  pending: COLORS.warning,
  failed: COLORS.danger,
};

export default function AdminDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<DashboardStats>({
    totalUsers: 0,
    newUsersThisMonth: 0,
    totalReports: 0,
    reportsToday: 0,
    reportsThisWeek: 0,
    reportsThisMonth: 0,
    totalProjects: 0,
    activeProjects: 0,
    totalOrganizations: 0,
    totalCreditsUsed: 0,
    avgReportTime: 0,
  });
  const [recentActivity, setRecentActivity] = useState<RecentActivity[]>([]);
  const [reportTrend, setReportTrend] = useState<ChartData[]>([]);
  const [locationData, setLocationData] = useState<LocationData[]>([]);
  const [statusData, setStatusData] = useState<ReportStatusData[]>([]);
  const [topUsers, setTopUsers] = useState<Array<{ email: string; count: number }>>([]);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  useEffect(() => {
    loadDashboardData();
    // Auto-refresh every 5 minutes
    const interval = setInterval(loadDashboardData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const loadDashboardData = async () => {
    setLoading(true);
    setDashboardError(null);
    const results = await Promise.allSettled([
      loadStats(),
      loadRecentActivity(),
      loadReportTrend(),
      loadLocationData(),
      loadStatusData(),
      loadTopUsers(),
    ]);
    const allFailed = results.every((r) => r.status === 'rejected');
    const anyFailed = results.some((r) => r.status === 'rejected');
    if (allFailed) {
      setDashboardError('Could not load admin dashboard data.');
      console.error('Admin dashboard load failed:', results);
    } else if (anyFailed) {
      console.warn('Some admin dashboard sections failed to load:', results);
    }
    setLoading(false);
  };

  const loadStats = async () => {
    try {
      // Fetch all users (backend directory; clients can't list the users collection)
      const allUsers = await listUsers();
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

      let newUsersCount = 0;
      allUsers.forEach((u) => {
        const created = toDateOrNull(u.createdAt);
        if (created && created >= monthStart) {
          newUsersCount++;
        }
      });

      // Fetch all reports
      const reportsSnap = await getDocs(collection(db, 'reports'));
      const today = startOfDay(now);
      const weekAgo = subDays(now, 7);
      
      let reportsToday = 0;
      let reportsWeek = 0;
      let reportsMonth = 0;
      let totalTime = 0;
      let reportCount = 0;
      const statusCount: Record<string, number> = {};

      reportsSnap.forEach((doc) => {
        const data = doc.data();
        const timestamp = data.lastFileGeneratedAt?.toDate?.();
        
        if (timestamp) {
          if (timestamp >= today) reportsToday++;
          if (timestamp >= weekAgo) reportsWeek++;
          if (timestamp >= monthStart) reportsMonth++;
        }

        const status = data.status || 'pending';
        statusCount[status] = (statusCount[status] || 0) + 1;

        if (data.totalGenerationTime) {
          totalTime += data.totalGenerationTime;
          reportCount++;
        }
      });

      // Fetch projects
      const projectsSnap = await getDocs(collection(db, 'projects'));
      
      // Fetch organizations
      const orgsSnap = await getDocs(collection(db, 'organizations'));

      // Fetch total credits used from wallet transactions
      let totalCreditsUsed = 0;
      try {
        const wallets = await stripeApi.listWallets();
        wallets.forEach((wallet) => {
          totalCreditsUsed += wallet.totalCreditsUsed || 0;
        });
      } catch (err) {
        console.error('Error fetching wallet data for credits:', err);
        // Fallback to old method if API fails
        const subsSnap = await getDocs(collection(db, 'subscriptions'));
        subsSnap.forEach((doc) => {
          const data = doc.data();
          totalCreditsUsed += data.usedReportLimit || 0;
        });
      }

      setStats({
        totalUsers: allUsers.length,
        newUsersThisMonth: newUsersCount,
        totalReports: reportsSnap.size,
        reportsToday,
        reportsThisWeek: reportsWeek,
        reportsThisMonth: reportsMonth,
        totalProjects: projectsSnap.size,
        activeProjects: projectsSnap.size, // Could filter by recent activity
        totalOrganizations: orgsSnap.size,
        totalCreditsUsed,
        avgReportTime: reportCount > 0 ? Math.round(totalTime / reportCount) : 0,
      });
    } catch (error) {
      console.error('Error loading stats:', error);
      throw error;
    }
  };

  const loadRecentActivity = async () => {
    try {
      const activities: RecentActivity[] = [];
      
      // Get recent reports
      const reportsSnap = await getDocs(
        query(collection(db, 'reports'), orderBy('lastFileGeneratedAt', 'desc'), limit(10))
      );
      
      reportsSnap.forEach((doc) => {
        const data = doc.data();
        if (data.lastFileGeneratedAt) {
          activities.push({
            id: doc.id,
            type: 'report',
            action: 'Report generated',
            timestamp: data.lastFileGeneratedAt.toDate(),
            user: data.userEmail,
            details: data.projectName,
          });
        }
      });

      // Sort by timestamp
      activities.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
      setRecentActivity(activities.slice(0, 10));
    } catch (error) {
      console.error('Error loading recent activity:', error);
      throw error;
    }
  };

  const loadReportTrend = async () => {
    try {
      const reportsSnap = await getDocs(collection(db, 'reports'));
      const last7Days = Array.from({ length: 7 }, (_, i) => {
        const date = subDays(new Date(), 6 - i);
        return {
          date: startOfDay(date),
          name: format(date, 'MMM dd'),
          reports: 0,
        };
      });

      reportsSnap.forEach((doc) => {
        const data = doc.data();
        const timestamp = data.lastFileGeneratedAt?.toDate?.();
        if (timestamp) {
          const dayIndex = last7Days.findIndex(day => {
            const nextDay = new Date(day.date);
            nextDay.setDate(nextDay.getDate() + 1);
            return timestamp >= day.date && timestamp < nextDay;
          });
          if (dayIndex >= 0) {
            last7Days[dayIndex].reports++;
          }
        }
      });

      setReportTrend(last7Days);
    } catch (error) {
      console.error('Error loading report trend:', error);
      throw error;
    }
  };

  const loadLocationData = async () => {
    try {
      const projectsSnap = await getDocs(collection(db, 'projects'));
      const stateCounts: Record<string, number> = {};

      projectsSnap.forEach((doc) => {
        const data = doc.data();
        // Use same logic as user dashboard - check projectLocation.state_code first
        const stateCode = data?.projectLocation?.state_code || data?.state_code || data?.location?.state_code;
        
        if (stateCode && typeof stateCode === 'string') {
          const code = stateCode.toUpperCase();
          stateCounts[code] = (stateCounts[code] || 0) + 1;
        }
      });

      const locations = Object.entries(stateCounts)
        .map(([state, count]) => ({ state, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);

      setLocationData(locations);
    } catch (error) {
      console.error('Error loading location data:', error);
      throw error;
    }
  };

  const loadStatusData = async () => {
    try {
      const reportsSnap = await getDocs(collection(db, 'reports'));
      const statusCounts: Record<string, number> = {};

      reportsSnap.forEach((doc) => {
        const data = doc.data();
        const status = data.status || 'pending';
        statusCounts[status] = (statusCounts[status] || 0) + 1;
      });

      const statuses: ReportStatusData[] = Object.entries(statusCounts).map(([name, value]) => ({
        name: name.replace('_', ' ').toUpperCase(),
        value,
        color: STATUS_COLORS[name] || COLORS.primary,
      }));

      setStatusData(statuses);
    } catch (error) {
      console.error('Error loading status data:', error);
      throw error;
    }
  };

  const loadTopUsers = async () => {
    try {
      const reportsSnap = await getDocs(collection(db, 'reports'));
      const userCounts: Record<string, number> = {};

      reportsSnap.forEach((doc) => {
        const data = doc.data();
        // Get email from multiple possible fields
        const email = data.userEmail || data.createdBy || data.email;
        
        // Only count if we have a valid email (skip Unknown/null/undefined)
        if (email && email !== 'Unknown' && email.includes('@')) {
          userCounts[email] = (userCounts[email] || 0) + 1;
        }
      });

      const users = Object.entries(userCounts)
        .map(([email, count]) => ({ email, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      setTopUsers(users);
    } catch (error) {
      console.error('Error loading top users:', error);
      throw error;
    }
  };

  const getActivityIcon = (type: string) => {
    switch (type) {
      case 'user': return <Users className="h-4 w-4" />;
      case 'report': return <FileText className="h-4 w-4" />;
      case 'project': return <MapPin className="h-4 w-4" />;
      default: return <Activity className="h-4 w-4" />;
    }
  };

  const getActivityColor = (type: string) => {
    switch (type) {
      case 'user': return 'bg-blue-500';
      case 'report': return 'bg-green-500';
      case 'project': return 'bg-purple-500';
      default: return 'bg-gray-500';
    }
  };

  if (loading) {
    return (
      <div className="p-6 space-y-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Card key={i}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <Skeleton className="h-4 w-[100px]" />
                <Skeleton className="h-4 w-4" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-[60px]" />
                <Skeleton className="h-3 w-[120px] mt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-muted-foreground">
            Overview of platform activity and statistics
          </p>
        </div>
        <Button onClick={loadDashboardData} variant="outline" size="sm">
          <Activity className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      {dashboardError && (
        <LoadErrorCard message={dashboardError} onRetry={loadDashboardData} />
      )}

      {/* Key Metrics */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Users</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalUsers}</div>
            <p className="text-xs text-muted-foreground">
              +{stats.newUsersThisMonth} this month
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Reports</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalReports}</div>
            <p className="text-xs text-muted-foreground">
              {stats.reportsToday} today, {stats.reportsThisWeek} this week
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Projects</CardTitle>
            <MapPin className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalProjects}</div>
            <p className="text-xs text-muted-foreground">
              {stats.activeProjects} active projects
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Organizations</CardTitle>
            <Building2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalOrganizations}</div>
            <p className="text-xs text-muted-foreground">
              {stats.totalCreditsUsed} credits used
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Additional Metrics */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Reports This Month</CardTitle>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.reportsThisMonth}</div>
            <p className="text-xs text-muted-foreground">
              Generated in the last 30 days
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Avg Generation Time</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.avgReportTime}s</div>
            <p className="text-xs text-muted-foreground">
              Per report generation
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Credits Used</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalCreditsUsed}</div>
            <p className="text-xs text-muted-foreground">
              Across all subscriptions
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Report Trend Chart */}
        <Card>
          <CardHeader>
            <CardTitle>Report Generation Trend</CardTitle>
            <CardDescription>Last 7 days</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={reportTrend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Line 
                  type="monotone" 
                  dataKey="reports" 
                  stroke={COLORS.primary} 
                  strokeWidth={2}
                  dot={{ fill: COLORS.primary, r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Report Status Distribution */}
        <Card>
          <CardHeader>
            <CardTitle>Report Status Distribution</CardTitle>
            <CardDescription>Current status breakdown</CardDescription>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={statusData}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                  outerRadius={80}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {statusData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Top Projects by State */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Projects by Location</CardTitle>
            <CardDescription>Top states with projects</CardDescription>
          </CardHeader>
          <CardContent>
            {locationData.length > 0 ? (
              <div className="space-y-4">
                {locationData.map((loc) => (
                  <div key={loc.state} className="flex items-center">
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-medium">{loc.state}</p>
                        <p className="text-sm text-muted-foreground">{loc.count} projects</p>
                      </div>
                      <div className="h-2 rounded-full bg-secondary">
                        <div
                          className="h-2 rounded-full bg-primary"
                          style={{ width: `${(loc.count / locationData[0].count) * 100}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-[200px] text-muted-foreground">
                <p className="text-sm">No location data available</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top Users */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Top Users</CardTitle>
            <CardDescription>Most active report generators</CardDescription>
          </CardHeader>
          <CardContent>
            {topUsers.length > 0 ? (
              <div className="space-y-4">
                {topUsers.map((user, index) => (
                  <div key={user.email} className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Badge variant="outline">{index + 1}</Badge>
                      <p className="text-sm font-medium truncate max-w-[200px]">{user.email}</p>
                    </div>
                    <Badge variant="secondary">{user.count} reports</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center h-[200px] text-muted-foreground">
                <p className="text-sm">No user data available</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card className="lg:col-span-1">
        <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Latest platform events</CardDescription>
        </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {recentActivity.map((activity) => (
                <div key={activity.id} className="flex items-start space-x-3">
                  <div className={`mt-0.5 rounded-full p-1.5 ${getActivityColor(activity.type)}`}>
                    {getActivityIcon(activity.type)}
                  </div>
                  <div className="flex-1 space-y-1">
                    <p className="text-sm font-medium">{activity.action}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {activity.details} • {activity.user}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {format(activity.timestamp, 'MMM dd, HH:mm')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
