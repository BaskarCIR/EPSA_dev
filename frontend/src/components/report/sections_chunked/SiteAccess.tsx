import React from 'react';
import { ShimmerEffect } from '../components/shimmer';

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

export const SiteAccess: React.FC<Props> = ({ data }) => {
  if (!data) {
    return <ShimmerEffect />;
  }

  const road = data?.nearestRoad ?? data?.nearest_road;
  const airport = data?.nearestAirport ?? data?.nearest_airport;
  const port = data?.nearestPort ?? data?.nearest_port;

  if (!road && !airport && !port) {
    return null;
  }

  const formatDistance = (distance: number | string | undefined) => {
    if (distance === undefined || distance === null) return "-";
    if (typeof distance === 'number') {
      return distance === 0 ? "-" : `${distance.toFixed(1)} miles`;
    }
    return distance === "N/A" || distance === "unavailable" ? "-" : distance;
  };

  const formatTime = (time: string | undefined) => {
    if (!time || time === "N/A" || time === "unavailable") return "-";
    return time;
  };

  return (
    <div className="space-y-4">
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
              {road && (
                <tr className="border-b hover:bg-muted/50 transition-colors">
                  <td className="p-2 font-medium">Road</td>
                  <td className="p-2">{road?.name || "-"}</td>
                  <td className="p-2">{formatDistance(road?.["distance (miles)"] ?? road?.distance_miles)}</td>
                  <td className="p-2">{formatTime(road?.travelTime ?? road?.travel_time)}</td>
                </tr>
              )}
              {airport && (
                <tr className="border-b hover:bg-muted/50 transition-colors">
                  <td className="p-2 font-medium">Airport</td>
                  <td className="p-2">
                    {(() => {
                      const name = airport?.name;
                      const address = airport?.address;
                      const isNameUnavailable = !name || name === "N/A" || name === "unavailable" || name === "-";
                      const isAddressUnavailable = !address || address === "N/A" || address === "unavailable" || address === "-" || address === "";
                      
                      if (isNameUnavailable && isAddressUnavailable) {
                        return "-";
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
                  <td className="p-2">{formatDistance(airport?.["distance (miles)"] ?? airport?.distance_miles)}</td>
                  <td className="p-2">{formatTime(airport?.travelTime ?? airport?.travel_time)}</td>
                </tr>
              )}
              {port && (
                <tr className="border-b hover:bg-muted/50 transition-colors">
                  <td className="p-2 font-medium">Port</td>
                  <td className="p-2">
                    {(() => {
                      const name = port?.name;
                      const address = port?.address;
                      const isNameUnavailable = !name || name === "N/A" || name === "unavailable" || name === "-";
                      const isAddressUnavailable = !address || address === "N/A" || address === "unavailable" || address === "-" || address === "";
                      
                      if (isNameUnavailable && isAddressUnavailable) {
                        return "-";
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
                  <td className="p-2">{formatDistance(port?.["distance (miles)"] ?? port?.distance_miles)}</td>
                  <td className="p-2">{formatTime(port?.travelTime ?? port?.travel_time)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
