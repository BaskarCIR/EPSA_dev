import { create } from 'zustand'
import { idbSaveScreenshot, idbLoadAllScreenshots } from '../components/report/utils/idbScreenshotCache'
import { SectionData, CompletionSummary, ReportProgress } from '../components/report/utils/report';

interface ReportMetadata {
  projectNo: string;
  projectName: string;
  projectType: 'solar' | 'bess' | 'datacenter' | '';
  locationName: string;
}

interface ReportData {
  metadata: ReportMetadata;
  aoiFeatures: any[];
  sections: Record<string, SectionData>;
  progress: ReportProgress;
  completionSummary: CompletionSummary | null;
  screenshots: Record<string, string | string[]>; // section -> screenshot data URL(s) - can be single or array for multiple AOIs
  serviceTerritoryColors: Record<string, string>; // territory name -> color
}

interface ReportStore {
  reportData: ReportData;
  // 1-based parcel number currently selected in the Land & Ownership section,
  // used to highlight that parcel on the live report map. null = no selection.
  selectedParcelNumber: number | null;
  setSelectedParcelNumber: (parcelNumber: number | null) => void;
  setAOIFeatures: (features: any[]) => void;
  setReportData: (data: Partial<ReportData>) => void;
  setReportMetadata: (metadata: ReportMetadata) => void;
  updateReportMetadata: (metadata: Partial<ReportMetadata>) => void;
  updateSectionScreenshot: (section: string, screenshot: string | string[]) => void;
  removeSectionScreenshot: (section: string) => void;
  updateServiceTerritoryColors: (colors: Record<string, string>) => void;
  hydrateScreenshots: () => void;
  clearProjectScreenshots: (projectNo: string) => void;
  reset: () => void;
}

const SCREENSHOT_KEY_ALIASES: Record<string, string[]> = {
  executive_summary: ['executive-summary'],
  land_ownership_details: ['land-ownership-details'],
  constraint_map_analysis: ['constraint-map-analysis'],
  power_plants: ['power-plants'],
  gas_pipelines: ['gas-pipelines'],
  existing_datacenters: ['existing-datacenters'],
  waterbodies: ['nearby-water-body', 'nearby_water_body'],
  water_wells: ['water-wells'],
  fiber_optics: ['fiber-optics'],
  environmental_due_diligence: ['environmental-due-diligence'],
  protected_species_analysis: ['protected-species-analysis'],
  soil_survey: ['soil-survey'],
  financial_incentives: ['financial-incentives'],
  aviation_communication_compliance: ['aviation-communication-compliance'],
};

const expandScreenshotKeys = (
  screenshots: Record<string, string | string[]>
): Record<string, string | string[]> => {
  const expanded: Record<string, string | string[]> = { ...screenshots };

  Object.entries(screenshots).forEach(([key, value]) => {
    const autoAliases = new Set<string>([
      key.replace(/_/g, '-'),
      key.replace(/-/g, '_'),
    ]);
    const explicitAliases = SCREENSHOT_KEY_ALIASES[key] || [];

    explicitAliases.forEach((alias) => autoAliases.add(alias));
    // Also support reverse lookup when an alias is the incoming key
    Object.entries(SCREENSHOT_KEY_ALIASES).forEach(([canonical, aliases]) => {
      if (aliases.includes(key)) autoAliases.add(canonical);
    });

    autoAliases.forEach((alias) => {
      if (alias && !expanded[alias]) {
        expanded[alias] = value;
      }
    });
  });

  return expanded;
};

const initialState: ReportData = {
  metadata: {
    projectNo: '',
    projectName: '',
    projectType: '',
    locationName: ''
  },
  aoiFeatures: [],
  sections: {},
  progress: { completed: 0, total: 0 },
  completionSummary: null,
  screenshots: {},
  serviceTerritoryColors: {}
}

export const useReportStore = create<ReportStore>((set, get) => ({
  reportData: initialState,
  selectedParcelNumber: null,

  setSelectedParcelNumber: (parcelNumber) =>
    set(() => ({ selectedParcelNumber: parcelNumber })),

  setAOIFeatures: (features) => 
    set((state) => ({
      reportData: {
        ...state.reportData,
        aoiFeatures: features
      }
    })),
  
  setReportData: (data) =>
    set((state) => ({
      reportData: {
        ...state.reportData,
        ...data,
        ...(data.screenshots
          ? { screenshots: expandScreenshotKeys(data.screenshots as Record<string, string | string[]>) }
          : {}),
      }
    })),

  setReportMetadata: (metadata) =>
    set((state) => ({
      reportData: {
        ...state.reportData,
        metadata
      }
    })),

  updateReportMetadata: (metadata) =>
    set((state) => ({
      reportData: {
        ...state.reportData,
        metadata: {
          ...state.reportData.metadata,
          ...metadata
        }
      }
    })),

  updateSectionScreenshot: (section, screenshot) =>
    set((state) => {
      const nextScreenshots = expandScreenshotKeys({
        ...state.reportData.screenshots,
        [section]: screenshot
      });
      const projectNo = state.reportData.metadata.projectNo;
      if (projectNo) {
        // Persist per-section into IndexedDB
        idbSaveScreenshot(projectNo, section, screenshot as string);
      }
      return {
        reportData: {
          ...state.reportData,
          screenshots: nextScreenshots
        }
      };
    }),

  removeSectionScreenshot: (section) =>
    set((state) => {
      const nextScreenshots = { ...state.reportData.screenshots };
      delete nextScreenshots[section];
      return {
        reportData: {
          ...state.reportData,
          screenshots: nextScreenshots
        }
      };
    }),

    updateServiceTerritoryColors: (colors) =>
      set((state) => ({
        reportData: {
          ...state.reportData,
          serviceTerritoryColors: colors
        }
      })),
  
  hydrateScreenshots: () => {
    const projectNo = get().reportData.metadata.projectNo;
    if (!projectNo) return;
    idbLoadAllScreenshots(projectNo)
      .then((cached) => {
        const expandedCached = expandScreenshotKeys(cached as Record<string, string | string[]>);
        set((state) => ({
          reportData: {
            ...state.reportData,
            screenshots: expandScreenshotKeys({ ...expandedCached, ...state.reportData.screenshots })
          }
        }));
      })
      .catch(() => {
        // ignore hydrate errors
      });
  },
  clearProjectScreenshots: (projectNo) => {
    if (!projectNo) return;
    set((state) => ({
      reportData: {
        ...state.reportData,
        screenshots: {}
      }
    }));
  },
  reset: () => set({ reportData: initialState, selectedParcelNumber: null }),
})) 