import { useEffect, useState, useMemo } from 'react';
import { 
  FileDown, 
  Search, 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight,
  Building2,
  FileText,
  TrendingUp,
  Users,
  MapPin,
  BarChart3,
  RefreshCcw,
  X,
  Download
} from 'lucide-react';
import { collection, getDocs, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { PaginatedTableSkeleton } from '@/components/PaginatedTableSkeleton';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { isHybridProject, projectTypeLabel } from '@/constants/projectTypes';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface Report {
  id: string;
  filename: string | null;
  projectName: string;
  projectNo: string;
  /** Primary type; hybrids also list their other technologies in projectComponents. */
  projectType: string;
  projectComponents?: string[];
  lastFileGeneratedAt: any;
  dataGenerationCount: number;
  userEmail: string;
  organizationId: string;
  status: string;
  state?: string;
  locationName?: string;
}

interface Organization {
  id: string;
  name: string;
}

interface OrgStats {
  orgId: string;
  orgName: string;
  totalReports: number;
  totalCredits: number;
  completedReports: number;
  pendingReports: number;
}

// US States for region extraction
const US_STATES: Record<string, string> = {
  'AL': 'Alabama', 'AK': 'Alaska', 'AZ': 'Arizona', 'AR': 'Arkansas', 'CA': 'California',
  'CO': 'Colorado', 'CT': 'Connecticut', 'DE': 'Delaware', 'FL': 'Florida', 'GA': 'Georgia',
  'HI': 'Hawaii', 'ID': 'Idaho', 'IL': 'Illinois', 'IN': 'Indiana', 'IA': 'Iowa',
  'KS': 'Kansas', 'KY': 'Kentucky', 'LA': 'Louisiana', 'ME': 'Maine', 'MD': 'Maryland',
  'MA': 'Massachusetts', 'MI': 'Michigan', 'MN': 'Minnesota', 'MS': 'Mississippi', 'MO': 'Missouri',
  'MT': 'Montana', 'NE': 'Nebraska', 'NV': 'Nevada', 'NH': 'New Hampshire', 'NJ': 'New Jersey',
  'NM': 'New Mexico', 'NY': 'New York', 'NC': 'North Carolina', 'ND': 'North Dakota', 'OH': 'Ohio',
  'OK': 'Oklahoma', 'OR': 'Oregon', 'PA': 'Pennsylvania', 'RI': 'Rhode Island', 'SC': 'South Carolina',
  'SD': 'South Dakota', 'TN': 'Tennessee', 'TX': 'Texas', 'UT': 'Utah', 'VT': 'Vermont',
  'VA': 'Virginia', 'WA': 'Washington', 'WV': 'West Virginia', 'WI': 'Wisconsin', 'WY': 'Wyoming'
};

// Extract state from location string
function extractState(locationName: string | undefined, projectName: string): string {
  const text = locationName || projectName || '';
  
  // Check for state abbreviations
  for (const [abbr, name] of Object.entries(US_STATES)) {
    const regex = new RegExp(`\\b${abbr}\\b|\\b${name}\\b`, 'i');
    if (regex.test(text)) {
      return name;
    }
  }
  
  return 'Unknown';
}

export default function AdminReportsPage() {
  const [reports, setReports] = useState<Report[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState<string>('_all');
  const [selectedProjectType, setSelectedProjectType] = useState<string>('_all');
  const [activeTab, setActiveTab] = useState('overview');
  
  // Date range: default to last 30 days for better overview
  const [dateRange, setDateRange] = useState<DateRange>(() => {
    const to = new Date();
    const from = new Date();
    from.setDate(to.getDate() - 30);
    return { from, to };
  });

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const recordsPerPage = 10;

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch organizations
      const orgsRef = collection(db, 'organizations');
      const orgsSnapshot = await getDocs(orgsRef);
      const orgsData: Organization[] = orgsSnapshot.docs
        .map(doc => ({
          id: doc.id,
          name: doc.data().name || 'Unnamed Organization'
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      setOrganizations(orgsData);

      // Fetch reports
      const reportsRef = collection(db, 'reports');
      const q = query(reportsRef);
      const querySnapshot = await getDocs(q);
      
      const fetchedReports: Report[] = [];
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        const locationName = data.locationName || data.projectLocation || '';
        fetchedReports.push({
          id: doc.id,
          filename: data.filename || null,
          projectName: data.projectName || 'Untitled Project',
          projectNo: data.projectNo || '',
          projectType: data.projectType || 'solar',
          projectComponents: data.projectComponents,
          lastFileGeneratedAt: data.lastFileGeneratedAt,
          dataGenerationCount: data.dataGenerationCount || 0,
          userEmail: data.userEmail || 'Unknown User',
          organizationId: data.organizationId || '',
          status: data.status || 'pending',
          locationName: locationName,
          state: extractState(locationName, data.projectName || '')
        });
      });

      const sortedReports = fetchedReports.sort((a, b) => {
        if (!a.lastFileGeneratedAt || !b.lastFileGeneratedAt) return 0;
        return b.lastFileGeneratedAt.toMillis() - a.lastFileGeneratedAt.toMillis();
      });
      
      setReports(sortedReports);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Failed to fetch reports');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Get organization name by ID
  const getOrgName = (orgId: string): string => {
    if (!orgId) return 'No Organization';
    const org = organizations.find(o => o.id === orgId);
    return org?.name || 'Unknown Organization';
  };

  // Filter reports based on all criteria
  const filteredReports = useMemo(() => {
    const lower = searchQuery.toLowerCase();
    const fromMs = dateRange?.from ? new Date(dateRange.from).setHours(0, 0, 0, 0) : undefined;
    const toMs = dateRange?.to ? new Date(dateRange.to).setHours(23, 59, 59, 999) : undefined;

    return reports.filter((report) => {
      // Organization filter
      if (selectedOrgId === '_none' && report.organizationId) return false;
      if (selectedOrgId !== '_all' && selectedOrgId !== '_none' && report.organizationId !== selectedOrgId) return false;

      // Project type filter
      if (selectedProjectType === 'hybrid' && !isHybridProject(report)) return false;
      if (selectedProjectType !== '_all' && selectedProjectType !== 'hybrid' && report.projectType !== selectedProjectType) return false;

      // Text search
      const textMatch =
        report.projectName.toLowerCase().includes(lower) ||
        report.userEmail.toLowerCase().includes(lower) ||
        report.projectNo.toLowerCase().includes(lower) ||
        (report.locationName || '').toLowerCase().includes(lower);

      // Date range match
      if (!fromMs || !toMs) return textMatch;
      if (!report.lastFileGeneratedAt) return false;
      const ts = report.lastFileGeneratedAt.toMillis?.() ??
        (report.lastFileGeneratedAt.seconds ? report.lastFileGeneratedAt.seconds * 1000 : undefined);
      if (!ts) return false;
      return textMatch && ts >= fromMs && ts <= toMs;
    });
  }, [reports, searchQuery, dateRange, selectedOrgId, selectedProjectType]);

  // Calculate summary statistics
  const stats = useMemo(() => {
    const totalReports = filteredReports.length;
    const completedReports = filteredReports.filter(r => r.status === 'completed' || r.filename).length;
    const pendingReports = filteredReports.filter(r => r.status === 'pending' || r.status === 'processing').length;
    const totalCredits = filteredReports.reduce((sum, r) => sum + r.dataGenerationCount, 0);
    const uniqueOrgs = new Set(filteredReports.map(r => r.organizationId).filter(Boolean)).size;
    const uniqueUsers = new Set(filteredReports.map(r => r.userEmail)).size;

    return { totalReports, completedReports, pendingReports, totalCredits, uniqueOrgs, uniqueUsers };
  }, [filteredReports]);

  // Calculate organization-wise statistics
  const orgStats = useMemo(() => {
    const orgMap = new Map<string, OrgStats>();

    filteredReports.forEach(report => {
      const orgId = report.organizationId || '_none';
      const existing = orgMap.get(orgId);

      if (existing) {
        existing.totalReports += 1;
        existing.totalCredits += report.dataGenerationCount;
        if (report.status === 'completed' || report.filename) {
          existing.completedReports += 1;
        } else {
          existing.pendingReports += 1;
        }
      } else {
        orgMap.set(orgId, {
          orgId,
          orgName: orgId === '_none' ? 'No Organization' : getOrgName(orgId),
          totalReports: 1,
          totalCredits: report.dataGenerationCount,
          completedReports: (report.status === 'completed' || report.filename) ? 1 : 0,
          pendingReports: (report.status === 'completed' || report.filename) ? 0 : 1
        });
      }
    });

    return Array.from(orgMap.values()).sort((a, b) => b.totalReports - a.totalReports);
  }, [filteredReports, organizations]);

  // Calculate state-wise statistics
  const stateStats = useMemo(() => {
    const stateMap = new Map<string, { state: string; count: number; credits: number }>();

    filteredReports.forEach(report => {
      const state = report.state || 'Unknown';
      const existing = stateMap.get(state);

      if (existing) {
        existing.count += 1;
        existing.credits += report.dataGenerationCount;
      } else {
        stateMap.set(state, { state, count: 1, credits: report.dataGenerationCount });
      }
    });

    return Array.from(stateMap.values()).sort((a, b) => b.count - a.count);
  }, [filteredReports]);

  // Calculate project type statistics
  const projectTypeStats = useMemo(() => {
    const typeMap = new Map<string, number>();
    filteredReports.forEach(report => {
      const type = isHybridProject(report) ? 'hybrid' : report.projectType || 'solar';
      typeMap.set(type, (typeMap.get(type) || 0) + 1);
    });
    return Array.from(typeMap.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredReports]);

  const handleDownload = async (report: Report) => {
    if (!report.filename) return;

    const loadingToast = toast.loading('Downloading report...');
    try {
      setDownloading(report.filename);
      const { data } = await api.get<{ download_url: string; expires_at?: string }>(
        `/reports/download-report/${report.filename}`
      );

      window.open(data.download_url, '_blank', 'noopener,noreferrer');

      toast.dismiss(loadingToast);
      toast.success('Report download started');
    } catch (error) {
      console.error('Error downloading report:', error);
      toast.dismiss(loadingToast);
      toast.error('Failed to download report');
    } finally {
      setDownloading(null);
    }
  };

  const formatDate = (timestamp: any) => {
    if (!timestamp) return 'Not Generated';
    const date = timestamp.toDate();
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getProjectTypeBadgeColor = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'solar': return 'bg-yellow-500/20 text-yellow-600 border-yellow-500/30';
      case 'bess': return 'bg-green-500/20 text-green-600 border-green-500/30';
      case 'datacenter': return 'bg-blue-500/20 text-blue-600 border-blue-500/30';
      case 'hybrid': return 'bg-purple-500/20 text-purple-600 border-purple-500/30';
      default: return 'bg-gray-500/20 text-gray-600 border-gray-500/30';
    }
  };

  const getStatusBadgeColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case 'completed': return 'bg-green-500/20 text-green-600 border-green-500/30';
      case 'processing': return 'bg-blue-500/20 text-blue-600 border-blue-500/30';
      case 'pending': return 'bg-yellow-500/20 text-yellow-600 border-yellow-500/30';
      case 'failed': return 'bg-red-500/20 text-red-600 border-red-500/30';
      default: return 'bg-gray-500/20 text-gray-600 border-gray-500/30';
    }
  };

  // Pagination calculations
  const totalPages = Math.ceil(filteredReports.length / recordsPerPage) || 1;
  const startIndex = (currentPage - 1) * recordsPerPage;
  const paginatedReports = filteredReports.slice(startIndex, startIndex + recordsPerPage);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedOrgId, selectedProjectType, dateRange]);

  const showInitialLoader = loading && reports.length === 0;

  if (showInitialLoader) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <RefreshCcw className="h-8 w-8 animate-spin text-muted-foreground" />
          <p className="text-muted-foreground">Loading reports...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="h-6 w-6" />
            Reports Analytics
          </h1>
          <p className="text-muted-foreground mt-1">Track and analyze report generation across organizations</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchData} disabled={loading}>
          <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Summary Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Reports</p>
                <p className="text-2xl font-bold">{stats.totalReports}</p>
              </div>
              <FileText className="h-8 w-8 text-blue-500 opacity-80" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Completed</p>
                <p className="text-2xl font-bold text-green-600">{stats.completedReports}</p>
              </div>
              <TrendingUp className="h-8 w-8 text-green-500 opacity-80" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Pending</p>
                <p className="text-2xl font-bold text-yellow-600">{stats.pendingReports}</p>
              </div>
              <FileText className="h-8 w-8 text-yellow-500 opacity-80" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Credits Used</p>
                <p className="text-2xl font-bold">{stats.totalCredits}</p>
              </div>
              <TrendingUp className="h-8 w-8 text-purple-500 opacity-80" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Organizations</p>
                <p className="text-2xl font-bold">{stats.uniqueOrgs}</p>
              </div>
              <Building2 className="h-8 w-8 text-indigo-500 opacity-80" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Users</p>
                <p className="text-2xl font-bold">{stats.uniqueUsers}</p>
              </div>
              <Users className="h-8 w-8 text-cyan-500 opacity-80" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs for different views */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="by-organization">By Organization</TabsTrigger>
          <TabsTrigger value="by-region">By Region</TabsTrigger>
          <TabsTrigger value="all-reports">All Reports</TabsTrigger>
        </TabsList>

        {/* Filters - shown in all tabs */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Organization Filter */}
          <Select value={selectedOrgId} onValueChange={setSelectedOrgId}>
            <SelectTrigger className="w-[220px]">
              <Building2 className="h-4 w-4 mr-2 text-muted-foreground" />
              <SelectValue placeholder="Filter by organization" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Organizations</SelectItem>
              <SelectItem value="_none">No Organization</SelectItem>
              {organizations.map(org => (
                <SelectItem key={org.id} value={org.id}>{org.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Project Type Filter */}
          <Select value={selectedProjectType} onValueChange={setSelectedProjectType}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder="Project Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Types</SelectItem>
              <SelectItem value="solar">Solar</SelectItem>
              <SelectItem value="bess">BESS</SelectItem>
              <SelectItem value="datacenter">Datacenter</SelectItem>
              <SelectItem value="hybrid">Hybrid</SelectItem>
            </SelectContent>
          </Select>

          {/* Date Range Picker */}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="gap-2">
                <CalendarIcon className="h-4 w-4" />
                {dateRange?.from && dateRange?.to ? (
                  <span>
                    {format(dateRange.from, 'MMM d, yyyy')} - {format(dateRange.to, 'MMM d, yyyy')}
                  </span>
                ) : (
                  <span>Pick date range</span>
                )}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar
                mode="range"
                selected={dateRange}
                onSelect={(range) => setDateRange(range as DateRange)}
                numberOfMonths={2}
              />
              <div className="flex items-center justify-between p-3 border-t">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const to = new Date();
                    const from = new Date();
                    from.setDate(to.getDate() - 7);
                    setDateRange({ from, to });
                  }}
                >
                  Last 7 days
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const to = new Date();
                    const from = new Date();
                    from.setDate(to.getDate() - 30);
                    setDateRange({ from, to });
                  }}
                >
                  Last 30 days
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDateRange({ from: undefined, to: undefined })}
                >
                  All Time
                </Button>
              </div>
            </PopoverContent>
          </Popover>

          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-[300px]">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search projects, emails..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
        </div>

        {/* Active filters indicator */}
        {(selectedOrgId !== '_all' || selectedProjectType !== '_all') && (
          <div className="flex flex-wrap items-center gap-2">
            {selectedOrgId !== '_all' && (
              <Badge variant="outline" className="flex items-center gap-1 px-3 py-1">
                <Building2 className="h-3 w-3" />
                {selectedOrgId === '_none' ? 'No Organization' : getOrgName(selectedOrgId)}
                <button onClick={() => setSelectedOrgId('_all')} className="ml-1 hover:bg-muted rounded-full p-0.5">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
            {selectedProjectType !== '_all' && (
              <Badge variant="outline" className="flex items-center gap-1 px-3 py-1">
                {selectedProjectType}
                <button onClick={() => setSelectedProjectType('_all')} className="ml-1 hover:bg-muted rounded-full p-0.5">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
          </div>
        )}

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Organizations */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Building2 className="h-5 w-5" />
                  Top Organizations
                </CardTitle>
                <CardDescription>Organizations with most reports</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {orgStats.slice(0, 5).map((org, index) => (
                    <div key={org.orgId} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-muted-foreground">#{index + 1}</span>
                          <span className="font-medium truncate max-w-[200px]">{org.orgName}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <Badge variant="secondary">{org.totalReports} reports</Badge>
                          <span className="text-sm text-muted-foreground">{org.totalCredits} credits</span>
                        </div>
                      </div>
                      <Progress value={(org.totalReports / (orgStats[0]?.totalReports || 1)) * 100} className="h-2" />
                    </div>
                  ))}
                  {orgStats.length === 0 && (
                    <p className="text-center text-muted-foreground py-4">No data available</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Top Regions */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <MapPin className="h-5 w-5" />
                  Top Regions
                </CardTitle>
                <CardDescription>States with most reports</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {stateStats.slice(0, 5).map((state, index) => (
                    <div key={state.state} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-muted-foreground">#{index + 1}</span>
                          <span className="font-medium">{state.state}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <Badge variant="secondary">{state.count} reports</Badge>
                          <span className="text-sm text-muted-foreground">{state.credits} credits</span>
                        </div>
                      </div>
                      <Progress value={(state.count / (stateStats[0]?.count || 1)) * 100} className="h-2" />
                    </div>
                  ))}
                  {stateStats.length === 0 && (
                    <p className="text-center text-muted-foreground py-4">No data available</p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Project Type Distribution */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <BarChart3 className="h-5 w-5" />
                  Project Type Distribution
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {projectTypeStats.map(([type, count]) => (
                    <div key={type} className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Badge className={getProjectTypeBadgeColor(type)}>{type}</Badge>
                        <span className="font-medium">{count} reports ({Math.round((count / stats.totalReports) * 100)}%)</span>
                      </div>
                      <Progress value={(count / stats.totalReports) * 100} className="h-2" />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Recent Reports */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Recent Reports
                </CardTitle>
                <CardDescription>Latest generated reports</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {filteredReports.slice(0, 5).map(report => (
                    <div key={report.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/50">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium truncate">{report.projectName}</p>
                        <p className="text-sm text-muted-foreground">{report.userEmail}</p>
                      </div>
                      <div className="flex items-center gap-2 ml-2">
                        <Badge className={getProjectTypeBadgeColor(isHybridProject(report) ? 'hybrid' : report.projectType)} variant="outline">
                          {projectTypeLabel(report)}
                        </Badge>
                        {report.filename && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDownload(report)}
                            disabled={downloading === report.filename}
                          >
                            <Download className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* By Organization Tab */}
        <TabsContent value="by-organization" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Organization Report Usage</CardTitle>
              <CardDescription>Detailed breakdown of reports by organization</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Organization</TableHead>
                    <TableHead className="text-right">Total Reports</TableHead>
                    <TableHead className="text-right">Completed</TableHead>
                    <TableHead className="text-right">Pending</TableHead>
                    <TableHead className="text-right">Credits Used</TableHead>
                    <TableHead>Progress</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <PaginatedTableSkeleton rows={10} columns={6} />
                  ) : orgStats.map(org => (
                    <TableRow 
                      key={org.orgId} 
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => {
                        setSelectedOrgId(org.orgId);
                        setActiveTab('all-reports');
                      }}
                    >
                      <TableCell className="font-medium">{org.orgName}</TableCell>
                      <TableCell className="text-right">{org.totalReports}</TableCell>
                      <TableCell className="text-right text-green-600">{org.completedReports}</TableCell>
                      <TableCell className="text-right text-yellow-600">{org.pendingReports}</TableCell>
                      <TableCell className="text-right">{org.totalCredits}</TableCell>
                      <TableCell className="w-[150px]">
                        <div className="flex items-center gap-2">
                          <Progress 
                            value={(org.completedReports / org.totalReports) * 100} 
                            className="h-2 flex-1" 
                          />
                          <span className="text-xs text-muted-foreground w-10">
                            {Math.round((org.completedReports / org.totalReports) * 100)}%
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* By Region Tab */}
        <TabsContent value="by-region" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Regional Distribution</CardTitle>
              <CardDescription>Reports breakdown by state/region</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {stateStats.map(state => (
                  <div 
                    key={state.state} 
                    className="p-4 rounded-lg border bg-card hover:bg-muted/50 transition-colors cursor-pointer"
                    onClick={() => setSearchQuery(state.state)}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{state.state}</span>
                      </div>
                      <Badge variant="secondary">{state.count}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm text-muted-foreground">
                      <span>{state.credits} credits used</span>
                      <span>{Math.round((state.count / stats.totalReports) * 100)}% of total</span>
                    </div>
                    <Progress 
                      value={(state.count / (stateStats[0]?.count || 1)) * 100} 
                      className="h-1 mt-2" 
                    />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* All Reports Tab */}
        <TabsContent value="all-reports" className="space-y-4">
          <Card>
            <CardContent className="pt-6">
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Project Name</TableHead>
                      <TableHead>Project ID</TableHead>
                      <TableHead>Organization</TableHead>
                      <TableHead>User Email</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Generated At</TableHead>
                      <TableHead>Credits</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      <PaginatedTableSkeleton rows={recordsPerPage} columns={9} />
                    ) : paginatedReports.map((report) => (
                      <TableRow key={report.id}>
                        <TableCell className="font-medium max-w-[200px] truncate">{report.projectName}</TableCell>
                        <TableCell className="font-mono text-sm">{report.projectNo}</TableCell>
                        <TableCell>
                          {report.organizationId ? (
                            <Badge variant="secondary" className="text-xs truncate max-w-[150px]">
                              {getOrgName(report.organizationId)}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground text-xs">—</span>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate">{report.userEmail}</TableCell>
                        <TableCell>
                          <Badge className={getProjectTypeBadgeColor(isHybridProject(report) ? 'hybrid' : report.projectType)} variant="outline">
                            {projectTypeLabel(report)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">{formatDate(report.lastFileGeneratedAt)}</TableCell>
                        <TableCell>{report.dataGenerationCount}</TableCell>
                        <TableCell>
                          <Badge className={getStatusBadgeColor(report.status)} variant="outline">
                            {report.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="default"
                            size="sm"
                            onClick={() => handleDownload(report)}
                            disabled={!report.filename || downloading === report.filename}
                          >
                            <FileDown className="h-4 w-4 mr-1" />
                            {downloading === report.filename ? '...' : 'Download'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!loading && paginatedReports.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                          No reports found matching your filters
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination Controls */}
              <div className="flex items-center justify-between border-t pt-4 mt-4">
                <div className="text-sm text-muted-foreground">
                  Showing {filteredReports.length === 0 ? 0 : startIndex + 1} to {Math.min(startIndex + recordsPerPage, filteredReports.length)} of {filteredReports.length} reports
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={loading || currentPage === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Previous
                  </Button>
                  <div className="text-sm">Page {currentPage} of {totalPages}</div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={loading || currentPage === totalPages}
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
