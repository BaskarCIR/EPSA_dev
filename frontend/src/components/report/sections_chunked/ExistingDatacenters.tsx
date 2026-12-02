import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

export const ExistingDatacenters: React.FC<Props> = ({ data, screenshotUrl }) => {
  if (!data) return <ShimmerEffect />;

  const datacenterRows = (data.datacenters?.features ?? []).filter(
    (f: { properties?: { name?: string } }) => Boolean(f.properties?.name?.trim()),
  );
  const facilityCount = datacenterRows.length || Number(data.total_datacenters) || 0;

  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {facilityCount > 0 ? (
              <>
                Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed datacenter site, there are <strong className="font-semibold">{facilityCount}</strong> existing datacenter facilities. The list below provides details of these facilities and their proximity to the site.
              </>
            ) : (
              <>
                Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed datacenter site, <strong>No</strong> existing datacenter facilities were identified.
              </>
            )}
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      {screenshotUrl && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Existing Datacenters Map</h4>

          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img
                src={screenshotUrl}
                alt="Existing Datacenters Map"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <Legend tabId="existing-datacenters" />
        </div>
      )}

      {/* 3) List of Datacenters */}
      {data.datacenters?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Existing Datacenters List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[120px]">Image</th>
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2 min-w-[220px]">Owner</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-left p-2">Address</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.datacenters.features
                  .filter((f: any) => f.properties !== null)
                  .map((f: any, i: number) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[120px]">
                          {p.map_image_firebase_url ? (
                            <img
                              src={p.map_image_firebase_url}
                              alt={p.name || 'Datacenter map'}
                              className="w-20 h-20 object-cover rounded border"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <span className="text-muted-foreground text-xs">No image</span>
                          )}
                        </td>
                        <td className="p-2 min-w-[140px]">{p.name || '-'}</td>
                        <td className="p-2 min-w-[220px]">{p.companyname || p.owner || '-'}</td>
                        <td className="p-2">{p.type || '-'}</td>
                        <td className="p-2">{p.address || '-'}</td>
                        <td className="p-2 text-right">
                          {formatReportEdgeDistanceMiles(p.distance_from_edge)}
                        </td>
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
