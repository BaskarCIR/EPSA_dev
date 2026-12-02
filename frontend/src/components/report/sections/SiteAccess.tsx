import React, { useState } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Button } from '../../ui/button';
import { useReportStore } from '../../../stores/reportStore';
import { SiteAccessApiData } from '../types/reportSectionTypes';

export const SiteAccess: React.FC = () => {
  const [isLoadingSiteAccess, setIsLoadingSiteAccess] = useState(false);
  const sections = useReportStore((state) => state.reportData.sections);
  
  // Get site access data from store
  const sectionData = sections['site_access'];
  const siteAccessData = sectionData?.data as SiteAccessApiData;

  const fetchSiteAccess = async () => {
    setIsLoadingSiteAccess(true);
    try {
      // Implement your fetch logic here
    } catch (error) {
      console.error('Error fetching site access data:', error);
    } finally {
      setIsLoadingSiteAccess(false);
    }
  };

  if (!siteAccessData) {
    return <ShimmerEffect />;
  }

  console.log(' Received SiteAccess data:', siteAccessData);

  return (
    <div className="space-y-4">
      {isLoadingSiteAccess ? (
        <ShimmerEffect />
      ) : siteAccessData ? (
        <>
          {/* Site Access Header */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Site Access Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                This analysis provides critical infrastructure accessibility information for the project site. 
                It identifies the nearest transportation hubs including roads for equipment delivery, 
                airports for personnel and urgent material transport, and ports for large-scale equipment shipping. 
                Understanding these access points is essential for project logistics planning, cost estimation, 
                and construction scheduling. The specific access points and their distances are illustrated in the table below.
              </p>
            </div>
          </div>

          {/* Site Access Table */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold">Type</th>
                    <th className="text-left p-2 font-semibold">Name</th>
                    <th className="text-left p-2 font-semibold">Distance</th>
                    <th className="text-left p-2 font-semibold">Travel Time</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b hover:bg-muted/50 transition-colors">
                    <td className="p-2 font-medium">Road</td>
                    <td className="p-2">{siteAccessData?.nearestRoad?.name || "-"}</td>
                    <td className="p-2">
                      {(() => {
                        const distance = siteAccessData?.nearestRoad?.["distance (miles)"];
                        if (typeof distance === 'number') {
                          return distance === 0 ? "-" : `${distance.toFixed(1)} miles`;
                        }
                        return distance === "N/A" || distance === "unavailable" || !distance ? "-" : distance;
                      })()}
                    </td>
                    <td className="p-2">{!siteAccessData?.nearestRoad?.travelTime || siteAccessData.nearestRoad.travelTime === "N/A" || siteAccessData.nearestRoad.travelTime === "unavailable" ? "-" : siteAccessData.nearestRoad.travelTime}</td>
                  </tr>
                  <tr className="border-b hover:bg-muted/50 transition-colors">
                    <td className="p-2 font-medium">Airport</td>
                    <td className="p-2">
                      {(() => {
                        const name = siteAccessData?.nearestAirport?.name;
                        const address = siteAccessData?.nearestAirport?.address;
                        const isNameUnavailable = !name || name === "N/A" || name === "unavailable" || name === "-";
                        const isAddressUnavailable = !address || address === "N/A" || address === "unavailable" || address === "-" || address === "";
                        
                        if (isNameUnavailable && isAddressUnavailable) {
                          return <div className="font-medium">-</div>;
                        } else if (isNameUnavailable) {
                          return <div className="text-sm text-muted-foreground">{address}</div>;
                        } else if (isAddressUnavailable) {
                          return <div className="font-medium">{name}</div>;
                        } else {
                          return (
                            <div>
                              <div className="font-medium">{name}</div>
                              <div className="text-sm text-muted-foreground">{address}</div>
                            </div>
                          );
                        }
                      })()}
                    </td>
                    <td className="p-2">
                      {(() => {
                        const distance = siteAccessData?.nearestAirport?.["distance (miles)"];
                        if (typeof distance === 'number') {
                          return distance === 0 ? "-" : `${distance.toFixed(1)} miles`;
                        }
                        return distance === "N/A" || distance === "unavailable" || !distance ? "-" : distance;
                      })()}
                    </td>
                    <td className="p-2">{!siteAccessData?.nearestAirport?.travelTime || siteAccessData.nearestAirport.travelTime === "N/A" || siteAccessData.nearestAirport.travelTime === "unavailable" ? "-" : siteAccessData.nearestAirport.travelTime}</td>
                  </tr>
                  <tr className="border-b hover:bg-muted/50 transition-colors">
                    <td className="p-2 font-medium">Port</td>
                    <td className="p-2">
                      {(() => {
                        const name = siteAccessData?.nearestPort?.name;
                        const address = siteAccessData?.nearestPort?.address;
                        const isNameUnavailable = !name || name === "N/A" || name === "unavailable" || name === "-";
                        const isAddressUnavailable = !address || address === "N/A" || address === "unavailable" || address === "-" || address === "";
                        
                        if (isNameUnavailable && isAddressUnavailable) {
                          return <div className="font-medium">-</div>;
                        } else if (isNameUnavailable) {
                          return <div className="text-sm text-muted-foreground">{address}</div>;
                        } else if (isAddressUnavailable) {
                          return <div className="font-medium">{name}</div>;
                        } else {
                          return (
                            <div>
                              <div className="font-medium">{name}</div>
                              <div className="text-sm text-muted-foreground">{address}</div>
                            </div>
                          );
                        }
                      })()}
                    </td>
                    <td className="p-2">
                      {(() => {
                        const distance = siteAccessData?.nearestPort?.["distance (miles)"];
                        if (typeof distance === 'number') {
                          return distance === 0 ? "-" : `${distance.toFixed(1)} miles`;
                        }
                        return distance === "N/A" || distance === "unavailable" || !distance ? "-" : distance;
                      })()}
                    </td>
                    <td className="p-2">{!siteAccessData?.nearestPort?.travelTime || siteAccessData.nearestPort.travelTime === "N/A" || siteAccessData.nearestPort.travelTime === "unavailable" ? "-" : siteAccessData.nearestPort.travelTime}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-center p-8 text-muted-foreground">
          <div className="text-center">
            <p className="mb-2">No site access data available</p>
            <Button 
              variant="outline" 
              onClick={() => fetchSiteAccess()}
              className="text-xs"
            >
              Retry
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}; 