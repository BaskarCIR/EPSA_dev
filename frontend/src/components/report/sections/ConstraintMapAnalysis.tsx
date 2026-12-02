import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { ConstraintMapApiData } from '../types/reportSectionTypes';

export const ConstraintMapAnalysis: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  
  // Get constraint map data from store
  const sectionData = sections['constraint_map_analysis'];
  const constraintMapData = sectionData?.data as ConstraintMapApiData;
  const screenshot = screenshots['constraint_map_analysis'];
  
  // console.log('ConstraintMapAnalysis received data:', constraintMapData);

  if (!constraintMapData) {
    console.log('No data received, showing shimmer');
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      {/* Constraint Map Analysis Header */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Constraint Map Analysis</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {constraintMapData.analysis_summary}
          </p>
        </div>
      </div>

      {/* Area Breakdown Table */}
      <div className="w-full">
        <h3 className="text-lg font-semibold mb-4 text-foreground">Area Breakdown</h3>
        
        {/* Total Project Area - Outside of table with header styling */}
        <div className="bg-primary text-primary-foreground p-3 rounded-lg mb-4">
          <div className="text-center">
            <div className="text-sm">
              <strong className="text-foreground">Total Area:</strong> {(constraintMapData?.areasAcres?.boundary ?? 0).toFixed(2)} acres | {' '}
              <strong className="text-foreground">Buildable Area:</strong> {' '}
              {(constraintMapData?.areasAcres?.buildable ?? 0).toFixed(2)} acres ({((constraintMapData?.areasAcres?.buildable ?? 0) / (constraintMapData?.areasAcres?.boundary ?? 1) * 100).toFixed(1)}%)
            </div>
          </div>
        </div>
        
        <div className="bg-muted p-4 rounded-lg">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 font-semibold text-foreground">Area Type</th>
                  <th className="text-center p-2 font-semibold text-foreground">Area (acres)</th>
                  <th className="text-center p-2 font-semibold text-foreground">Percentage</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const totalArea = constraintMapData?.areasAcres?.boundary ?? 0;
                  const areaTypes = [
                    { label: 'Buildable Area', key: 'buildable' },
                    { label: 'Transmission Lines', key: 'transmission' },
                    { label: 'Federal Wetlands', key: 'federalWetlands' },
                    { label: 'State Wetlands', key: 'localWetlands' },
                    { label: 'Flood Lands', key: 'floodlands' },
                    { label: 'Water Bodies', key: 'waterBodies' },
                    { label: 'Tree Canopy', key: 'treeCanopy' },
                    { label: 'Boundary Setback', key: 'boundarySetback' },
                    { label: 'Roads', key: 'roads' },
                    { label: 'Buildings', key: 'buildings' }
                  ];

                  return areaTypes
                    .filter(({ key }) => {
                      const value = constraintMapData?.areasAcres?.[key] ?? 0;
                      return value > 0;
                    })
                    .map(({ label, key }) => {
                      const area = constraintMapData?.areasAcres?.[key] ?? 0;
                      const percentage = totalArea > 0 ? ((area / totalArea) * 100) : 0;
                      
                      return (
                        <tr key={key} className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 text-foreground font-medium">{label}</td>
                          <td className="p-2 text-center text-foreground font-mono">
                            {area.toFixed(2)}
                          </td>
                          <td className="p-2 text-center text-foreground">
                            {percentage.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    });
                })()}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Applied Setbacks Information */}
      {constraintMapData.setbacks && Object.keys(constraintMapData.setbacks).length > 0 && (
        <div className="w-full">
          <h3 className="text-lg font-semibold mb-4 text-foreground">Applied Setbacks</h3>
          
          <div className="bg-muted p-4 rounded-lg">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold text-foreground">Constraint Type</th>
                    <th className="text-center p-2 font-semibold text-foreground">Setback Distance</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(constraintMapData.setbacks)
                    .filter(([_, value]) => value !== undefined && value > 0)
                    .map(([setbackType, distance]) => {
                      const displayName = setbackType.replace(/([A-Z])/g, ' $1')
                        .toLowerCase()
                        .split(' ')
                        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
                        .join(' ');
                      
                      return (
                        <tr key={setbackType} className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 text-foreground font-medium">{displayName}</td>
                          <td className="p-2 text-center text-foreground font-mono">
                            {distance} ft
                          </td>
                        </tr>
                      );
                    })
                  }
                </tbody>
              </table>
            </div>
            
            {/* Summary footer */}
            <div className="mt-4 p-3 bg-muted/30 rounded-lg border">
              <div className="text-sm text-muted-foreground">
                <strong className="text-foreground">Total Setbacks Applied:</strong> {Object.entries(constraintMapData.setbacks).filter(([_, value]) => value !== undefined && value > 0).length} | {' '}
                <strong className="text-foreground">Note:</strong> Setback distances create buffer zones around constraints
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Map Screenshot Section */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Constraint Map Visualization</h4>
        <div className="bg-muted/50 p-4 rounded-lg space-y-4">
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshot ? (
                <img
                  src={screenshot} 
                  alt="Constraint Map Visualization"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Loading constraint map...</p>
                </div>
              )}
            </div>
          </div>
          <Legend tabId="constraint-map-analysis" />
        </div>
      </div>

      {/* Generation Details */}
      {constraintMapData.generatedAt && (
        <div className="bg-muted p-4 rounded-lg">
          <h4 className="font-semibold mb-2">Analysis Details</h4>
          <p className="text-sm text-muted-foreground">
            Generated: {new Date(constraintMapData.generatedAt).toLocaleString()}
          </p>
        </div>
      )}
    </div>
  );
}; 