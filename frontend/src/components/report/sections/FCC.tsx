import React, { useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';
import { useReportStore } from '../../../stores/reportStore';
import { FccTvStationsInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

export const FCC: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const sectionData = sections['fcc'];
  const data = sectionData?.data as FccTvStationsInfraApiData;
  const screenshot = screenshots['fcc'];

  // Ensure the map layer system knows which tab to display for this section
  useEffect(() => {
    setCurrentTab('fcc');
  }, [setCurrentTab]);

  if (!data) return <ShimmerEffect />;

  // Calculate totals with fallbacks for backward compatibility
  const totalTowers = data.total_towers ?? ((data.total_tv_stations || 0) + (data.total_fm_stations || 0) + (data.total_am_stations || 0) + (data.total_asr_towers || 0));
  const totalTv = data.total_tv_stations || 0;
  const totalFm = data.total_fm_stations || 0;
  const totalAm = data.total_am_stations || 0;
  const totalAsr = data.total_asr_towers || 0;

  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        {/* 1) Summary */}
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            Within a <strong className="font-semibold">{data.search_radius_miles}-mile</strong> radius of the proposed solar site, there are <strong className="font-semibold">{totalTowers}</strong> towers. These include <strong className="font-semibold">{totalTv}</strong> TV stations, <strong className="font-semibold">{totalFm}</strong> FM stations, <strong className="font-semibold">{totalAm}</strong> AM stations and <strong className="font-semibold">{totalAsr}</strong> ASR towers.
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">FCC Stations Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="FCC Stations Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="fcc" />
      </div>

      {/* 3) List of TV Stations */}
      {data.tv_stations?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">TV Stations</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2">Call Sign</th>
                  <th className="text-left p-2">Channel</th>
                  <th className="text-right p-2">Power (kW)</th>
                  <th className="text-left p-2">City</th>
                  <th className="text-left p-2">State</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.tv_stations.features
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.name || '-'}</td>
                        <td className="p-2">{p.call_sign || '-'}</td>
                        <td className="p-2">{p.channel_number || '-'}</td>
                        <td className="p-2 text-right">{p.power_kw ? p.power_kw.toFixed(1) : '-'}</td>
                        <td className="p-2">{p.city || '-'}</td>
                        <td className="p-2">{p.state || '-'}</td>
                        <td className="p-2">{p.status || '-'}</td>
                        <td className="p-2 text-right">{formatReportEdgeDistanceMiles(p.distance_from_edge)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4) List of FM Stations */}
      {data.fm_stations?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">FM Stations</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2">Call Sign</th>
                  <th className="text-left p-2">Frequency (MHz)</th>
                  <th className="text-right p-2">Power V (kW)</th>
                  <th className="text-right p-2">Power H (kW)</th>
                  <th className="text-left p-2">Channel</th>
                  <th className="text-left p-2">City</th>
                  <th className="text-left p-2">State</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.fm_stations.features
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.name || '-'}</td>
                        <td className="p-2">{p.call_sign || '-'}</td>
                        <td className="p-2">{p.frequency_mhz ? p.frequency_mhz.toFixed(1) : '-'}</td>
                        <td className="p-2 text-right">{p.power_v_kw ? p.power_v_kw.toFixed(1) : '-'}</td>
                        <td className="p-2 text-right">{p.power_h_kw ? p.power_h_kw.toFixed(1) : '-'}</td>
                        <td className="p-2">{p.channel_number || '-'}</td>
                        <td className="p-2">{p.city || '-'}</td>
                        <td className="p-2">{p.state || '-'}</td>
                        <td className="p-2 text-right">{formatReportEdgeDistanceMiles(p.distance_from_edge)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5) List of AM Stations */}
      {data.am_stations?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">AM Stations</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2">Call Sign</th>
                  <th className="text-left p-2">Frequency (kHz)</th>
                  <th className="text-right p-2">Power Day (kW)</th>
                  <th className="text-right p-2">Power Night (kW)</th>
                  <th className="text-left p-2">City</th>
                  <th className="text-left p-2">State</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.am_stations.features
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.name || '-'}</td>
                        <td className="p-2">{p.call_sign || '-'}</td>
                        <td className="p-2">{p.frequency_khz || '-'}</td>
                        <td className="p-2 text-right">{p.power_kw_day ? p.power_kw_day.toFixed(1) : '-'}</td>
                        <td className="p-2 text-right">{p.power_kw_night ? p.power_kw_night.toFixed(1) : '-'}</td>
                        <td className="p-2">{p.city || '-'}</td>
                        <td className="p-2">{p.state || '-'}</td>
                        <td className="p-2">{p.status || '-'}</td>
                        <td className="p-2 text-right">{formatReportEdgeDistanceMiles(p.distance_from_edge)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6) List of ASR Towers */}
      {data.asr_towers?.features?.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">ASR Towers</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">ASR ID</th>
                  <th className="text-left p-2">Registration Number</th>
                  <th className="text-left p-2">File Number</th>
                  <th className="text-left p-2">FAA Study</th>
                  <th className="text-left p-2">Status</th>
                  <th className="text-left p-2">Structure Type</th>
                  <th className="text-right p-2">Height AGL (m)</th>
                  <th className="text-left p-2">City</th>
                  <th className="text-left p-2">County</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {data.asr_towers.features
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.asr_id || '-'}</td>
                        <td className="p-2">{p.registration_number || '-'}</td>
                        <td className="p-2">{p.file_number || '-'}</td>
                        <td className="p-2">{p.faa_study || '-'}</td>
                        <td className="p-2">{p.status || '-'}</td>
                        <td className="p-2">{p.structure_type || '-'}</td>
                        <td className="p-2 text-right">{p.overall_height_agl_m ? p.overall_height_agl_m.toFixed(1) : '-'}</td>
                        <td className="p-2">{p.structure_city || '-'}</td>
                        <td className="p-2">{p.structure_county || '-'}</td>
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
