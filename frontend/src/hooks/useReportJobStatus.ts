import { useState, useEffect, useRef } from 'react';
import { api, API_BASE_URL } from '@/lib/api';

export interface ReportJobStatus {
  status: string;
  completed: number;
  total: number;
  message: string;
  reportJsonPath?: string;
  error?: string;
  /** ISO 8601 from API; used for stale / long-wait UX */
  createdAt?: string;
  /** Running jobs: fetching_data | capturing_maps | finalizing */
  stage?: string | null;
  /** Attempt number when a job was restarted after its worker stopped */
  attempt?: number | null;
  /** Epoch seconds of the worker's last heartbeat */
  lastUpdateAt?: number | null;
  failedSections?: string[];
  /** completed_with_warnings: which sections could not be generated */
  warning?: string;
  canCancel?: boolean;
  canRetry?: boolean;
}

/** A report that can be opened and exported. */
export function isViewableStatus(status: string | undefined): boolean {
  return status === 'completed' || status === 'completed_with_warnings';
}

/** Anything that is not waiting or running has ended, including statuses this build does not know. */
export function isTerminalStatus(status: string | undefined): boolean {
  return !!status && status !== 'unknown' && !isActiveStatus(status);
}

export function isActiveStatus(status: string | undefined): boolean {
  return status === 'queued' || status === 'processing';
}

export const REPORT_STAGE_LABELS: Record<string, string> = {
  fetching_data: 'Collecting data',
  capturing_maps: 'Capturing maps',
  finalizing: 'Finalizing',
};

/** Stop a queued or running report (it is not charged). */
export async function cancelReportJob(jobId: string): Promise<void> {
  await api.post(`/reports/jobs/${jobId}/cancel`);
}

/** Start a new report with the sections of a failed or cancelled one. Returns the new job id. */
export async function retryReportJob(jobId: string): Promise<string | undefined> {
  const { data } = await api.post(`/reports/jobs/${jobId}/retry`);
  return data?.job_id as string | undefined;
}

type ConnectionMode = 'sse' | 'polling' | 'idle';

const POLL_MS_INITIAL = 8000;
const POLL_MS_MAX = 30000;
const ONE_HOUR_MS = 60 * 60 * 1000;
const THREE_HOUR_MS = 3 * 60 * 60 * 1000;

const PRE_STREAM_HINTS = [
  'Connecting for live progress…',
  'Your report is in the queue or starting on the server.',
  'Hang tight—section progress will appear once the live stream connects.',
];

function mapPayload(data: Record<string, unknown>): ReportJobStatus {
  const status = (data.status as string) || 'unknown';
  const msg =
    typeof data.message === 'string'
      ? data.message
      : typeof data.error === 'string'
        ? data.error
        : '';
  const createdAt =
    typeof data.created_at === 'string'
      ? data.created_at
      : typeof data.createdAt === 'string'
        ? data.createdAt
        : undefined;
  return {
    status,
    completed: (data.completed as number) ?? 0,
    total: (data.total as number) ?? 0,
    message: msg,
    reportJsonPath: data.reportJsonPath as string | undefined,
    error: status === 'failed' || status === 'cancelled' ? msg : undefined,
    createdAt,
    stage: (data.stage as string | null | undefined) ?? null,
    attempt: (data.attempt as number | null | undefined) ?? null,
    lastUpdateAt: (data.lastUpdateAt as number | null | undefined) ?? null,
    failedSections: Array.isArray(data.failedSections) ? (data.failedSections as string[]) : [],
    warning: typeof data.warning === 'string' ? data.warning : undefined,
    canCancel: data.canCancel === true,
    canRetry: data.canRetry === true,
  };
}

function jobAgeMs(createdAtIso: string | undefined): number | null {
  if (!createdAtIso) return null;
  const t = Date.parse(createdAtIso);
  if (Number.isNaN(t)) return null;
  return Date.now() - t;
}

async function fetchStatusSnapshot(
  jobId: string,
  token: string | undefined
): Promise<ReportJobStatus | null> {
  const url = `${API_BASE_URL}/reports/jobs/${jobId}/status`;
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Record<string, unknown>;
  return mapPayload(data);
}

export function useReportJobStatus(jobId: string | null) {
  const [status, setStatus] = useState<ReportJobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('idle');
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const [staleAbandoned, setStaleAbandoned] = useState(false);
  const [preStreamHintIndex, setPreStreamHintIndex] = useState(0);
  const pollBackoffMs = useRef(POLL_MS_INITIAL);
  const sseReaderRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);

  useEffect(() => {
    if (!jobId) {
      setStatus(null);
      setError(null);
      setConnectionMode('idle');
      setStatusHint(null);
      setStaleAbandoned(false);
      setPreStreamHintIndex(0);
      pollBackoffMs.current = POLL_MS_INITIAL;
      return;
    }

    setStaleAbandoned(false);
    setPreStreamHintIndex(0);
    pollBackoffMs.current = POLL_MS_INITIAL;

    let aborted = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    const streamUrl = `${API_BASE_URL}/reports/jobs/${jobId}/status/stream`;
    const abortController = new AbortController();

    const clearPoll = () => {
      if (pollTimer != null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const stopLiveTracking = (reason?: string) => {
      clearPoll();
      abortController.abort();
      void sseReaderRef.current?.cancel().catch(() => {});
      sseReaderRef.current = null;
      if (!aborted && reason) {
        setStatusHint(reason);
      }
      if (!aborted) {
        setConnectionMode('idle');
      }
    };

    const checkAbandonIfStale = (snap: ReportJobStatus): boolean => {
      if (!isActiveStatus(snap.status)) return false;
      const age = jobAgeMs(snap.createdAt);
      if (age == null || age <= THREE_HOUR_MS) return false;
      if (!aborted) {
        setStaleAbandoned(true);
        stopLiveTracking(
          'This job has been queued or processing for over 3 hours and may have stalled. You can start a new report.'
        );
      }
      return true;
    };

    /** @returns true if polling/SSE should not continue for this job */
    const applySnapshot = (snap: ReportJobStatus | null, clearHint?: boolean): boolean => {
      if (aborted || !snap) return false;
      setStatus(snap);
      if (checkAbandonIfStale(snap)) return true;
      if (clearHint) setStatusHint(null);
      if (isTerminalStatus(snap.status)) {
        clearPoll();
        setError(null);
        setConnectionMode('idle');
        setStatusHint(null);
        return true;
      }
      return false;
    };

    const scheduleNextPoll = (tick: () => Promise<void>) => {
      clearPoll();
      const delay = pollBackoffMs.current;
      pollTimer = setTimeout(() => void tick(), delay);
      pollBackoffMs.current = Math.min(Math.floor(delay * 1.35), POLL_MS_MAX);
    };

    const startPolling = (reason: string) => {
      if (aborted) return;
      void sseReaderRef.current?.cancel().catch(() => {});
      sseReaderRef.current = null;
      clearPoll();
      pollBackoffMs.current = POLL_MS_INITIAL;
      setConnectionMode('polling');
      setStatusHint(reason);
      setError(null);

      const tick = async () => {
        if (aborted) return;
        try {
          const { auth } = await import('@/lib/firebase');
          const token = await auth.currentUser?.getIdToken();
          const snap = await fetchStatusSnapshot(jobId, token);
          const done = applySnapshot(snap, true);
          if (aborted || done) return;
          scheduleNextPoll(tick);
        } catch (e) {
          if (aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
          if (!aborted) {
            setStatusHint(
              'Still checking progress occasionally. If this lasts a long time, refresh or return from the map.'
            );
            scheduleNextPoll(tick);
          }
        }
      };

      void tick();
    };

    const runSse = async () => {
      setError(null);
      setConnectionMode('sse');

      try {
        const { auth } = await import('@/lib/firebase');
        const token = await auth.currentUser?.getIdToken();
        const response = await fetch(streamUrl, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          signal: abortController.signal,
        });
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            setError('Not authorized to view this job.');
            return;
          }
          if (!aborted) {
            startPolling('Live updates paused (server error). Checking status less often.');
          }
          return;
        }
        const reader = response.body?.getReader() ?? null;
        if (!reader) {
          if (!aborted) {
            startPolling('Live updates unavailable. Checking whether your report is still processing…');
          }
          return;
        }
        sseReaderRef.current = reader;
        const decoder = new TextDecoder();
        let buffer = '';
        let lastSnap: ReportJobStatus | null = null;
        while (!aborted) {
          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await reader.read();
          } catch (e) {
            if (aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
            throw e;
          }
          const { done, value } = readResult;
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            try {
              const raw = JSON.parse(line.slice(6)) as Record<string, unknown>;
              if (raw.type === 'error') {
                const msg = typeof raw.message === 'string' ? raw.message : '';
                if (msg === 'Timeout' || /timeout/i.test(msg)) {
                  if (!aborted) {
                    startPolling('Long-running job: switched to periodic status checks.');
                  }
                  return;
                }
                if (msg === 'Job not found' || /not found/i.test(msg)) {
                  setError('Report job not found.');
                  return;
                }
                if (msg.includes('Access denied')) {
                  setError('Access denied for this report job.');
                  return;
                }
                if (!aborted) {
                  startPolling('Connection interrupted; continuing to check progress.');
                }
                return;
              }
              const snap = mapPayload(raw);
              lastSnap = snap;
              setStatus(snap);
              setStatusHint(null);
              if (checkAbandonIfStale(snap)) return;
              if (isTerminalStatus(snap.status)) {
                setError(null);
                setConnectionMode('idle');
                sseReaderRef.current = null;
                return;
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
        sseReaderRef.current = null;
        if (aborted) return;
        if (lastSnap && isActiveStatus(lastSnap.status)) {
          if (checkAbandonIfStale(lastSnap)) return;
          startPolling('Live stream ended while your report was still running. Checking progress…');
        }
      } catch (err) {
        sseReaderRef.current = null;
        if (aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        const msg = err instanceof Error ? err.message : 'Connection failed';
        startPolling(
          msg === 'Failed to fetch' || msg.includes('Network')
            ? 'Network interrupted live updates. Checking whether your report is still processing…'
            : 'Live status unavailable. Checking progress…'
        );
      }
    };

    void runSse();

    return () => {
      aborted = true;
      clearPoll();
      abortController.abort();
      void sseReaderRef.current?.cancel().catch(() => {});
      sseReaderRef.current = null;
    };
  }, [jobId]);

  useEffect(() => {
    if (!jobId || status != null || connectionMode !== 'sse') return;
    const id = window.setInterval(() => {
      setPreStreamHintIndex((i) => (i + 1) % PRE_STREAM_HINTS.length);
    }, 12000);
    return () => clearInterval(id);
  }, [jobId, status, connectionMode]);

  const ageMs = jobAgeMs(status?.createdAt);
  const showLongWaitTip =
    !!jobId &&
    !staleAbandoned &&
    ageMs != null &&
    ageMs >= ONE_HOUR_MS &&
    ageMs < THREE_HOUR_MS &&
    !!status &&
    isActiveStatus(status.status);

  const preStreamHint =
    jobId && status == null && connectionMode === 'sse' ? PRE_STREAM_HINTS[preStreamHintIndex] : null;

  return {
    status,
    error,
    connectionMode,
    statusHint,
    staleAbandoned,
    showLongWaitTip,
    preStreamHint,
  };
}
