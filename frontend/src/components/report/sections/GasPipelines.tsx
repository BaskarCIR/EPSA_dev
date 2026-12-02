import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';
import { useReportStore } from '../../../stores/reportStore';
import { GasPipelineInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

export const GasPipelines: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['gas_pipelines'];
  const data = sectionData?.data as GasPipelineInfraApiData;
  const screenshot = screenshots['gas-pipelines'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('gas-pipelines');
  }, [setCurrentTab]);

  if (!data) return <ShimmerEffect />;

  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        {/* 1) Summary */}
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed site, there are <strong className="font-semibold">{data.total_pipelines}</strong> gas pipeline facilities. The list below provides details of these facilities and their proximity to the site.
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Gas Pipelines Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="Gas Pipelines Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="gas-pipelines" />
      </div>

      {/* 3) List of Pipelines */}
      {(data?.pipelines?.features?.length ?? 0) > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Gas Pipelines List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[200px]">Operator</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.pipelines?.features ?? [])
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[200px]">{p.operator || '-'}</td>
                        <td className="p-2">{p.status || '-'}</td>
                        <td className="p-2">{p.typepipe || '-'}</td>
                        <td className="p-2 text-right">{formatReportEdgeDistanceMiles(p.distance_from_edge)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

