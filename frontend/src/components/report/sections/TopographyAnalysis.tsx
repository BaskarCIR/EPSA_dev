import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { SlopeReportApiData } from '../types/reportSectionTypes';

export const TopographyAnalysis: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  
  // Get topography analysis data from store
  const sectionData = sections['topography'];
  const slopeReport = sectionData?.data as SlopeReportApiData;
  const screenshot = screenshots['topography'];

  if (!slopeReport) {
    return <ShimmerEffect />;
  }

  console.log('Topography data:', { slopeReport, screenshot });

  return (
    <div className="space-y-4">
    {/* Description */}
    <div className="bg-muted p-4 rounded-lg">
      <p className="text-sm leading-relaxed text-foreground">
        The topography analysis provides an overview of the site's slope characteristics to guide preliminary assessment of land suitability for solar PV installation. The site is categorized into three slope ranges: areas with slope less than 10% are generally favorable for direct installation with minimal land intervention; slopes between 10–15% may involve moderate grading to accommodate construction needs; and slopes exceeding 15% are likely to require more substantial earthworks and may present constraints for development. This classification offers an initial understanding to support planning decisions related to site preparation, layout optimization, and project feasibility.
      </p>
    </div>

    {/* Map Screenshot Section */}
    <div className="bg-muted p-4 rounded-lg space-y-4">
      <h4 className="font-semibold">Slope Analysis Map</h4>

      <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
        <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
        {screenshot ? (
                <img
                  src={screenshot} 
                  alt="Topography Map Visualization"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Loading topography map...</p>
                </div>
              )}  
        </div>
      </div>
        
      {/* Legend */}
      <Legend tabId="topography" />

      {/* ─── Slope Summary Table ─────────────────────────────────────────── */}
      {slopeReport && (() => {
        // Each class comes back as a single "union" feature, so just read its areaAcreage:
        const areaLt10   = slopeReport?.lt10?.features?.[0]?.properties?.areaAcreage ?? 0;
        const area10to15 = slopeReport?.gt10to15?.features?.[0]?.properties?.areaAcreage ?? 0;
        const areaGt15   = slopeReport?.gt15?.features?.[0]?.properties?.areaAcreage ?? 0;
        const total      = areaLt10 + area10to15 + areaGt15;

        return (
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold mb-2">Slope Area Breakdown</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-sm table-auto border-collapse">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="p-2 text-left">Slope Range</th>
                    <th className="p-2 text-right">Area (acres)</th>
                    <th className="p-2 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { label: '< 10%', area: areaLt10 },
                    { label: '10–15%', area: area10to15 },
                    { label: '> 15%', area: areaGt15 },
                  ].map(({ label, area }) => (
                    <tr key={label} className="border-t">
                      <td className="p-2">{label}</td>
                      <td className="p-2 text-right">{area.toFixed(2)}</td>
                      <td className="p-2 text-right">
                        {(total > 0
                          ? ((area / total) * 100).toFixed(1)
                          : '0.0'
                        )}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}
    </div>
  </div>
  );
}; 