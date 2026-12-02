import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';
import { useReportStore } from '../../../stores/reportStore';
import { WaterBodiesInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

export const WaterBodies: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['waterbodies'];
  const data = sectionData?.data as WaterBodiesInfraApiData;
  const screenshot = screenshots['nearby-water-body'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('nearby-water-body');
  }, [setCurrentTab]);

  if (!data) return <ShimmerEffect />;

  return (
    <div className="space-y-4">
      {/* 1) Summary */}
      <div className="bg-muted p-4 rounded-lg">
        {data.total_waterbodies > 0 ? (
          <p className="text-sm leading-relaxed text-foreground">
            Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed datacenter site, there are <strong className="font-semibold">{data.total_waterbodies}</strong> water body features identified. This analysis is critical for datacenter due diligence, particularly from a cooling water perspective. The proximity of these water bodies presents potential opportunities for cooling water supply, which is essential for datacenter operations. However, utilizing these water resources for cooling purposes will require a comprehensive feasibility study to assess water quality, availability, extraction capacity, and environmental impacts. Additionally, the use of these water bodies for cooling may require regulatory permitting processes, including water rights applications, environmental impact assessments, and compliance with local, state, and federal water regulations. The proximity of these water bodies may also influence site design considerations, including setback requirements and flood risk mitigation. The list below provides detailed information on each water body feature and its distance from the proposed site.
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-foreground">
            Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed datacenter site, <strong className="font-semibold">no water body features</strong> were identified. This finding is important for datacenter due diligence, particularly from a cooling water perspective. The absence of nearby surface water bodies means that alternative cooling water sources will need to be evaluated, such as groundwater wells, municipal water supply, or closed-loop cooling systems. A comprehensive feasibility study should be conducted to assess available water resources, including groundwater availability, water rights, and the feasibility of alternative cooling technologies. Additionally, site design considerations should account for the lack of nearby surface water, including stormwater management requirements and potential impacts on environmental permitting processes. This analysis helps inform cooling system design decisions and ensures compliance with local, state, and federal water regulations.
          </p>
        )}
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Water Bodies Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="Water Bodies Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="nearby-water-body" />
      </div>

      {/* 3) List of Water Bodies */}
      {(data?.waterbodies?.features?.length ?? 0) > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Water Bodies List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[150px]">ID</th>
                  <th className="text-left p-2">Feature Type</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.waterbodies?.features ?? [])
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[150px]">{p.id3dhp || '-'}</td>
                        <td className="p-2">{p.featuretypelabel || '-'}</td>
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

