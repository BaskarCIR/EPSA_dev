import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { HurricaneData, Storm } from '../types/reportSectionTypes';

export const HurricaneAnalysis: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  
  // Get hurricane analysis data from store
  const sectionData = sections['hurricanes'];
  const hurricaneData = sectionData?.data as HurricaneData;
  const screenshot = screenshots['hurricanes'];

  if (!hurricaneData) {
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      <>
        {/* Hurricane Header and Analysis Summary */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Hurricane Analysis</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed text-foreground">
              {hurricaneData.analysis_summary}
            </p>
          </div>
        </div>

        {/* Map Screenshot Section */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Hurricane Tracks & Analysis Map</h4>
          
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshot ? (
                <img 
                  src={screenshot} 
                  alt="Hurricane Tracks & Analysis Map"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">No Map Available</p>
                </div>
              )}
            </div>
          </div>
          
          {/* Hurricane Legend */}
          <Legend tabId="hurricanes" />
        </div>

        {/* Hurricane Summary Statistics */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Hurricane Summary</h4>
          <div className="bg-muted/50 p-4 rounded-lg mb-4">
            <p className="text-sm text-muted-foreground">
              <strong>{hurricaneData.total_storms}</strong> hurricane/storm track{hurricaneData.total_storms !== 1 ? 's' : ''} identified within {hurricaneData.buffer_distance} {hurricaneData?.buffer_unit?.toLowerCase() ?? 'miles'} of the project area (last 20 years: 2005-2025).
            </p>
          </div>
        </div>

        {/* Hurricane Storms Details Table */}
        {(hurricaneData?.storms?.length ?? 0) > 0 && (
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Storm Details</h4>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold">Storm Name</th>
                    <th className="text-left p-2 font-semibold">Date Range</th>
                    <th className="text-left p-2 font-semibold">Max Wind Speed</th>
                    <th className="text-left p-2 font-semibold">Min Pressure</th>
                    <th className="text-left p-2 font-semibold">Category</th>
                    <th className="text-left p-2 font-semibold">Report</th>
                  </tr>
                </thead>
                <tbody>
                  {(hurricaneData?.storms ?? []).map((storm: Storm, index: number) => (
                    <tr key={index} className="border-b hover:bg-muted/50 transition-colors">
                      <td className="p-2 font-medium">{storm.name}</td>
                      <td className="p-2 text-sm">{storm.dateRange}</td>
                      <td className="p-2">{storm.maxWindSpeed} mph</td>
                      <td className="p-2">{storm.minPressure} mb</td>
                      <td className="p-2">
                        <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                          storm.category.startsWith('H5') || storm.category === 'H5'
                            ? 'bg-red-900 text-red-100'
                            : storm.category.startsWith('H4') || storm.category === 'H4'
                            ? 'bg-red-700 text-red-100'
                            : storm.category.startsWith('H3') || storm.category === 'H3'
                            ? 'bg-red-500 text-white'
                            : storm.category.startsWith('H2') || storm.category === 'H2'
                            ? 'bg-orange-500 text-white'
                            : storm.category.startsWith('H1') || storm.category === 'H1'
                            ? 'bg-yellow-500 text-black'
                            : storm.category === 'TS'
                            ? 'bg-yellow-300 text-black'
                            : storm.category === 'TD'
                            ? 'bg-green-300 text-black'
                            : storm.category === 'ET'
                            ? 'bg-blue-300 text-black'
                            : 'bg-gray-300 text-black'
                        }`}>
                          {storm.category}
                        </span>
                      </td>
                      <td className="p-2">
                        {storm.reportURL && storm.reportURL !== 'N/A' ? (
                          <a 
                            href={storm.reportURL} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-xs underline text-primary"
                          >
                            NHC Report
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground">N/A</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
      )}
      </>
  </div>
  );
}; 