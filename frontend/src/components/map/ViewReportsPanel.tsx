import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Loader2, FileText, Download, ArrowUpDown, RefreshCw, Check } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from '../ui/button';
import { LoadErrorCard } from '@/components/LoadErrorCard';

// Report Job type has same structure as the ReportJob type in the GeneratedReportPanel.tsx
type ReportJob = {
  id: string;
  status: string;
  created_at: string | null;
  completed_at: string | null;
  has_pdf: boolean;
  has_docx: boolean;
  report_name?: string | null;
};

export interface ViewReportsPanelProps {
  projectId: string;
  projectName?: string;
  open: boolean;
  onClose: () => void;
}

function jobTimeMs(job: ReportJob): number {
  const t = job.completed_at || job.created_at;
  if (!t) return 0;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : 0;
}

export default function ViewReportsPanel({ projectId, projectName, open, onClose }: ViewReportsPanelProps) {
  const [jobs, setJobs] = React.useState<ReportJob[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [downloadingExport, setDownloadingExport] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<'desc' | 'asc'>('desc'); // desc = newest first

  // Fetch the report jobs for the project
  const fetchJobs = React.useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const { data } = await api.get<ReportJob[]>('/reports/jobs', { params: { project_id: projectId } });
      setJobs(
        Array.isArray(data)
          ? data.map((j) => ({ ...j, report_name: j.report_name ?? null }))
          : []
      );
    } catch {
      setLoadError('Could not load reports for this project.');
      setJobs([]);
      toast.error('Failed to load generated reports');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  React.useEffect(() => {
    if (!open || !projectId) return;
    void fetchJobs();
  }, [open, projectId, fetchJobs]);

  // Sort the report jobs by the time they were completed
  const sortedJobs = React.useMemo(() => {
    const copy = [...jobs];
    copy.sort((a, b) => {
      const diff = jobTimeMs(a) - jobTimeMs(b);
      return sortDir === 'asc' ? diff : -diff;
    });
    return copy;
  }, [jobs, sortDir]);

  const handleDownload = async (jobId: string, format: 'pdf' | 'docx') => {
    const key = `${jobId}-${format}`;
    setDownloadingExport(key);
    try {
      const safeProjectName = (projectName || 'project')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      const filename = `${safeProjectName}_EPSA_report.${format}`;
      const { data } = await api.get<{ download_url: string }>(`/reports/jobs/${jobId}/download`, {
        params: { format, filename },
      });
      if (data?.download_url) {
        window.location.assign(data.download_url);
      } else {
        toast.error('Download link not available');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.detail ?? err?.message ?? 'Download failed';
      toast.error(typeof msg === 'string' ? msg : 'Download failed');
    } finally {
      setDownloadingExport(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="view-reports-panel"
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ duration: 0.20, ease: 'easeOut' }} // Slower exit animation - 0.18
          className="fixed top-12 left-0 h-[calc(100vh-3rem)] w-[360px] bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-r rounded-lg shadow-lg z-40 flex flex-col"
        >
          <div className="p-4 border-b bg-background/80 flex-shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Generated Reports</h2>
                <p className="text-xs text-muted-foreground truncate max-w-[280px]">
                  {projectName || 'Project'}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 hover:bg-muted"
                onClick={onClose}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="p-4 flex-shrink-0 space-y-3">
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              >
                <ArrowUpDown className="h-4 w-4 mr-2" />
                {sortDir === 'desc' ? 'Newest first' : 'Oldest first'}
              </Button>
              <Button variant="outline" size="sm" onClick={fetchJobs} disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          <div className="px-4 pb-4 overflow-y-auto">
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading…
              </div>
            ) : loadError ? (
              <LoadErrorCard message={loadError} onRetry={fetchJobs} compact />
            ) : sortedJobs.length === 0 ? (
              <div className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">
                No reports yet.
              </div>
            ) : (
              <ul className="space-y-2 rounded-md border bg-muted/20 p-2">
                {sortedJobs.map((job) => {
                  const dateStr = job.completed_at || job.created_at;
                  const timeLabel = dateStr
                    ? new Date(dateStr).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
                    : '';
                  const nameLabel = job.report_name?.trim() ? job.report_name.trim() : 'No name';
                  const canView = job.status === 'completed';
                  return (
                    <li
                      key={job.id}
                      className="flex items-center justify-between gap-2 py-1.5 px-2 rounded border bg-background/60"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="text-sm font-medium text-foreground truncate block">{nameLabel}</span>
                        {timeLabel ? (
                          <span className="text-xs text-muted-foreground">{timeLabel}</span>
                        ) : null}
                      </div>
                      <span className="text-xs capitalize text-muted-foreground shrink-0 flex items-center gap-1" title={job.status}>
                        {job.status === 'completed' ? (
                          <Check className="h-4 w-4 text-green-600" aria-label="Completed" />
                        ) : (
                          job.status
                        )}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {canView && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => window.open(`/report/${projectId}?jobId=${job.id}`, '_blank')}
                          >
                            <FileText className="h-3 w-3 mr-1" />
                            View
                          </Button>
                        )}
                        {job.has_pdf && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={downloadingExport === `${job.id}-pdf`}
                            onClick={() => handleDownload(job.id, 'pdf')}
                          >
                            {downloadingExport === `${job.id}-pdf` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            PDF
                          </Button>
                        )}
                        {job.has_docx && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={downloadingExport === `${job.id}-docx`}
                            onClick={() => handleDownload(job.id, 'docx')}
                          >
                            {downloadingExport === `${job.id}-docx` ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            DOCX
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

