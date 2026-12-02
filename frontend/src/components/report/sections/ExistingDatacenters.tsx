import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { useReportStore } from '../../../stores/reportStore';
import { useTabContext } from '../contexts/TabContext';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';

interface DatacenterFeature {
  properties: {
    name?: string;
    companyname?: string;  // From database schema
    owner?: string;
    address?: string;  // Merged address field (address, city, state, postal)
    oneliner?: string;
    type?: string;  // Datacenter type
    map_image_firebase_url?: string;  // Firebase URL for map image
    capacity_mw?: string | number;
    it_load_mw?: string | number;
    square_footage?: string | number;
    racks?: string | number;
    distance_from_edge?: number;
    [key: string]: any;
  } | null;
  geometry?: any;
}

interface ExistingDatacentersApiData {
  datacenters: {
    type: string;
    features: DatacenterFeature[];
  };
  total_datacenters: number;
  search_radius_miles: number;
}

export const ExistingDatacenters: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['existing_datacenters'];
  const data = sectionData?.data as ExistingDatacentersApiData;
  const screenshot = screenshots['existing-datacenters'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('existing-datacenters');
  }, [setCurrentTab]);

  // Note: Removed capacity calculation as database doesn't have IT load data

  if (!data) return <ShimmerEffect />;

  const datacenterRows = (data.datacenters?.features ?? []).filter(
    (f) => Boolean(f.properties?.name?.trim()),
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
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Existing Datacenters Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="Existing Datacenters Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="existing-datacenters" />
      </div>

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
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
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
                                // Hide image on error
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

      {sectionData?.error && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-4">
          <p className="text-sm text-destructive">
            Error loading existing datacenters data: {sectionData.error}
          </p>
        </div>
      )}
    </div>
  );
};

