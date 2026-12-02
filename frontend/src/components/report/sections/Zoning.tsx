import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { ZoningFeature } from '../types/reportSectionTypes';

export const Zoning: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots);
  
  // Get zoning data from store
  const sectionData = sections['zoning'];
  const zoningData = sectionData?.data as any; // Updated to handle new structure
  const screenshot = screenshots['zoning'];

  if (!zoningData) {
    return <ShimmerEffect />;
  }

  // Handle new data structure from backend
  const zoningDetails = zoningData.zoning_details || {};
  const analysisSummary = zoningData.analysis_summary || 'No analysis summary available.';
  const ahjInfo = zoningData.ahj_info || {};
  const aoiInfo = zoningData.aoi_info || null; // Information about multiple AOIs
  
  // For backward compatibility, check if we have the old geojson structure
  const zoningGeojson = zoningData.geojson || { features: [] };

  const isPlaceholder = (value: any) => {
    if (!value) return true;
    const normalized = String(value).trim().toLowerCase();
    return ['n/a', 'na', '-'].includes(normalized) || normalized.startsWith('unknown');
  };

  const realZoningFeatures = (zoningGeojson.features || []).filter((feature: ZoningFeature) =>
    !isPlaceholder((feature?.properties as any)?.zone_code) ||
    !isPlaceholder((feature?.properties as any)?.zone_name)
  );
  
  return (
    <div className="space-y-4">
      {/* AHJ Information */}
      {ahjInfo.name && (
        <div className="bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800">
          <h3 className="text-lg font-semibold text-blue-900 dark:text-blue-100 mb-2">
            Authority Having Jurisdiction
          </h3>
          <p className="text-sm text-blue-800 dark:text-blue-200">
            <strong>AHJ:</strong> {ahjInfo.name} ({ahjInfo.type})
          </p>
          {ahjInfo.actual_ahj && ahjInfo.actual_ahj !== ahjInfo.name && (
            <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
              <strong>Actual Jurisdiction:</strong> {ahjInfo.actual_ahj}
            </p>
          )}
        </div>
      )}

      {/* Multiple AOI Information */}
      {aoiInfo && aoiInfo.total_aois > 1 && (
        <div className="bg-blue-50 dark:bg-blue-950/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800">
          <h3 className="text-lg font-semibold text-blue-900 dark:text-blue-100 mb-3">
            Project Areas Analyzed
          </h3>
          <p className="text-sm text-blue-800 dark:text-blue-200 mb-3">
            This project contains <strong>{aoiInfo.total_aois}</strong> separate project area{aoiInfo.total_aois > 1 ? 's' : ''}. 
            Each area was analyzed independently for comprehensive zoning coverage.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-4">
            {aoiInfo.aoi_details && aoiInfo.aoi_details.map((aoi: any) => (
              <div 
                key={aoi.aoi_number} 
                className={`p-3 rounded-lg border ${
                  aoi.status === 'success' 
                    ? 'bg-white dark:bg-gray-800 border-blue-300 dark:border-blue-700' 
                    : 'bg-red-50 dark:bg-red-950/20 border-red-300 dark:border-red-700'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-semibold text-sm">
                    Area {aoi.aoi_number}
                  </h4>
                  {aoi.status === 'success' ? (
                    <span className="text-xs px-2 py-1 rounded-full bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300">
                      ✓ Success
                    </span>
                  ) : (
                    <span className="text-xs px-2 py-1 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300">
                      ✗ Failed
                    </span>
                  )}
                </div>
                {aoi.status === 'success' && (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    {aoi.acres !== null && aoi.acres !== undefined && (
                      <div>
                        <span className="font-medium">Size:</span> {typeof aoi.acres === 'number' ? aoi.acres.toLocaleString() : aoi.acres} acres
                      </div>
                    )}
                    {aoi.zones_found !== undefined && (
                      <div>
                        <span className="font-medium">Zones Found:</span> {aoi.zones_found}
                      </div>
                    )}
                    {aoi.geometry_count > 1 && (
                      <div>
                        <span className="font-medium">Parcels:</span> {aoi.geometry_count}
                      </div>
                    )}
                    {aoi.centroid && (
                      <div className="text-xs opacity-75">
                        Center: {aoi?.centroid?.latitude?.toFixed(4) ?? '-'}, {aoi?.centroid?.longitude?.toFixed(4) ?? '-'}
                      </div>
                    )}
                  </div>
                )}
                {aoi.status === 'error' && aoi.error && (
                  <div className="text-xs text-red-600 dark:text-red-400 mt-1">
                    Error: {aoi.error}
                  </div>
                )}
              </div>
            ))}
          </div>
          {aoiInfo.failed_aois > 0 && (
            <div className="mt-3 text-sm text-amber-700 dark:text-amber-300">
              ⚠️ {aoiInfo.failed_aois} of {aoiInfo.total_aois} area{aoiInfo.failed_aois > 1 ? 's' : ''} failed to process.
            </div>
          )}
        </div>
      )}

      {/* Zoning Header */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">Zoning Analysis</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {analysisSummary}
          </p>
        </div>
      </div>

      {/* Map Screenshot Section */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Zoning Classifications Map</h4>
        
        {/* Handle both single screenshot and multiple screenshots (array) */}
        {Array.isArray(screenshot) && screenshot.length > 0 ? (
          // Multiple screenshots - display all
          <div className="space-y-4">
            {screenshot.map((screenshotUrl, index) => (
              <div key={index} className="space-y-2">
                {screenshot.length > 1 && (
                  <h5 className="text-sm font-medium text-muted-foreground">
                    Area {index + 1} of {screenshot.length}
                  </h5>
                )}
                <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
                  <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                    <img
                      src={screenshotUrl} 
                      alt={`Zoning Classifications Map - Area ${index + 1}`}
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : typeof screenshot === 'string' && screenshot.startsWith('NO_DATA:') ? (
          // No data available - show the message
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <div className="flex flex-col items-center justify-center text-muted-foreground">
                <p className="text-sm">{screenshot.slice(8)}</p>
              </div>
            </div>
          </div>
        ) : typeof screenshot === 'string' && screenshot ? (
          // Single screenshot
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img
                src={screenshot} 
                alt="Zoning Classifications Map"
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        ) : (
          // No screenshot
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <div className="flex flex-col items-center justify-center text-muted-foreground">
                <p className="text-sm">No Map Available</p>
              </div>
            </div>
          </div>
        )}
        
        {/* Zoning Legend */}
        <Legend tabId="zoning" />
      </div>

      {/* Zoning Data Table */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Zoning Classifications in Project Area</h4>
        {realZoningFeatures.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-muted-foreground/20">
                  <th className="text-left py-2 px-3 font-semibold">Zone Code</th>
                  <th className="text-left py-2 px-3 font-semibold">Zone Name</th>
                  <th className="text-left py-2 px-3 font-semibold">Zone Type</th>
                  <th className="text-left py-2 px-3 font-semibold">Sub Type</th>
                </tr>
              </thead>
              <tbody>
                {realZoningFeatures.map((feature: ZoningFeature, index: number) => (
                  <tr key={index} className="border-b border-muted-foreground/10">
                    <td className="py-2 px-3 font-mono text-xs">{feature.properties.zone_code}</td>
                    <td className="py-2 px-3">{feature.properties.zone_name}</td>
                    <td className="py-2 px-3">{feature.properties.zone_type}</td>
                    <td className="py-2 px-3">{feature.properties.zone_sub_type}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center py-8">
            <p className="text-sm text-muted-foreground">
              No zoning data available for this area.
            </p>
          </div>
        )}
      </div>

      {/* Zone Resources Table - Multiple zones from Zoneomics API (all AOIs) */}
      {(() => {
        // Check for zone_resources array first (multiple AOIs)
        const zoneResources = (zoningData as any).zone_resources && Array.isArray((zoningData as any).zone_resources) 
          ? (zoningData as any).zone_resources.filter((zone: any) => 
              !isPlaceholder(zone.zone_guide) || !isPlaceholder(zone.zone_link)
            )
          : zoningDetails.zoning && 
            (!isPlaceholder(zoningDetails.zoning.zone_guide) || 
             !isPlaceholder(zoningDetails.zoning.zone_link))
          ? [zoningDetails.zoning]
          : [];

        const realZoneResources = zoneResources.filter((zone: any) =>
          !isPlaceholder(zone?.zone_code) || !isPlaceholder(zone?.zone_name)
        );

        if (realZoneResources.length === 0) {
          return null;
        }

        const hasZoneGuide = realZoneResources.some((zone: any) => 
          !isPlaceholder(zone.zone_guide)
        );

        return (
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Zone Resources</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-muted-foreground/20">
                    <th className="text-left py-2 px-3 font-semibold">Zone Code</th>
                    <th className="text-left py-2 px-3 font-semibold">Zone Name</th>
                    {hasZoneGuide && (
                      <th className="text-left py-2 px-3 font-semibold">Zone Guide</th>
                    )}
                    <th className="text-left py-2 px-3 font-semibold">Zoning Link</th>
                  </tr>
                </thead>
                <tbody>
                  {realZoneResources.map((zone: any, index: number) => (
                    <tr key={index} className="border-b border-muted-foreground/10">
                      <td className="py-2 px-3 font-mono text-xs">{zone.zone_code || '-'}</td>
                      <td className="py-2 px-3">{zone.zone_name || '-'}</td>
                      {hasZoneGuide && (
                        <td className="py-2 px-3">{zone.zone_guide || '-'}</td>
                      )}
                      <td className="py-2 px-3">
                        {zone.zone_link && zone.zone_link !== '-' ? (
                          <a 
                            href={
                              zone.zone_link.startsWith('http://') || 
                              zone.zone_link.startsWith('https://')
                                ? zone.zone_link
                                : `https://${zone.zone_link}`
                            }
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 underline"
                          >
                            View Details
                          </a>
                        ) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Energy Project Permitted Land Uses */}
      {zoningDetails.energy_project_uses && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Energy Project Permitted Land Uses</h4>
          {zoningDetails.energy_project_uses.has_energy_uses ? (
            <div className="space-y-4">
              {/* As of Right Uses */}
              {zoningDetails.energy_project_uses.as_of_right && zoningDetails.energy_project_uses.as_of_right.length > 0 && (
                <div>
                  <h5 className="font-medium text-green-700 dark:text-green-400 mb-2">✅ As of Right:</h5>
                  <ul className="list-disc list-inside space-y-1 text-sm">
                    {zoningDetails.energy_project_uses.as_of_right.map((use: string, index: number) => (
                      <li key={index} className="text-foreground">{use}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Conditional Uses */}
              {zoningDetails.energy_project_uses.conditional_uses && zoningDetails.energy_project_uses.conditional_uses.length > 0 && (
                <div>
                  <h5 className="font-medium text-yellow-700 dark:text-yellow-400 mb-2">⚠️ Conditional:</h5>
                  <ul className="list-disc list-inside space-y-1 text-sm">
                    {zoningDetails.energy_project_uses.conditional_uses.map((use: string, index: number) => (
                      <li key={index} className="text-foreground">{use}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Prohibited Uses */}
              {zoningDetails.energy_project_uses.prohibited && zoningDetails.energy_project_uses.prohibited.length > 0 && (
                <div>
                  <h5 className="font-medium text-red-700 dark:text-red-400 mb-2">❌ Prohibited:</h5>
                  <ul className="list-disc list-inside space-y-1 text-sm">
                    {zoningDetails.energy_project_uses.prohibited.map((use: string, index: number) => (
                      <li key={index} className="text-foreground">{use}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-4">
              <p className="text-sm text-muted-foreground">
                {zoningDetails.energy_project_uses.fallback_message || 
                 "For energy project permissions, please contact the zoning office directly."}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}; 