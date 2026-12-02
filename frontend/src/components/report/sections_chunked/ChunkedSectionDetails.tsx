import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { ErrorDisplay } from '../components/ErrorDisplay';
import type { SectionEntry } from '../../../hooks/useAllSections';

interface ChunkedSectionDetailsProps {
  activeSection: string;
  data: Record<string, any> | null;
  screenshotUrl?: string | null;
  screenshots?: Record<string, string>;
  isLoading: boolean;
  error?: string | null;
  projectType?: string;
  /** Hybrid: the project's other technologies. */
  projectComponents?: string[];
  locationName?: string;
  auxiliaryData?: Record<string, any>;
  /** Keys of sections that should be kept mounted in DOM */
  mountedSectionKeys: Set<string>;
  /** All sections data */
  allSections: Record<string, SectionEntry>;
  /** Section ID mapping */
  sectionIdMap: Record<string, string>;
  /** Active section key (underscore format) */
  activeSectionKey: string;
}

export const ChunkedSectionDetails: React.FC<ChunkedSectionDetailsProps> = ({
  activeSection: _activeSection,
  data,
  screenshotUrl: _screenshotUrl,
  screenshots: _screenshots = {},
  isLoading,
  error,
  projectType,
  projectComponents,
  locationName,
  auxiliaryData,
  mountedSectionKeys,
  allSections,
  sectionIdMap: _sectionIdMap,
  activeSectionKey,
}) => {
  if (error) {
    return (
      <div className="p-4">
        <ErrorDisplay error={error} />
      </div>
    );
  }

  // The active section's own state when its data is not here: loading, or unavailable once
  // every request has settled. Loaded sections stay mounted (hidden) either way.
  const activePlaceholder = !data && (
    <div className="p-4">
      {isLoading ? (
        <ShimmerEffect />
      ) : (
        <p className="text-sm text-muted-foreground">This section's data is not available for this report.</p>
      )}
    </div>
  );

  return (
    <>
      {activePlaceholder}
      {/* Render all visited sections, hiding inactive ones with CSS */}
      {Array.from(mountedSectionKeys).map((sectionKey) => {
        const isActive = sectionKey === activeSectionKey;
        const entry = allSections[sectionKey];
        if (!entry?.section?.data) return null;

        let sectionData = entry.section.data;
        // Claude-written project overview is stored as its own section; it opens the summary.
        if (sectionKey === 'executive_summary') {
          const insights = allSections['ai_report_insights']?.section?.data as
            | { project_overview?: string[] }
            | undefined;
          if (insights?.project_overview?.length) {
            sectionData = {
              ...sectionData,
              project_overview: insights.project_overview,
            };
          }
        }
        if (
          (sectionKey === 'bess_technology_overview' || sectionKey === 'technology_overview') &&
          !sectionData.safety_content
        ) {
          const safety = allSections['bess_safety_requirements']?.section?.data;
          if (safety?.content) {
            sectionData = {
              ...sectionData,
              safety_title: safety.title,
              safety_content: safety.content,
            };
          }
        }

        return (
          <div
            key={sectionKey}
            style={{ display: isActive ? 'block' : 'none' }}
          >
            <div className="p-4">
              <MemoizedSectionRenderer
                sectionKey={sectionKey}
                data={sectionData}
                screenshotUrl={entry.screenshotUrl}
                screenshots={entry.screenshots}
                projectType={projectType}
                projectComponents={projectComponents}
                locationName={locationName}
                auxiliaryData={isActive ? auxiliaryData : undefined}
              />
            </div>
          </div>
        );
      })}
    </>
  );
};

interface SectionRendererProps {
  sectionKey: string;
  data: Record<string, any>;
  screenshotUrl?: string | null;
  screenshots?: Record<string, string>;
  projectType?: string;
  projectComponents?: string[];
  locationName?: string;
  auxiliaryData?: Record<string, any>;
}

const SectionRenderer: React.FC<SectionRendererProps> = ({
  sectionKey,
  data,
  screenshotUrl,
  screenshots = {},
  projectType,
  projectComponents,
  locationName,
  auxiliaryData,
}) => {
  const LazySection = React.useMemo(() => {
    return React.lazy(() => getSectionImport(sectionKey));
  }, [sectionKey]);

  return (
    <React.Suspense fallback={<ShimmerEffect />}>
      <LazySection
        data={data}
        screenshotUrl={screenshotUrl}
        screenshots={screenshots}
        projectType={projectType}
        projectComponents={projectComponents}
        locationName={locationName}
        auxiliaryData={auxiliaryData}
      />
    </React.Suspense>
  );
};

const MemoizedSectionRenderer = React.memo(SectionRenderer, (prev, next) => {
  return (
    prev.sectionKey === next.sectionKey &&
    prev.data === next.data &&
    prev.screenshotUrl === next.screenshotUrl &&
    prev.screenshots === next.screenshots &&
    prev.auxiliaryData === next.auxiliaryData &&
    // The project's types can arrive after the first render.
    prev.projectType === next.projectType &&
    (prev.projectComponents ?? []).join() === (next.projectComponents ?? []).join()
  );
});

function getSectionImport(sectionKey: string): Promise<{ default: React.ComponentType<any> }> {
  switch (sectionKey) {
    case 'executive_summary':
      return import('./ExecutiveSummary').then(m => ({ default: m.ExecutiveSummary }));
    case 'county_sentiment_analysis':
      return import('./CountySentimentAnalysis').then(m => ({ default: m.CountySentimentAnalysis }));
    case 'site_access':
      return import('./SiteAccess').then(m => ({ default: m.SiteAccess }));
    case 'feasibility_matrix':
      return import('./FeasibilityMatrix').then(m => ({ default: m.FeasibilityMatrix }));
    case 'quality_of_life':
      return import('./QualityOfLife').then(m => ({ default: m.QualityOfLife }));
    case 'land_ownership_details':
      return import('./LandOwnership').then(m => ({ default: m.LandOwnership }));
    case 'solar_resource':
      return import('./SolarResource').then(m => ({ default: m.SolarResource }));
    case 'meteorology_assessment':
      return import('./MeteorologicalAssessment').then(m => ({ default: m.MeteorologicalAssessment }));
    case 'fema_nri_analysis':
      return import('./MeteorologicalAssessment').then(m => ({ default: m.MeteorologicalAssessment }));
    case 'constraint_map_analysis':
      return import('./ConstraintMapAnalysis').then(m => ({ default: m.ConstraintMapAnalysis }));
    case 'battery_sizing':
      return import('./BatterySizing').then(m => ({ default: m.BatterySizing }));
    case 'system_design_equipment':
      return import('./SystemDesign').then(m => ({ default: m.SystemDesign }));
    case 'energy_yield_analysis':
      return import('./EnergyYieldAnalysis').then(m => ({ default: m.EnergyYieldAnalysis }));
    case 'electrical':
      return import('./ElectricalInfrastructure').then(m => ({ default: m.ElectricalInfrastructure }));
    case 'existing_datacenters':
      return import('./ExistingDatacenters').then(m => ({ default: m.ExistingDatacenters }));
    case 'power_plants':
      return import('./PowerPlants').then(m => ({ default: m.PowerPlants }));
    case 'gas_pipelines':
      return import('./GasPipelines').then(m => ({ default: m.GasPipelines }));
    case 'waterbodies':
      return import('./WaterBodies').then(m => ({ default: m.WaterBodies }));
    case 'water_wells':
      return import('./WaterWells').then(m => ({ default: m.WaterWells }));
    case 'fiber_optics':
      return import('./FiberOptics').then(m => ({ default: m.FiberOptics }));
    case 'fcc':
      return import('./FCC').then(m => ({ default: m.FCC }));
    case 'aviation_communication_compliance':
      return import('./AviationCommunicationCompliance').then(m => ({ default: m.AviationCommunicationCompliance }));
    case 'communication_aviation_compliance':
      return import('./CommunicationAviationCompliance').then(m => ({ default: m.CommunicationAviationCompliance }));
    case 'environmental_due_diligence':
      return import('./EnvironmentalDueDiligence').then(m => ({ default: m.EnvironmentalDueDiligence }));
    case 'protected_species_analysis':
      return import('./ProtectedSpeciesAnalysis').then(m => ({ default: m.ProtectedSpeciesAnalysis }));
    case 'topography':
      return import('./TopographyAnalysis').then(m => ({ default: m.TopographyAnalysis }));
    case 'soil_survey':
      return import('./SoilSurvey').then(m => ({ default: m.SoilSurvey }));
    case 'permitting':
      return import('./Permitting').then(m => ({ default: m.Permitting }));
    case 'zoning':
      return import('./Zoning').then(m => ({ default: m.Zoning }));
    case 'financial_incentives':
      return import('./FinancialIncentives').then(m => ({ default: m.FinancialIncentives }));
    case 'hurricanes':
      return import('./HurricaneAnalysis').then(m => ({ default: m.HurricaneAnalysis }));
    case 'technology_overview':
    case 'bess_technology_overview':
      return import('./TechnologyOverview').then(m => ({ default: m.TechnologyOverview }));
    case 'iso_procedure_timeline':
      return import('./ISOProcedureTimeline').then(m => ({ default: m.ISOProcedureTimeline }));
    default:
      return Promise.resolve({ default: () => <div className="text-muted-foreground text-sm">Section not available</div> });
  }
}
