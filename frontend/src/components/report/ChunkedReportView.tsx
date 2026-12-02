import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import type { ProjectType } from '@/constants/projectTypes';
import { Sidebar, ReportSection } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MapComponent, MapComponentRef } from './components/Map';
import { Separator } from '../ui/separator';
import { Badge } from '../ui/badge';
import { ChunkedSectionDetails } from './sections_chunked/ChunkedSectionDetails';
import { useAllSections } from '../../hooks/useAllSections';
import { useReportStore } from '../../stores/reportStore';
import { useSectionLayers } from './utils/useSectionLayers';
import { TabProvider, useTabContext } from './contexts/TabContext';
import { DownloadModal } from './utils/downloadModal';
import { KMLExportModal } from './utils/kmlExportModal';
import type { ReportManifest } from '../../hooks/useReportManifest';

interface ChunkedReportViewProps {
  projectNo: string;
  projectName: string;
  projectType: string;
  /** Hybrid projects: the other technologies (see constants/projectTypes). */
  projectComponents?: ProjectType[];
  locationName: string;
  sections: ReportSection[];
  activeSection: string;
  onSectionChange: (section: string) => void;
  onBack: () => void;
  onProjectNameChange?: (name: string) => void;
  isSavingProjectName?: boolean;
  manifest: ReportManifest;
  jobId: string;
}

function ChunkedReportViewInner({
  projectNo,
  projectName,
  projectType,
  projectComponents,
  locationName,
  sections,
  activeSection,
  onSectionChange,
  onBack,
  onProjectNameChange,
  isSavingProjectName = false,
  manifest,
  jobId,
}: ChunkedReportViewProps) {
  const { currentTab } = useTabContext();
  const detailsPanelRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapComponentRef>(null);
  const aoiFeatures = useReportStore((state) => state.reportData.aoiFeatures);

  // Export modal state
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [isKMLExportModalOpen, setIsKMLExportModalOpen] = useState(false);

  

  // Section ID mapping (hyphenated UI key -> underscore API key)
  const sectionIdMap: Record<string, string> = {
    'nearby-water-body': 'waterbodies',
    'fiber-optics': 'fiber_optics',
    'technology-overview': 'bess_technology_overview',
  };
  const activeSectionKey = sectionIdMap[activeSection] || activeSection.replace(/-/g, '_');

  // Single source of truth: all section data + screenshots
  const { allSections, isLoadingAll, loadedCount, totalCount } =
    useAllSections(jobId, manifest);

  

  // Derive active section data from allSections
  const activeEntry = allSections[activeSectionKey];
  const activeData = activeEntry?.section?.data ?? null;
  const activeScreenshotUrl = activeEntry?.screenshotUrl ?? null;
  const activeScreenshots = activeEntry?.screenshots ?? {};
  // Still on its way (a section whose request failed stops loading once all requests settle).
  const isActiveLoading = !activeData && isLoadingAll;

  // Auxiliary data from allSections (no separate fetches needed)
  const nriEntry = allSections['fema_nri_analysis'];
  const fccEntry = allSections['fcc'];

  const auxiliaryData = useMemo(() => {
    const aux: Record<string, any> = {};
    if (nriEntry?.section?.data) aux.fema_nri_analysis = nriEntry.section.data;
    if (fccEntry?.section?.data) {
      aux.fcc = fccEntry.section.data;
      aux.fcc_screenshots = fccEntry.screenshots ?? {};
    }
    return aux;
  }, [nriEntry, fccEntry]);

  // Filter sidebar sections to only those available in manifest
  const sectionsWithData = useMemo(() => {
    const available = new Set(manifest.sections_available);
    return sections.filter((s) => {
      if (s.id === 'technology-overview') {
        return available.has('bess_technology_overview') || available.has('bess_safety_requirements');
      }
      const dataKey = sectionIdMap[s.id] || s.id.replace(/-/g, '_');
      return available.has(dataKey);
    });
  }, [sections, manifest.sections_available]);

  // Auto-select first section if current one is not available
  useEffect(() => {
    if (sectionsWithData.length === 0) return;
    const ids = new Set(sectionsWithData.map((s) => s.id));
    if (!ids.has(activeSection)) {
      onSectionChange(sectionsWithData[0].id);
    }
  }, [sectionsWithData, activeSection, onSectionChange]);

  // Scroll details panel to top on section change
  useEffect(() => {
    if (detailsPanelRef.current) {
      detailsPanelRef.current.scrollTop = 0;
    }
  }, [activeSection]);

  // Push screenshot to Zustand for map overlay usage
  useEffect(() => {
    if (activeScreenshotUrl && activeSectionKey) {
      useReportStore.getState().updateSectionScreenshot(activeSectionKey, activeScreenshotUrl);
    }
  }, [activeScreenshotUrl, activeSectionKey]);

  // Set report metadata in store (needed by map)
  useEffect(() => {
    useReportStore.getState().setReportMetadata({
      projectNo,
      projectName,
      projectType: projectType as any,
      locationName,
    });
  }, [projectNo, projectName, projectType, locationName]);

  // Build reportSections for useSectionLayers
  const reportSections = useMemo(() => {
    if (!activeData) return {};
    const result: Record<string, any> = { [activeSectionKey]: activeEntry?.section };
    if (fccEntry?.section?.data) result['fcc'] = fccEntry.section;
    return result;
  }, [activeSectionKey, activeData, activeEntry, fccEntry]);

  const storeScreenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  const selectedParcelNumber = useReportStore((state) => state.selectedParcelNumber);

  // Map layer integration
  useSectionLayers({
    activeSection,
    currentTab,
    mapRef,
    aoiFeatures,
    reportSections,
    screenshots: storeScreenshots,
    selectedParcelNumber,
  });

  // Map component (memoized)
  const mapComponent = useMemo(
    () => <MapComponent ref={mapRef} projectId={projectNo} />,
    [projectNo],
  );

  // Section title
  const getSectionTitle = useCallback(() => {
    const section = sectionsWithData.find((s) => s.id === activeSection);
    if (section?.title) return section.title;
    return (
      sectionsWithData[0]?.title ||
      activeSection.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    );
  }, [sectionsWithData, activeSection]);

  const showBetaBadge = sectionsWithData.find((s) => s.id === activeSection)?.isBeta === true;

  const handleDownloadClick = () => setIsDownloadModalOpen(true);
  const handleKMLExportClick = () => setIsKMLExportModalOpen(true);

  const buildReportFilename = (format: "pdf" | "docx") => {
    const safeProjectName = (projectName || "project")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    const safeProjectType = (projectType || "report")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    return `${safeProjectName}_${safeProjectType}_EPSA_report.${format}`;
  };

  const handleReportGeneration = async (
    _selectedSections: string[],
    format: "pdf" | "docx",
    companyLogo?: string,
    companyLogoName?: string,
  ) => {
    setIsDownloadModalOpen(false);
    setIsGeneratingReport(true);

    try {
      const { api, API_BASE_URL } = await import("@/lib/api");
      const { toast } = await import("sonner");
      toast.loading(`Generating ${format.toUpperCase()}...`, { id: "export" });

      const { data } = await api.post("/reports/export", {
        job_id: jobId,
        format,
        company_logo: companyLogo,
        company_logo_name: companyLogoName,
      });
      const exportJobId = data?.export_job_id;
      if (!exportJobId) throw new Error("No export job ID");

      const { auth } = await import("@/lib/firebase");
      const token = await auth.currentUser?.getIdToken();
      const url = `${API_BASE_URL}/reports/export/${exportJobId}/status/stream`;
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(`Export failed: ${res.status}`);

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response");
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === "completed") {
              toast.success("Export ready", { id: "export" });
              const { data: dl } = await api.get<{ download_url: string }>(`/reports/jobs/${jobId}/download`, {
                params: { format, filename: buildReportFilename(format) },
              });
              if (!dl?.download_url) throw new Error("Download link not available");
              window.location.assign(dl.download_url);
              return;
            }
            if (evt.type === "error") {
              throw new Error(evt.message || "Export failed");
            }
          } catch (e) {
            if (e instanceof SyntaxError) continue;
            throw e;
          }
        }
      }
      toast.error("Export timed out", { id: "export" });
    } catch (err: any) {
      const { toast } = await import("sonner");
      toast.error(err?.message || "Export failed", { id: "export" });
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const handleEmailSharing = async (
    _selectedSections: string[],
    format: "pdf" | "docx",
    _emails: string[],
    _message: string,
    companyLogo?: string,
    companyLogoName?: string,
  ) => {
    await handleReportGeneration(_selectedSections, format, companyLogo, companyLogoName);
  };

  // Mount ALL sections that have data — they stay in DOM for instant switching
  const mountedSectionKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const [key, entry] of Object.entries(allSections)) {
      if (entry?.section?.data) keys.add(key);
    }
    return keys;
  }, [allSections]);

  return (
    <div className="h-screen flex flex-col">
      <TopBar
        projectName={projectName}
        projectType={projectType as 'solar' | 'bess' | 'datacenter'}
        projectComponents={projectComponents}
        locationName={locationName}
        onBack={onBack}
        onDownload={handleDownloadClick}
        onKMLExport={handleKMLExportClick}
        onProjectNameChange={onProjectNameChange || (() => {})}
        isSaving={isSavingProjectName}
        isGenerating={isGeneratingReport}
      />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          sections={sectionsWithData}
          selectedSection={activeSection}
          onSectionChange={onSectionChange}
        />
        <main className="flex-1 flex overflow-hidden bg-background">
          {/* Left side - Details Panel */}
          <div ref={detailsPanelRef} className="w-[40%] overflow-y-auto">
            <div className="relative">
              <div className="flex items-center justify-between border-b sticky top-0 bg-background z-10">
                <div className="flex items-center gap-2 p-3 min-w-0">
                  <span className="font-semibold capitalize text-lg truncate">
                    {getSectionTitle()}
                  </span>
                  {showBetaBadge && (
                    <Badge
                      variant="outline"
                      className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0 h-5 border-primary/50 text-primary"
                    >
                      Beta
                    </Badge>
                  )}
                </div>
              </div>

              {/* Show shimmer only for the ACTIVE section when data hasn't arrived yet */}
              <ChunkedSectionDetails
                activeSection={activeSection}
                data={activeData}
                screenshotUrl={activeScreenshotUrl}
                screenshots={activeScreenshots}
                isLoading={isActiveLoading}
                error={null}
                projectType={projectType}
                projectComponents={projectComponents}
                locationName={locationName}
                auxiliaryData={auxiliaryData}
                mountedSectionKeys={mountedSectionKeys}
                allSections={allSections}
                sectionIdMap={sectionIdMap}
                activeSectionKey={activeSectionKey}
              />
            </div>
          </div>

          <Separator orientation="vertical" />

          {/* Right side - Map View */}
          <div className="w-[60%] overflow-hidden">{mapComponent}</div>
        </main>
      </div>

      <DownloadModal
        isOpen={isDownloadModalOpen}
        onClose={() => setIsDownloadModalOpen(false)}
        onDownload={handleReportGeneration}
        onShareEmail={handleEmailSharing}
        sections={sectionsWithData}
        reportSections={reportSections as Record<string, any>}
        isGenerating={isGeneratingReport}
      />

      <KMLExportModal
        isOpen={isKMLExportModalOpen}
        onClose={() => setIsKMLExportModalOpen(false)}
        sections={Object.fromEntries(
          Object.entries(allSections).map(([k, v]) => [k, v.section]),
        ) as Record<string, any>}
        projectName={projectName}
        aoiFeatures={aoiFeatures || []}
        projectType={projectType as "solar" | "bess" | "datacenter"}
        isLoadingSections={isLoadingAll}
        loadedCount={loadedCount}
        totalCount={totalCount}
      />
    </div>
  );
}

export const ChunkedReportView: React.FC<ChunkedReportViewProps> = (props) => {
  return (
    <TabProvider>
      <ChunkedReportViewInner {...props} />
    </TabProvider>
  );
};
