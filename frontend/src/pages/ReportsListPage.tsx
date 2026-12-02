import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, FileDown, Loader2, RefreshCw, Search, Check } from 'lucide-react';
import { PaginatedTableSkeleton } from '@/components/PaginatedTableSkeleton';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { isHybridProject, projectTypeLabel, type ProjectType } from '@/constants/projectTypes';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface ReportRow {
  jobId: string;
  projectName: string;
  projectNo: string;
  reportName: string | null;
  generatedAt: string;
  /** Primary type at report time, plus the project's hybrid components. */
  projectType: string;
  projectComponents?: string[];
  status: string;
  creditsUsed: number;
  hasPdf: boolean;
  hasDocx: boolean;
}

export default function ReportsListPage() {
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null); // key: `${jobId}-${format}`
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [projectTypeFilter, setProjectTypeFilter] = useState<'all' | ProjectType | 'hybrid'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalRecords, setTotalRecords] = useState(0);
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, projectTypeFilter]);

  useEffect(() => {
    const fetchReports = async () => {
      if (!user) return;

      setLoading(true);
      try {
        // Build project name map from Firestore (single query).
        const projectsRef = collection(db, 'projects');
        const projectQuery = query(projectsRef, where('userId', '==', user.uid));
        const projectsSnapshot = await getDocs(projectQuery);
        const projectNameById = new Map<string, string>();
        const projectComponentsById = new Map<string, string[]>();
        const hybridProjectIds: string[] = [];
        projectsSnapshot.docs.forEach((docSnap) => {
          const data = docSnap.data() as any;
          projectNameById.set(docSnap.id, data.projectName || 'Untitled Project');
          if (isHybridProject(data)) {
            projectComponentsById.set(docSnap.id, data.projectComponents);
            hybridProjectIds.push(docSnap.id);
          }
        });

        // Single backend call with server-side pagination and filters.
        const { data } = await api.get<{
          items: Array<{
            id: string;
            project_id: string;
            project_type: string;
            status: string;
            created_at: string | null;
            completed_at: string | null;
            has_pdf: boolean;
            has_docx: boolean;
            credits_used: number;
            report_name?: string | null;
          }>;
          pagination: {
            page: number;
            page_size: number;
            total_records: number;
            total_pages: number;
          };
        }>('/reports/jobs/mine', {
          params: {
            page: currentPage,
            page_size: 10,
            ...(debouncedSearch ? { search: debouncedSearch } : {}),
            ...(projectTypeFilter === 'hybrid'
              ? { project_ids: hybridProjectIds.join(',') }
              : projectTypeFilter !== 'all' ? { project_type: projectTypeFilter } : {}),
          },
        });

        const fetchedReports = (Array.isArray(data?.items) ? data.items : [])
          .map((job) => ({
            jobId: job.id,
            projectName: projectNameById.get(job.project_id) || 'Untitled Project',
            projectNo: job.project_id,
            reportName: job.report_name?.trim() ? job.report_name.trim() : null,
            generatedAt: job.completed_at || job.created_at || '',
            projectType: job.project_type || 'solar',
            projectComponents: projectComponentsById.get(job.project_id),
            status: job.status,
            creditsUsed: job.credits_used ?? 0,
            hasPdf: !!job.has_pdf,
            hasDocx: !!job.has_docx,
          }))
          .sort((a, b) => new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime());

        setReports(fetchedReports);
        setTotalPages(data?.pagination?.total_pages ?? 0);
        setTotalRecords(data?.pagination?.total_records ?? 0);
      } catch (error) {
        console.error('Error fetching reports:', error);
        toast.error('Failed to load generated reports');
      } finally {
        setLoading(false);
      }
    };

    fetchReports();
  }, [user, currentPage, debouncedSearch, projectTypeFilter]);

  const handleDownload = async (report: ReportRow, format: 'pdf' | 'docx') => {
    const loadingToast = toast.loading('Downloading report...');
    const key = `${report.jobId}-${format}`;
    try {
      setDownloading(key);
      const safeProjectName = (report.projectName || 'project')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const filename = `${safeProjectName}_EPSA_report.${format}`;

      const { data } = await api.get<{ download_url: string }>(`/reports/jobs/${report.jobId}/download`, {
        params: { format, filename },
      });

      if (!data?.download_url) {
        throw new Error('Download link not available');
      }

      window.location.assign(data.download_url);

      toast.dismiss(loadingToast);
      toast.success('Report downloaded successfully!');
    } catch (error) {
      console.error('Error downloading report:', error);
      toast.dismiss(loadingToast);
      toast.error('Failed to download report');
    } finally {
      setDownloading(null);
    }
  };

  const handleView = (report: ReportRow) => {
    // navigate(`/report/${report.projectNo}?jobId=${report.jobId}`);
    window.open(`/report/${report.projectNo}?jobId=${report.jobId}`,"_blank")
  };

  const handleRegenerate = (projectNo: string) => {
    navigate(`/map?projectId=${projectNo}`);
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="container mx-auto py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Generated Reports</h1>
        <div className="relative w-64">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search projects..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8"
          />
        </div>
      </div>

      <div className="mb-4 flex items-center gap-3">
        <label className="text-sm text-muted-foreground">Project Type</label>
        <select
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={projectTypeFilter}
          onChange={(e) => setProjectTypeFilter(e.target.value as 'all' | ProjectType | 'hybrid')}
        >
          <option value="all">All</option>
          <option value="solar">Solar</option>
          <option value="bess">BESS</option>
          <option value="datacenter">Datacenter</option>
          <option value="hybrid">Hybrid</option>
        </select>
        <span className="text-sm text-muted-foreground">Total: {totalRecords}</span>
      </div>
      
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Project Name</TableHead>
              <TableHead>Report name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Generated At</TableHead>
              <TableHead>Credits Used</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <PaginatedTableSkeleton rows={10} columns={7} />
            ) : reports.map((report) => (
              <TableRow key={report.jobId}>
                <TableCell className="font-medium">{report.projectName}</TableCell>
                <TableCell className="text-muted-foreground">
                  {report.reportName ?? 'No name'}
                </TableCell>
                <TableCell>{projectTypeLabel(report)}</TableCell>
                <TableCell>{formatDate(report.generatedAt)}</TableCell>
                <TableCell>{report.creditsUsed}</TableCell>
                <TableCell className="capitalize">
                  {report.status === 'completed' ? (
                    <span className="inline-flex items-center gap-1.5" title="Completed">
                      <Check className="h-4 w-4 text-green-600" aria-hidden />
                    </span>
                  ) : (
                    report.status
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => handleView(report)}
                    >
                      <Eye className="h-4 w-4 mr-1" />
                      View
                    </Button>
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => handleDownload(report, 'pdf')}
                      disabled={!report.hasPdf || downloading === `${report.jobId}-pdf`}
                    >
                      <FileDown className="h-4 w-4 mr-1" />
                      {downloading === `${report.jobId}-pdf` ? 'Downloading...' : 'Download PDF'}
                    </Button>
                    {report.hasDocx && (
                      <Button
                        variant="default"
                        size="sm"
                        onClick={() => handleDownload(report, 'docx')}
                        disabled={downloading === `${report.jobId}-docx`}
                      >
                        <FileDown className="h-4 w-4 mr-1" />
                        {downloading === `${report.jobId}-docx` ? 'Downloading...' : 'Download DOCX'}
                      </Button>
                    )}
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => handleRegenerate(report.projectNo)}
                    >
                      <RefreshCw className="h-4 w-4 mr-1" />
                      Regenerate
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {!loading && reports.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  No generated reports found yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        {loading ? (
          <span className="text-sm text-muted-foreground flex items-center gap-2 mr-auto">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading reports…
          </span>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          disabled={loading || currentPage <= 1}
          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
        >
          Previous
        </Button>
        <span className="text-sm text-muted-foreground">
          Page {totalPages === 0 ? 0 : currentPage} of {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={loading || currentPage >= totalPages}
          onClick={() => setCurrentPage((p) => p + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
} 