import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { EnergyIndicatorsTable } from '../components/EnergyIndicatorsTable';
import { PowerMixChart } from '../components/PowerMixChart';
import { OperationalCapacityChart } from '../components/OperationalCapacityChart';
import { useReportStore } from '../../../stores/reportStore';
import { ExecutiveSummaryData } from '../utils/report';

export const ExecutiveSummary: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  const [imgError, setImgError] = React.useState(false);

  // Get executive summary data from store
  const sectionData = sections['executive_summary'];
  const executiveSummaryData = sectionData?.data as ExecutiveSummaryData;
  const screenshot = screenshots['executive_summary'];

  // Reset img error when screenshot URL changes
  React.useEffect(() => {
    setImgError(false);
  }, [screenshot]);

  if (!executiveSummaryData) {
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      {/* State Overview Section */}
      <div className="bg-muted p-4 rounded-lg space-y-6">
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">
            State Overview - {executiveSummaryData.state_code}
          </h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed">
              {executiveSummaryData.overview}
            </p>
          </div>
        </div>

        {/* Map Screenshot Section */}
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Site Location Map</h3>
          <div className="bg-muted/50 p-4 rounded-lg space-y-4">
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshot && !imgError ? (
                <img
                  src={screenshot}
                  alt="Site Location Map"
                  className="w-full h-full object-contain"
                  onError={() => setImgError(true)}
                />
              ) : screenshot && imgError ? (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Failed to load map image. The link may have expired.</p>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Loading site location map...</p>
                </div>
              )}
            </div>
          </div>
          <Legend tabId="executive-summary" />
        </div>
        </div>

        {/* Quick Facts Section */}
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Quick Facts</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <ul className="space-y-3">
              {(executiveSummaryData?.quick_facts ?? []).map((fact: string, index: number) => (
                <li key={index} className="text-sm flex items-start gap-2">
                  <span className="text-primary font-bold text-lg leading-none">•</span>
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Energy Indicators Section */}
      <EnergyIndicatorsTable 
        energyIndicatorsData={executiveSummaryData.energy_indicators}
        title="Energy Indicators"
      />

      {/* Power Mix Chart Section */}
      <PowerMixChart 
        powerMixData={executiveSummaryData.power_mix}
        title={`${executiveSummaryData.state_code} Power Generation Mix`}
      />

      {/* Operational Capacity Chart Section */}
      <OperationalCapacityChart 
        operationalCapacityData={executiveSummaryData.operational_capacity}
        title="Operational Capacity"
      />
    </div>
  );
}; 