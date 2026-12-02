import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';
import { useReportStore } from '../../../stores/reportStore';
import { PowerPlantInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

export const PowerPlants: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['power_plants'];
  const data = sectionData?.data as PowerPlantInfraApiData;
  const screenshot = screenshots['power-plants'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('power-plants');
  }, [setCurrentTab]);

  if (!data) return <ShimmerEffect />;

  const combinedCapacity = (data?.powerplants?.features ?? [])
    .filter((f) => f.properties !== null)
    .reduce((sum, f) => {
      const cap = parseFloat(f.properties!.capacity_mw);
      return sum + (isNaN(cap) ? 0 : cap);
    }, 0);

  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        {/* 1) Summary */}
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed solar site, there are <strong className="font-semibold">{data.total_powerplants}</strong> power generation facilities, which may include solar, wind, hydro, and other types of plants. The list below provides details of these facilities and their proximity to the site.
          </p>
          <p className="text-sm mt-2 text-foreground">
            Total combined installed capacity: <strong className="font-semibold">{combinedCapacity.toFixed(0)} MW</strong>.
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Power Plants Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="Power Plants Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="power-plants" />
      </div>

      {/* 3) List of Plants */}
      {(data?.powerplants?.features?.length ?? 0) > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Power Plants List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2">Fuel</th>
                  <th className="text-left p-2 min-w-[220px]">Owner</th>
                  <th className="text-right p-2">Capacity (MW)</th>
                  <th className="text-left p-2">Started Year</th>
                  <th className="text-left p-2">Retired Year</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.powerplants?.features ?? [])
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.name || '-'}</td>
                        <td className="p-2">{p.fuel || '-'}</td>
                        <td className="p-2 min-w-[220px]">{p.owner || '-'}</td>
                        <td className="p-2 text-right">{typeof p.capacity_mw === 'string' ? p.capacity_mw : '-'}</td>
                        <td className="p-2">{p.started_year || '-'}</td>
                        <td className="p-2">{p.retired_year || '-'}</td>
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
