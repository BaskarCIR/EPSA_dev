import React, { useState } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Button } from '@/components/ui/button';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { 
  ParcelData, 
  LandOwnershipApiData 
} from '../types/reportSectionTypes';

export const LandOwnership: React.FC = () => {
  const [currentParcelIndex, setCurrentParcelIndex] = useState(0);
  const sections = useReportStore((state) => state.reportData.sections);
  const screenshots = useReportStore((state) => state.reportData.screenshots) as Record<string, string>;
  
  // Get land ownership data from store
  const sectionData = sections['land_ownership_details'];
  const landOwnershipData = sectionData?.data as LandOwnershipApiData;
  const screenshot = screenshots['land_ownership_details'];
  
  console.log('LandOwnership received data:', landOwnershipData);

  if (!landOwnershipData) {
    console.log('No data received, showing shimmer');
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      <>
        {/* Land & Ownership Header */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Land & Ownership Details</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed text-foreground">
              {landOwnershipData.analysis_summary}
            </p>
          </div>
        </div>

        {/* Parcel Overview Stats */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Parcel Overview</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-muted/50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-primary">{landOwnershipData.total_parcels}</div>
              <div className="text-sm text-muted-foreground">Total Parcels</div>
            </div>
            <div className="bg-muted/50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-primary">
                {/* Show AOI total acres if provided for consistency across sections */}
                {(landOwnershipData as any).aoi_total_acres
                  ? ((landOwnershipData as any).aoi_total_acres as number).toFixed(2)
                  : (landOwnershipData?.parcels ?? []).reduce((sum: number, parcel: ParcelData) => {
                      const acres = typeof parcel.acres === 'number' ? parcel.acres : 
                                   (typeof parcel.acres === 'string' && parcel.acres !== '-') ? parseFloat(parcel.acres) : 0;
                      return sum + acres;
                    }, 0).toFixed(1)
                }
              </div>
              <div className="text-sm text-muted-foreground">Total Acres (AOI)</div>
            </div>
            <div className="bg-muted/50 p-3 rounded-lg text-center">
              <div className="text-2xl font-bold text-primary">
                {new Set((landOwnershipData?.parcels ?? []).map((p: ParcelData) => p.owner).filter((owner: string) => owner !== '-')).size}
              </div>
              <div className="text-sm text-muted-foreground">Unique Owners</div>
            </div>
          </div>
        </div>

        {/* Map Screenshot Section */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Parcel Location Map</h4>
          <div className="bg-muted/50 p-4 rounded-lg space-y-4">
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshot ? (
                <img
                  src={screenshot} 
                  alt="Parcel Location Map"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Loading parcel location map...</p>
                </div>
              )}
            </div>
          </div>
          <Legend tabId="land-ownership-details" />
        </div>
        </div>

        {/* Individual Parcel Details with Pagination */}
        {(landOwnershipData?.parcels?.length ?? 0) > 0 && (
          <div className="bg-muted p-4 rounded-lg space-y-6">
            <div className="flex justify-between items-center">
              <h4 className="font-semibold">Parcel Details</h4>
              {landOwnershipData.parcels.length > 1 && (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCurrentParcelIndex(Math.max(0, currentParcelIndex - 1))}
                    disabled={currentParcelIndex === 0}
                  >
                    ← Previous
                  </Button>
                  <span className="text-sm text-muted-foreground px-3">
                    {currentParcelIndex + 1} of {landOwnershipData.parcels.length}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCurrentParcelIndex(Math.min(landOwnershipData.parcels.length - 1, currentParcelIndex + 1))}
                    disabled={currentParcelIndex === landOwnershipData.parcels.length - 1}
                  >
                    Next →
                  </Button>
                </div>
              )}
            </div>
            
            {landOwnershipData.parcels[currentParcelIndex] && (
              <div className="bg-muted/50 p-4 rounded-lg space-y-4">
                <h5 className="font-semibold text-primary text-lg">
                  Parcel {currentParcelIndex + 1} 
                  {landOwnershipData.parcels[currentParcelIndex].apn_pin !== '-' && ` - APN/PIN: ${landOwnershipData.parcels[currentParcelIndex].apn_pin}`}
                </h5>
                
                {/* Parcel Details Table */}
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="text-left p-2 font-semibold">Data</th>
                        <th className="text-left p-2 font-semibold">Values</th>
                      </tr>
                    </thead>
                    <tbody>
                      {/* Parcel Details Section */}
                      <tr className="border-b bg-muted/30">
                        <td className="p-2 font-semibold" colSpan={2}>Parcel Details</td>
                      </tr>
                      {landOwnershipData.parcels[currentParcelIndex].apn_pin !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">APN/PIN</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].apn_pin}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].acres !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Acres</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].acres}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].adjacent_acres_same_owner !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Adjacent Acres(Same Owner)</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].adjacent_acres_same_owner}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].elevation !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Elevation</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].elevation}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].flood_zones !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Flood Zone(s)</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].flood_zones}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].flood_zone_subtypes !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Flood Zone Subtype(s)</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].flood_zone_subtypes}</td>
                        </tr>
                      )}

                      {/* Ownership Details Section */}
                      <tr className="border-b bg-muted/30">
                        <td className="p-2 font-semibold" colSpan={2}>Ownership Details</td>
                      </tr>
                      {landOwnershipData.parcels[currentParcelIndex].owner !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Owner</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].owner}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].owner_address !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Owner Address</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].owner_address}</td>
                        </tr>
                      )}

                      {/* Location Info Section */}
                      <tr className="border-b bg-muted/30">
                        <td className="p-2 font-semibold" colSpan={2}>Location Info</td>
                      </tr>
                      {landOwnershipData.parcels[currentParcelIndex].location !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Location</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].location}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].county !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">County</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].county}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].municipality !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Municipality</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].municipality}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].county_link !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">County Link</td>
                          <td className="p-2">
                            <a href={landOwnershipData.parcels[currentParcelIndex].county_link} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                              View County Record
                            </a>
                          </td>
                        </tr>
                      )}

                      {/* Market & Use Section */}
                      <tr className="border-b bg-muted/30">
                        <td className="p-2 font-semibold" colSpan={2}>Market & Use</td>
                      </tr>
                      {landOwnershipData.parcels[currentParcelIndex].total_market_value !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Total Market Value</td>
                          <td className="p-2">${landOwnershipData.parcels[currentParcelIndex].total_market_value}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].land_market_value !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Land Market Value</td>
                          <td className="p-2">${landOwnershipData.parcels[currentParcelIndex].land_market_value}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].improvements_market_value !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Improvements Market Value</td>
                          <td className="p-2">${landOwnershipData.parcels[currentParcelIndex].improvements_market_value}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].sale_price !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Sale Price</td>
                          <td className="p-2">${landOwnershipData.parcels[currentParcelIndex].sale_price}</td>
                        </tr>
                      )}

                      {/* Other Section */}
                      <tr className="border-b bg-muted/30">
                        <td className="p-2 font-semibold" colSpan={2}>Other</td>
                      </tr>
                      {landOwnershipData.parcels[currentParcelIndex].last_updated !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Last Updated</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].last_updated}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].land_cover !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Land Cover</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].land_cover}</td>
                        </tr>
                      )}
                      {landOwnershipData.parcels[currentParcelIndex].crop_cover !== '-' && (
                        <tr className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2 font-medium">Crop Cover</td>
                          <td className="p-2">{landOwnershipData.parcels[currentParcelIndex].crop_cover}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </>
    </div>
  );
}; 