import { useState, useEffect, useRef, useCallback } from 'react';
import { getCachedSection, setCachedSection } from '@/lib/reportSectionCache';

export interface SectionScreenshotInfo {
  screenshot_url: string | null;
  screenshots: Record<string, string>;
}

export interface ReportManifest {
  project_id: string;
  project_type: string;
  sections_available: string[];
  section_urls: Record<string, string>;
  screenshot_urls: Record<string, string>;
  section_screenshots?: Record<string, SectionScreenshotInfo>;
  legacy: boolean;
}

interface UseReportManifestResult {
  manifest: ReportManifest | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

const MANIFEST_CACHE_KEY = '__manifest__';
const MANIFEST_TTL_MS = 50 * 60 * 1000; // 50 min (signed URLs in section_screenshots expire at 60)

export function useReportManifest(jobId: string | null): UseReportManifestResult {
  const [manifest, setManifest] = useState<ReportManifest | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fetchCountRef = useRef(0);

  const fetchManifest = useCallback(async () => {
    if (!jobId) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const fetchId = ++fetchCountRef.current;

    setIsLoading(true);
    setError(null);

    // Check IndexedDB cache first for instant load on repeat visits
    try {
      const cached = await getCachedSection(jobId, MANIFEST_CACHE_KEY);
      if (cached && fetchId === fetchCountRef.current && !controller.signal.aborted) {
        const payload = cached as { manifest: ReportManifest; cachedAt: number };
        if (payload.manifest && Date.now() - payload.cachedAt < MANIFEST_TTL_MS) {
          setManifest(payload.manifest);
          setIsLoading(false);
          return;
        }
      }
    } catch { /* cache miss */ }

    try {
      const { api } = await import('@/lib/api');
      const { data } = await api.get<ReportManifest>(`/reports/jobs/${jobId}/manifest`, {
        signal: controller.signal,
      });

      if (fetchId !== fetchCountRef.current) return;
      setManifest(data);

      // Cache manifest for instant repeat visits
      setCachedSection(jobId, MANIFEST_CACHE_KEY, { manifest: data, cachedAt: Date.now() }, MANIFEST_TTL_MS).catch(() => {});
    } catch (err: any) {
      if (err?.name === 'CanceledError' || controller.signal.aborted) return;
      if (fetchId !== fetchCountRef.current) return;
      const detail = err?.response?.data?.detail ?? err?.message ?? 'Failed to load report manifest';
      setError(typeof detail === 'string' ? detail : JSON.stringify(detail));
      setManifest(null);
    } finally {
      if (fetchId === fetchCountRef.current) {
        setIsLoading(false);
      }
    }
  }, [jobId]);

  useEffect(() => {
    if (!jobId) {
      setManifest(null);
      setError(null);
      setIsLoading(false);
      return;
    }
    fetchManifest();
    return () => {
      abortRef.current?.abort();
    };
  }, [jobId, fetchManifest]);

  return { manifest, isLoading, error, refetch: fetchManifest };
}
