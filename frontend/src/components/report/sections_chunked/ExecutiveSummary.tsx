import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { EnergyIndicatorsTable } from '../components/EnergyIndicatorsTable';
import { PowerMixChart } from '../components/PowerMixChart';
import { OperationalCapacityChart } from '../components/OperationalCapacityChart';
import { ExecutiveSummaryData } from '../utils/report';

/** Claude-written text carries only <b> markup; everything else is HTML-escaped. */
const unescape = (text: string) =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');

const renderBold = (text: string) =>
  text.split(/(<b>.*?<\/b>)/gi).map((part, index) => {
    const match = part.match(/^<b>(.*?)<\/b>$/i);
    return match ? <strong key={index}>{unescape(match[1])}</strong> : unescape(part);
  });

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
  projectType?: string;
}

export const ExecutiveSummary: React.FC<Props> = ({ data, screenshotUrl }) => {
  const [imgError, setImgError] = React.useState(false);

  const executiveSummaryData = data as ExecutiveSummaryData;

  React.useEffect(() => {
    setImgError(false);
  }, [screenshotUrl]);

  if (!executiveSummaryData) {
    return <ShimmerEffect />;
  }

  const projectOverview: string[] = Array.isArray(data?.project_overview) ? data.project_overview : [];

  return (
    <div className="space-y-4">
      {/* Project Overview (Claude-written from this report's data), as the manual DDRs open */}
      {projectOverview.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold">Project Overview</h3>
          <div className="bg-muted/50 p-4 rounded-lg space-y-3">
            {projectOverview.map((paragraph, i) => (
              <p key={i} className="text-sm leading-relaxed">{renderBold(paragraph)}</p>
            ))}
          </div>
        </div>
      )}

      {/* State Overview Section */}
      <div className="bg-muted p-4 rounded-lg space-y-6">
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">
            State Overview - {executiveSummaryData?.state_code}
          </h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed">
              {executiveSummaryData?.overview}
            </p>
          </div>
        </div>

        {/* Map Screenshot Section */}
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Site Location Map</h3>
          <div className="bg-muted/50 p-4 rounded-lg space-y-4">
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshotUrl && !imgError ? (
                <img
                  src={screenshotUrl}
                  alt="Site Location Map"
                  className="w-full h-full object-contain"
                  onError={() => setImgError(true)}
                />
              ) : screenshotUrl && imgError ? (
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
              {executiveSummaryData?.quick_facts?.map((fact: string, index: number) => (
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
        energyIndicatorsData={executiveSummaryData?.energy_indicators}
        title="Energy Indicators"
      />

      {/* Power Mix Chart Section */}
      <PowerMixChart 
        powerMixData={executiveSummaryData?.power_mix}
        title={`${executiveSummaryData?.state_code} Power Generation Mix`}
      />

      {/* Operational Capacity Chart Section */}
      <OperationalCapacityChart 
        operationalCapacityData={executiveSummaryData?.operational_capacity}
        title="Operational Capacity"
      />
    </div>
  );
};
