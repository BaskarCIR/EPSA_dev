import { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { 
  FullReportRequest, 
  SectionData, 
  ReportProgress, 
  CompletionSummary 
} from './report';

interface UseFullReportProps {
  request: FullReportRequest | undefined;
  onRequestStart?: (request: FullReportRequest) => void;
  onRequestComplete?: (request: FullReportRequest) => void;
  onServerAccepted?: (request: FullReportRequest) => void;
  onStatus?: (status: { message?: string; cached?: boolean; completed: number; total: number }) => void;
}

interface UseFullReportReturn {
  reportSections: Record<string, SectionData>;
  progress: ReportProgress;
  completionSummary: CompletionSummary | null;
  error: string | null;
  isLoading: boolean;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';
const DEBOUNCE_DELAY = 300; // 300ms delay

export const useFullReport = ({
  request,
  onRequestStart,
  onRequestComplete,
  onServerAccepted,
  onStatus
}: UseFullReportProps): UseFullReportReturn => {
  const [reportSections, setReportSections] = useState<Record<string, SectionData>>({});
  const [progress, setProgress] = useState<ReportProgress>({ completed: 0, total: 0 });
  const [completionSummary, setCompletionSummary] = useState<CompletionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Add debounce timer ref
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const lastRequestRef = useRef<string | null>(null);
  const streamUnmountedRef = useRef(false);

  useEffect(() => {
    // Don't do anything if request is undefined
    if (!request) {
      console.debug('[useFullReport] Skipping: request is undefined');
      return;
    }

    // Create a request signature to compare with last request
    const requestSignature = JSON.stringify(request);
    
    // If this exact request is already in progress, don't make a duplicate request
    if (requestSignature === lastRequestRef.current && activeRequestRef.current) {
      console.debug('[useFullReport] Skipping: identical request already in progress');
      return;
    }

    // Clear any existing debounce timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Set up new debounce timer
    debounceTimerRef.current = setTimeout(() => {
      streamUnmountedRef.current = false;
      // Abort any existing request
      if (activeRequestRef.current) {
        activeRequestRef.current.abort();
        console.debug('[useFullReport] Aborted previous in-flight request');
      }

      // Reset state on new request
      setReportSections({});
      setProgress({ completed: 0, total: 0 });
      setCompletionSummary(null);
      setError(null);
      setIsLoading(true);

      // Seed locally-available sections before server stream (e.g., Battery Sizing from BESS cache)
      try {
        if ((request as any)?.project_type === 'bess') {
          const cacheKey = `epsa.${request.project_id}.bessCache`;
          const raw = localStorage.getItem(cacheKey);
          if (raw) {
            const cached = JSON.parse(raw);
            if (cached?.layout && cached.layout.type === 'FeatureCollection') {
              const params = cached.params || {};
              const rows = Number.parseInt(String(params.rows ?? 0), 10) || 0;
              const cols = Number.parseInt(String(params.cols ?? 0), 10) || 0;
              const manufacturer = params.manufacturer ?? null;
              const model = params.model ?? null;
              const configuration = params.smartStackConfig ?? null;
              const epcMwh = typeof params.energy_per_container_mwh === 'number' ? params.energy_per_container_mwh : null;
              const reqMw = typeof params.energy_requirement_mw === 'number' ? params.energy_requirement_mw : null;
              const bufPct = typeof params.bufferPercent === 'number' ? params.bufferPercent : null;
              const effPct = typeof params.round_trip_efficiency_pct === 'number' ? params.round_trip_efficiency_pct : null;
              const numContainers = typeof params.numContainers === 'number' ? params.numContainers : (rows * cols || null);

              // Try compute energy backup
              let energyBackupMwh: number | null = null;
              try {
                const confStr = configuration ?? '';
                const m = String(confStr).match(/([\d.]+)/);
                const hours = m ? Number(m[1]) : NaN;
                if (Number.isFinite(reqMw ?? NaN) && Number.isFinite(bufPct ?? NaN) && Number.isFinite(effPct ?? NaN) && Number.isFinite(hours)) {
                  const effFraction = Math.max(0.0001, (effPct as number) / 100);
                  const base = (reqMw as number) * (hours as number);
                  energyBackupMwh = Math.round((base / Math.sqrt(effFraction) * (1 + (bufPct as number) / 100)) * 100) / 100;
                } else if (numContainers && epcMwh) {
                  energyBackupMwh = Math.round((numContainers * epcMwh) * 100) / 100;
                }
              } catch {}

              const batterySizingData = {
                layout_geojson: cached.layout,
                layout: { rows, cols },
                smart_stack: configuration,
                manufacturer,
                model,
                configuration,
                energy_per_container_mwh: epcMwh,
                energy_requirement_mw: reqMw,
                energy_buffer_pct: bufPct,
                round_trip_efficiency_pct: effPct,
                energy_backup_mwh: energyBackupMwh,
                unit_count: numContainers ?? rows * cols,
                num_containers: numContainers ?? rows * cols,
                unit_dimensions_mm: params.unitDimensionsMm ?? null,
                params: {
                  batteryToRoadEdgeFt: Number(params.batteryToRoadEdgeFt ?? 0) || 0,
                  roadToFenceFt: Number(params.roadToFenceFt ?? 0) || 0,
                  internalRoadWidthFt: Number(params.internalRoadWidthFt ?? 0) || 0,
                  mainAccessRoadWidthFt: Number(params.mainAccessRoadWidthFt ?? 0) || 0,
                },
              };
              setReportSections(prev => ({
                ...prev,
                battery_sizing: {
                  data: batterySizingData,
                  timing: { time_taken: 0, status: 'completed', priority: 0 },
                }
              }));
              console.info('[useFullReport] Seeded battery_sizing from local BESS cache');
            }
          }
        }
      } catch (e) {
        console.warn('[useFullReport] Failed to seed battery_sizing from cache', e);
      }

      // Validate request data
      if (!request.project_id) {
        console.warn('[useFullReport] Invalid request data. Required fields missing', {
          hasProjectId: !!request.project_id,
        });
        setError('Invalid request data provided');
        setIsLoading(false);
        return;
      }

      const url = `${API_BASE_URL}/full-report-data/stream`;
      const abortController = new AbortController();
      activeRequestRef.current = abortController;
      lastRequestRef.current = requestSignature;
      
      // Call onRequestStart now that we know we will actually send the request
      onRequestStart?.(request);
      console.debug('[useFullReport] Initiating request to backend', { url, projectId: request.project_id });

      const fetchStream = async () => {
        try {
          const { auth } = await import('@/lib/firebase');
          const token = await auth.currentUser?.getIdToken();
          console.debug('[useFullReport] Auth token present:', !!token);

          const response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'text/event-stream',
              ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(request),
            signal: abortController.signal
          });

          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }

          const reader = response.body?.getReader();
          if (!reader) {
            throw new Error('Response body is not readable');
          }

          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            
            if (done || streamUnmountedRef.current) {
              break;
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            
            // Keep the last line in the buffer if it's incomplete
            buffer = lines.pop() || '';

            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const data = JSON.parse(line.slice(6));

                if (streamUnmountedRef.current) break;

                switch (data.type) {
                  case 'server_accepted':
                    toast.success('Report generation job started', {
                      description: 'Your report is now being processed on the server',
                      duration: 4000,
                    });
                    onServerAccepted?.(request);
                    break;

                  case 'status':
                    onStatus?.({ message: data.message, cached: data.cached, completed: data.completed, total: data.total });
                    setProgress({
                      completed: data.completed,
                      total: data.total
                    });
                    setIsLoading(false);
                    break;

                  case 'section_complete':
                    setReportSections(prev => ({
                      ...prev,
                      [data.section]: {
                        data: data.data,
                        timing: data.timing
                      }
                    }));
                    setProgress({
                      completed: data.completed,
                      total: data.total
                    });
                    break;

                  case 'section_error':
                    setReportSections(prev => ({
                      ...prev,
                      [data.section]: {
                        timing: data.timing,
                        error: data.error
                      }
                    }));
                    break;

                  case 'completion_summary':
                    setCompletionSummary(data);
                    setIsLoading(false);
                    onRequestComplete?.(request);
                    return;

                  case 'error':
                    setError(data.message);
                    setIsLoading(false);
                    return;
                }
              }
            }
          }
        } catch (err: unknown) {
          // Only set error if not unmounted and not aborted
          if (!streamUnmountedRef.current && err instanceof Error && err.name !== 'AbortError') {
            console.error('Error processing stream:', err);
            setError(err.message);
            setIsLoading(false);
          }
        } finally {
          if (activeRequestRef.current === abortController) {
            activeRequestRef.current = null;
            onRequestComplete?.(request);
            console.debug('[useFullReport] Request completed');
          }
        }
      };

      fetchStream();
    }, DEBOUNCE_DELAY);

    return () => {
      streamUnmountedRef.current = true;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (activeRequestRef.current) {
        activeRequestRef.current.abort();
        activeRequestRef.current = null;
        console.debug('[useFullReport] Cleanup: aborted in-flight request');
      }
    };
  }, [request, onRequestStart, onRequestComplete]);

  return {
    reportSections,
    progress,
    completionSummary,
    error,
    isLoading
  };
};