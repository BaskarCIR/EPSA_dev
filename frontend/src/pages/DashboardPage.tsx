import { useCallback, useEffect, useState } from 'react';
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Plus, ArrowRight, SunIcon, BatteryCharging, Server, Wind, Calendar, MapPin, ArrowUpRight, CreditCard } from 'lucide-react';
import { useNavigate } from "react-router-dom";
import { getFirestore, collection, query, where, orderBy, limit, getDocs, doc, getDoc } from 'firebase/firestore';
import { useAuth } from "@/contexts/auth-context";
import { Skeleton } from "@/components/ui/skeleton";
import { Timestamp } from 'firebase/firestore';
import { USProjectMap } from '@/components/USProjectMap';
import { Progress } from "@/components/ui/progress";
import { AreaChart, Area, XAxis, CartesianGrid, LabelList, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartConfig } from '@/components/ui/chart';
import { stripeApi } from '@/lib/stripe';
import { LoadErrorCard } from '@/components/LoadErrorCard';
import { ProjectTypeTag } from '@/components/project/ProjectTypeTag';

 

interface Project {
  id: string;
  projectName: string;
  projectType: 'solar' | 'bess' | 'datacenter' | string;
  projectComponents?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
  status?: 'active' | 'archived';
  location?: string;
  areaSize?: number;
  projectLocation?: {
    county?: string;
    state_code?: string;
  };
  pvSystemDesign?: {
    dc_capacity_mw?: number;
    ac_capacity_mw?: number;
  };
  isShared?: boolean;
}

// Removed SubscriptionData and related organization overview code

// Helper function to format date
const formatDate = (timestamp: Timestamp | null | undefined): string => {
  if (!timestamp || !(timestamp instanceof Timestamp)) return '-';
  try {
    const date = timestamp.toDate();
    return date.toLocaleDateString();
  } catch {
    return '-';
  }
};

const formatProjectLocation = (project: Project): string | undefined => {
  if (project.location) return project.location;
  const loc = project.projectLocation;
  if (!loc) return undefined;
  const parts: string[] = [];
  if (loc.county) parts.push(loc.county);
  if (loc.state_code) parts.push(loc.state_code);
  if (parts.length === 0) return undefined;
  return parts.join(', ');
};

const LoadingSkeletons = () => (
  <div className="space-y-4">
    {[1, 2, 3].map((i) => (
      <div key={i} className="p-4 rounded-lg border">
        <Skeleton className="h-4 w-3/4 mb-2" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    ))}
  </div>
);

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [recentProjects, setRecentProjects] = useState<Project[]>([]);
  const [isProjectsLoading, setIsProjectsLoading] = useState(true);
  const [projectsLoadError, setProjectsLoadError] = useState<string | null>(null);
  const [stateCounts, setStateCounts] = useState<Array<{ stateCode: string; count: number }>>([]);
  const [projectPoints, setProjectPoints] = useState<Array<{ lng: number; lat: number; label?: string; stateCode?: string; city?: string; country?: string; continent?: string; projectId?: string; dcMW?: number; acMW?: number }>>([]);
  const [orgLoading, setOrgLoading] = useState<boolean>(true);
  const [orgName, setOrgName] = useState<string>("");
  const [planLabel, setPlanLabel] = useState<string>("");
  const [creditsUsed, setCreditsUsed] = useState<number>(0);
  const [creditsLimit, setCreditsLimit] = useState<number>(0);
  const [userCreditsUsed, setUserCreditsUsed] = useState<number>(0);
  const [userUsageLabels, setUserUsageLabels] = useState<string[]>([]);
  const [userUsageCounts, setUserUsageCounts] = useState<number[]>([]);
  const [usageRangeLabel, setUsageRangeLabel] = useState<string>("Your Report Credits Usage");

  const fetchRecentProjects = useCallback(async () => {
    if (!user) return;

    try {
      setIsProjectsLoading(true);
      setProjectsLoadError(null);
      const db = getFirestore();
      const projectsRef = collection(db, 'projects');
      const ownedQ = query(
        projectsRef,
        where('userId', '==', user.uid),
        orderBy('updatedAt', 'desc'),
        limit(10)
      );
      const sharedQ = query(
        projectsRef,
        where('sharedWith', 'array-contains', user.uid),
        orderBy('updatedAt', 'desc'),
        limit(10)
      );
      const [ownedSnap, sharedSnap] = await Promise.all([getDocs(ownedQ), getDocs(sharedQ)]);
      const projects: Project[] = [];
      ownedSnap.forEach((d) => {
        const data = d.data();
        projects.push({
          id: d.id,
          projectName: data.projectName || 'Untitled Project',
          projectType: data.projectType || 'unknown',
          projectComponents: data.projectComponents,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt || data.createdAt,
          status: data.status,
          location: data.location,
          areaSize: data.areaSize,
          projectLocation: data.projectLocation,
          pvSystemDesign: data.pvSystemDesign,
          isShared: false
        });
      });
      sharedSnap.forEach((d) => {
        const data = d.data();
        projects.push({
          id: d.id,
          projectName: data.projectName || 'Untitled Project',
          projectType: data.projectType || 'unknown',
          projectComponents: data.projectComponents,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt || data.createdAt,
          status: data.status,
          location: data.location,
          areaSize: data.areaSize,
          projectLocation: data.projectLocation,
          pvSystemDesign: data.pvSystemDesign,
          isShared: true
        });
      });
      projects.sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
      setRecentProjects(projects.slice(0, 10));
    } catch (error) {
      console.error('Error fetching recent projects:', error);
      setProjectsLoadError('Could not load recent projects.');
      setRecentProjects([]);
    } finally {
      setIsProjectsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const fetchStateCounts = async () => {
      if (!user) return;

      try {
        const db = getFirestore();
        const projectsRef = collection(db, 'projects');
        const [ownedSnap, sharedSnap] = await Promise.all([
          getDocs(query(projectsRef, where('userId', '==', user.uid))),
          getDocs(query(projectsRef, where('sharedWith', 'array-contains', user.uid)))
        ]);
        const counts = new Map<string, number>();
        const points: Array<{ lng: number; lat: number; label?: string; stateCode?: string; city?: string; country?: string; continent?: string; projectId?: string; dcMW?: number; acMW?: number }> = [];
        const pushDoc = (doc: any) => {
          const data: any = doc.data();
          const stateCode = data?.projectLocation?.state_code || data?.state_code || data?.location?.state_code;
          if (stateCode && typeof stateCode === 'string') {
            const code = stateCode.toUpperCase();
            counts.set(code, (counts.get(code) || 0) + 1);
          }

          // Extract coordinates for bubble points
          const coords = data?.projectCoordinates || data?.coordinates || data?.project_location?.coordinates;
          let lat: number | undefined;
          let lng: number | undefined;
          if (Array.isArray(coords) && coords.length >= 2 &&
              typeof coords[0] === 'number' && typeof coords[1] === 'number') {
            const a = coords[0];
            const b = coords[1];
            if (Math.abs(a) <= 90 && Math.abs(b) <= 180) {
              lat = a; lng = b;
            } else {
              // assume [lng, lat]
              lat = b; lng = a;
            }
          } else if (coords && typeof coords === 'object') {
            const a = coords.lat ?? coords.latitude;
            const b = coords.lng ?? coords.lon ?? coords.longitude;
            if (typeof a === 'number' && typeof b === 'number') { lat = a; lng = b; }
          }
          if (typeof lat === 'number' && typeof lng === 'number') {
            points.push({
              lat,
              lng,
              label: data?.projectName || 'Project',
              stateCode: stateCode || undefined,
              city: data?.projectLocation?.county || data?.projectLocation?.city,
              country: 'USA',
              continent: 'North America',
              projectId: doc.id,
              dcMW: typeof data?.pvSystemDesign?.dc_capacity_mw === 'number' ? data.pvSystemDesign.dc_capacity_mw : undefined,
              acMW: typeof data?.pvSystemDesign?.ac_capacity_mw === 'number' ? data.pvSystemDesign.ac_capacity_mw : undefined
            });
          }
        };
        ownedSnap.forEach(pushDoc);
        sharedSnap.forEach(pushDoc);
        setStateCounts(Array.from(counts.entries()).map(([stateCode, count]) => ({ stateCode, count })));
        setProjectPoints(points);
      } catch (err) {
        console.error('Error fetching project state counts:', err);
      }
    };

    fetchRecentProjects();
    fetchStateCounts();
    const fetchOrgAndCredits = async () => {
      if (!user) return;
      try {
        setOrgLoading(true);
        const db = getFirestore();
        const userDoc = await getDoc(doc(db, 'users', user.uid));
        const userData: any = userDoc.data() || {};
        const orgId: string | undefined = userData.organizationId;
        
        // Build per-month usage series from wallet transactions (source of truth)
        // Only show usage if user has an organization (wallet is org-level)
        if (orgId) {
          try {
            // Get wallet to get total credits used
            const wallet = await stripeApi.getMyWallet();
            const totalUsed = wallet.totalCreditsUsed;
            
            // Get transactions to build monthly chart
            const transactions = await stripeApi.getMyTransactions(100); // Get last 100 transactions
            
            // Filter for credit deduction transactions only
            const creditDeductions = transactions.filter(t => 
              t.type === 'credit_deduction' && t.status === 'completed'
            );
            
            // Build monthly usage map
            const monthToCount = new Map<string, number>();
            let earliestActivityDate: Date | undefined;
            
            creditDeductions.forEach(transaction => {
              const date = new Date(transaction.createdAt);
              const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
              // Each credit_deduction transaction is -1 credit, so count as 1 usage
              monthToCount.set(monthKey, (monthToCount.get(monthKey) || 0) + 1);
              if (!earliestActivityDate || date < earliestActivityDate) {
                earliestActivityDate = date;
              }
            });
            
            const labels: string[] = [];
            const values: number[] = [];
            const today = new Date();
            const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

            // Determine start month: earliest activity or user's createdAt
            let startDate: Date | undefined = earliestActivityDate;
            const userCreatedAt = userData?.createdAt?.toDate ? userData.createdAt.toDate() : undefined;
            if (!startDate && userCreatedAt) {
              startDate = userCreatedAt;
            }
            // If still undefined, default to last 12 months
            if (!startDate) {
              startDate = new Date(today.getFullYear(), today.getMonth() - 11, 1);
            }
            // Snap to the first day of the start month
            startDate = new Date(startDate.getFullYear(), startDate.getMonth(), 1);

            // Build continuous series from start to current month
            for (let d = new Date(startDate); d <= new Date(today.getFullYear(), today.getMonth(), 1); d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
              const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
              labels.push(monthNames[d.getMonth()]);
              values.push(monthToCount.get(monthKey) || 0);
            }
            
            setUsageRangeLabel(`Your Report Credits Usage (Since ${monthNames[startDate.getMonth()]} ${startDate.getFullYear()})`);
            setUserCreditsUsed(totalUsed); // Use wallet's totalCreditsUsed (source of truth)
            setUserUsageLabels(labels);
            setUserUsageCounts(values);
          } catch (e) {
            console.error('Error fetching wallet transactions for usage:', e);
            // Fallback: set to 0 if wallet fetch fails
            setUserCreditsUsed(0);
            setUserUsageLabels([]);
            setUserUsageCounts([]);
          }
        } else {
          // No organization - no wallet, so no usage to show
          setUserCreditsUsed(0);
          setUserUsageLabels([]);
          setUserUsageCounts([]);
        }

        if (orgId) {
          const orgSnap = await getDoc(doc(db, 'organizations', orgId));
          const org = orgSnap.data() || {};
          setOrgName(org.name || 'Organization');

          if (org.subscriptionId) {
            const subSnap = await getDoc(doc(db, 'subscriptions', org.subscriptionId));
            const sub = subSnap.data() || {};
            setPlanLabel(sub.planName || sub.period || 'Active Plan');
            setCreditsLimit(typeof sub.totalReportLimit === 'number' ? sub.totalReportLimit : 0);
            
            // Get wallet data from wallet service (source of truth for credits)
            try {
              const wallet = await stripeApi.getMyWallet();
              // Credits used = total earned - available credits
              const used = wallet.totalCreditsEarned - wallet.credits;
              setCreditsUsed(used);
              console.log('Wallet data:', { 
                available: wallet.credits, 
                used: used, 
                totalEarned: wallet.totalCreditsEarned,
                totalUsed: wallet.totalCreditsUsed 
              });
            } catch (e) {
              console.error('Error fetching wallet:', e);
              // Fallback: calculate from reports if wallet fetch fails
              try {
                const reportsRef = collection(db, 'reports');
                const q = query(reportsRef, where('organizationId', '==', orgId));
                const snapshot = await getDocs(q);
                let used = 0;
                snapshot.forEach(d => {
                  const data: any = d.data();
                  const count = Number(data?.dataGenerationCount) || 0;
                  used += count;
                });
                setCreditsUsed(used);
              } catch (err) {
                setCreditsUsed(0);
              }
            }
          } else {
            setPlanLabel('No Plan');
            setCreditsLimit(0);
            setCreditsUsed(0);
          }
        } else {
          setOrgName('Personal Workspace');
          setPlanLabel('');
          // Without an organization, org-level usage equals the user's usage
          setCreditsUsed(prev => prev || userCreditsUsed);
        }
      } catch (err) {
        console.error('Error fetching org/subscription/credits:', err);
      } finally {
        setOrgLoading(false);
      }
    };

    fetchOrgAndCredits();
  }, [user]);

  // Prepare data for shadcn/recharts area chart (last 12 months)
  const usageChartData = userUsageLabels.map((label, i) => ({
    month: label,
    reports: userUsageCounts[i] || 0,
  }));
  const usageChartConfig: ChartConfig = {
    reports: { label: 'Reports', color: 'var(--chart-1)' },
  };

  // Show numbers at three points: start, middle, end (clear, minimal)
  const ThreePointLabel = (props: any) => {
    const { x, y, index, value } = props;
    const length = usageChartData.length;
    if (!length || typeof index !== 'number') return null;
    const mid = Math.floor((length - 1) / 2);
    const isStart = index === 0;
    const isMid = index === mid;
    const isEnd = index === length - 1;
    if (!(isStart || isMid || isEnd) || typeof x !== 'number' || typeof y !== 'number') return null;
    const anchor = isStart ? 'start' : isEnd ? 'end' : 'middle';
    const dx = isStart ? 10 : isEnd ? -10 : 0;
    // Keep labels inside the chart: if near top, place below the point
    const topPadding = 14;
    const aboveY = y - 10;
    const belowY = y + 16;
    const labelY = aboveY < topPadding ? belowY : aboveY;
    return (
      <text
        x={x + dx}
        y={labelY}
        textAnchor={anchor as any}
        fontSize={12}
        fontWeight={600}
        className="text-foreground"
        fill="currentColor"
        stroke="black"
        strokeOpacity={0.25}
        strokeWidth={2}
        paintOrder="stroke fill"
      >
        {value}
      </text>
    );
  };

  // Dots on start, middle, end for clarity
  const ThreePointDot = (props: any) => {
    const { cx, cy, index } = props;
    const length = usageChartData.length;
    if (!length || typeof index !== 'number') return null;
    const mid = Math.floor((length - 1) / 2);
    const show = index === 0 || index === mid || index === length - 1;
    if (!show || typeof cx !== 'number' || typeof cy !== 'number') return null;
    return <circle cx={cx} cy={cy} r={2.5} fill="var(--color-reports)" />;
  };

  return (
    <div className="container mx-auto p-6">
      <h1 className="text-2xl font-bold mb-6">Dashboard</h1>
      
      <div className="grid grid-cols-12 gap-6">
        {/* Projects Column */}
        <div className="col-span-12 lg:col-span-4">

          <Card className="space-y-6">
            {/* Create New Project Section */}
            <div className="space-y-2 pl-6 pr-6">
              <h3 className="text-lg font-semibold">Create New Project</h3>
              <p className="text-sm text-muted-foreground">
                Start a new solar project analysis
              </p>
              <Button onClick={() => navigate('/map')} className="gap-2">
                <Plus className="h-4 w-4" />
                New Project
              </Button>
            </div>

           <hr className="my-1" />

            {/* Recent Projects Section */}
            <div className="space-y-4 p-6 pt-0">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">Recent Projects</h3>
                <Button onClick={() => navigate('/projects')} variant="ghost" size="sm" className="gap-2">
                  View All Projects
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
              {isProjectsLoading ? (
                <LoadingSkeletons />
              ) : recentProjects.length > 0 ? (
                <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
                  {recentProjects.map(project => (
                    <div 
                      key={project.id}
                      className="p-4 rounded-lg hover:bg-muted/50 transition-colors relative group border-l-4"
                      style={{ 
                        borderLeftColor: project.projectType === 'solar' 
                          ? '#f59e0b' 
                          : project.projectType === 'bess' 
                          ? '#10b981' 
                          : project.projectType === 'datacenter'
                          ? '#3b82f6'
                          : project.projectType === 'wind' 
                          ? '#60a5fa' 
                          : '#10b981' 
                      }}
                    >
                      <div 
                        className="absolute top-2 right-2 flex items-center gap-1 text-xs text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        onClick={() => navigate(`/map?projectId=${project.id}`)}
                      >
                        <span>Open</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </div>
                      <div onClick={() => navigate(`/map?projectId=${project.id}`)} className="cursor-pointer">
                        <div className="flex items-center justify-between pr-12">
                          <div className="flex items-center gap-2">
                            {project.projectType === 'solar' ? (
                              <SunIcon className="h-4 w-4 text-amber-500" />
                            ) : project.projectType === 'bess' ? (
                              <BatteryCharging className="h-4 w-4 text-emerald-500" />
                            ) : project.projectType === 'datacenter' ? (
                              <Server className="h-4 w-4 text-blue-500" />
                            ) : project.projectType === 'wind' ? (
                              <Wind className="h-4 w-4 text-blue-500" />
                            ) : (
                              <BatteryCharging className="h-4 w-4 text-emerald-500" />
                            )}
                            <h4 className="font-medium flex items-center gap-2">
                              {project.projectName}
                              {project.isShared && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 border border-purple-300/50">Shared</span>
                              )}
                            </h4>
                          </div>
                          <div />
                        </div>
                        <ProjectTypeTag project={project} className="mt-1" />
                        <div className="mt-2 space-y-1 text-sm">
                          {formatProjectLocation(project) && (
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <MapPin className="h-3 w-3" />
                              {formatProjectLocation(project)}
                            </div>
                          )}
                          {(project.pvSystemDesign?.dc_capacity_mw !== undefined || project.pvSystemDesign?.ac_capacity_mw !== undefined) && (
                            <div className="text-muted-foreground text-xs">
                              DC/AC: {project.pvSystemDesign?.dc_capacity_mw ?? '-'} / {project.pvSystemDesign?.ac_capacity_mw ?? '-'} MW
                            </div>
                          )}
                          <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Calendar className="h-3 w-3" />
                            <span>{formatDate(project.updatedAt)}</span>
                          </div>
                          {project.areaSize && (
                            <div className="text-muted-foreground text-xs">
                              Area: {project.areaSize.toLocaleString()} acres
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : projectsLoadError ? (
                <LoadErrorCard
                  message={projectsLoadError}
                  onRetry={() => void fetchRecentProjects()}
                  compact
                />
              ) : (
                <div className="text-center py-4">
                  <p className="text-muted-foreground">No projects yet</p>
                  <p className="text-sm text-muted-foreground">
                    Create your first project to get started with EPSA.
                  </p>
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Projects by State Mini Map - Right Column */}
        <div className="col-span-12 lg:col-span-8">
          <div className="mb-4">
            <Card className="p-4">
            

              {orgLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                  <Skeleton className="h-6 w-1/2" />
                  <Skeleton className="h-2 w-full" />
                  <Skeleton className="h-6 w-1/3" />
                </div>
              ) : (
                <div className="space-y-4">
                  <div>
                    <div className="text-xl font-semibold">{orgName || '-'}</div>
                    {planLabel && (
                      <div className="text-sm text-muted-foreground mt-1">{planLabel}</div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <CreditCard className="h-4 w-4 text-purple-500" />
                        <span className="text-sm text-muted-foreground">Report Credits</span>
                      </div>
                      <div className="text-2xl font-bold">
                        {creditsLimit > 0 ? `${creditsLimit - creditsUsed}/${creditsLimit}` : creditsUsed}
                        <span className="text-sm text-muted-foreground ml-1 font-normal">available</span>
                      </div>
                      <div className="mt-2">
                        <Progress value={creditsLimit ? Math.min(100, (creditsUsed / creditsLimit) * 100) : 0} />
                      </div>
                    </div>

                    <div className="-mt-18">
                      <div className="flex items-center gap-2 mb-1">
                        <CreditCard className="h-4 w-4 text-emerald-500" />
                        <span className="text-sm text-muted-foreground">{usageRangeLabel}</span>
                      </div>
                      <div className="text-2xl font-semibold">{userCreditsUsed.toLocaleString()}</div>
                      {/* Remove legend-like stats for cleaner minimal display */}
                      <div className="h-24 mt-2">
                        <ChartContainer config={usageChartConfig} className="h-full w-full">
                          <AreaChart data={usageChartData} margin={{ top: 12, right: 16, bottom: 8, left: 16 }}>
                            <defs>
                              <linearGradient id="fillReports" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="var(--color-reports)" stopOpacity={0.35} />
                                <stop offset="95%" stopColor="var(--color-reports)" stopOpacity={0} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid vertical={false} horizontal={false} />
                            <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={6} />
                            <YAxis hide domain={[0, 'dataMax + 2']} />
                            <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                            <Area type="monotone" dataKey="reports" stroke="var(--color-reports)" strokeWidth={2} dot={<ThreePointDot />} activeDot={false} fill="url(#fillReports)">
                              <LabelList dataKey="reports" content={<ThreePointLabel />} />
                            </Area>
                          </AreaChart>
                        </ChartContainer>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

          <USProjectMap data={stateCounts} points={projectPoints} title="Projects by State" height={400} />
        </div>
      </div>
    </div>
  );
}
