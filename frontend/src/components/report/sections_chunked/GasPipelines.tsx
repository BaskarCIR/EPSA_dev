import React from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';

interface Props {
  data: Record<string, any>;
  screenshotUrl?: string | null;
}

export const GasPipelines: React.FC<Props> = ({ data, screenshotUrl }) => {
  if (!data) return <ShimmerEffect />;

  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {data.total_pipelines > 0 ? (
              <>
                Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed site, there are <strong className="font-semibold">{data.total_pipelines}</strong> gas pipeline facilities. The list below provides details of these facilities and their proximity to the site.
              </>
            ) : (
              <>
                Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed site, <strong>No</strong> gas pipeline facilities were identified.
              </>
            )}
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      {screenshotUrl && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Gas Pipelines Map</h4>

          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img
                src={screenshotUrl}
                alt="Gas Pipelines Map"
                className="w-full h-full object-contain"
              />
            </div>
          </div>

          <Legend tabId="gas-pipelines" />
        </div>
      )}

      {/* 3) List of Pipelines */}
      {data.pipelines?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Gas Pipelines List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[200px]">Operator</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.pipelines.features
                  .filter((f: any) => f.properties !== null)
                  .map((f: any, i: number) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[200px]">{p.operator || '-'}</td>
                        <td className="p-2">{p.status || '-'}</td>
                        <td className="p-2">{p.typepipe || '-'}</td>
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
