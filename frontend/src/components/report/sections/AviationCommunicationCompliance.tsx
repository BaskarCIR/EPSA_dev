import React, { useState, useEffect } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Legend } from '../components/Legend';
import { formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useReportStore } from '../../../stores/reportStore';
import { FaaObstaclesInfraApiData, FccTvStationsInfraApiData } from '../types/reportSectionTypes';
import { useTabContext } from '../contexts/TabContext';

// FAA Tab Content Component
const FAATabContent: React.FC<{ data: FaaObstaclesInfraApiData; screenshot: string | null }> = ({ data, screenshot }) => {
  return (
    <div className="space-y-4">
      {/* 1) Static summary */}
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            Based on FAA compliance and USAF data, <strong className="font-semibold">{data.total_obstacles}</strong> FAA towers are located within a two-mile radius of the project site. FAA obstructions, such as tall structures, or buildings nearby, may influence the design and height specifications of the structure, potentially imposing constraints on its overall configuration and capacity. These factors are critical to ensuring compliance with airspace safety regulations.
          </p>
        </div>
      </div>

      {/* 2) Map screenshot + legend */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">FAA Obstacles Map</h4>
      
        <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
          <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
            {screenshot ? (
              <img
                src={screenshot}
                alt="FAA Obstacles Map"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="text-sm text-muted-foreground">No map available</div>
            )}
          </div>
        </div>
          
        <Legend tabId="aviation-communication-compliance" />
      </div>

      {/* 3) List of Obstacles */}
      {(data?.obstacles?.features?.length ?? 0) > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">FAA Obstacles List</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[140px]">Name</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-left p-2">Location</th>
                  <th className="text-right p-2">Height AGL (ft)</th>
                  <th className="text-right p-2">Height AMSL (ft)</th>
                  <th className="text-left p-2">Lighting</th>
                  <th className="text-left p-2">Marking</th>
                  <th className="text-right p-2">Distance (mi)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.obstacles?.features ?? [])
                  .filter((f) => f.properties !== null)
                  .map((f, i) => {
                    const p = f.properties!;
                    return (
                      <tr key={i} className="border-t">
                        <td className="p-2 min-w-[140px]">{p.name || p.study_number || '-'}</td>
                        <td className="p-2">{p.obstacle_type || '-'}</td>
                        <td className="p-2">{p.location || '-'}</td>
                        <td className="p-2 text-right">{p.agl_height_ft ? p.agl_height_ft.toFixed(0) : '-'}</td>
                        <td className="p-2 text-right">{p.amsl_height_ft ? p.amsl_height_ft.toFixed(0) : '-'}</td>
                        <td className="p-2">{p.lighting || '-'}</td>
                        <td className="p-2">{p.marking || '-'}</td>
                        <td className="p-2 text-right">{formatReportEdgeDistanceMiles(p.distance_from_edge)}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4) Caution Box */}
      <div className="bg-yellow-100 border-l-4 border-yellow-500 p-4 rounded-lg">
        <div className="flex">
          <div className="flex-shrink-0">
            <svg className="h-5 w-5 text-yellow-500" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
            </svg>
          </div>
          <div className="ml-3">
            <p className="text-sm text-yellow-800">
              <strong className="font-semibold">Caution:</strong> To address potential limitations, a detailed evaluation of FAA regulations and adherence to safety guidelines is essential during the planning and construction phases. It is recommended to obtain FAA and FCC approval for this development, considering the identified FAA obstructions in the surrounding area.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

// FCC Tab Content Component
const FCCTabContent: React.FC<{ data: FccTvStationsInfraApiData; screenshot: string | null }> = ({ data, screenshot }) => {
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
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            During the late development stage, it's essential to assess compliance with FCC requirements. There are <strong className="font-semibold">{totalTowers}</strong> communication towers present in a two-mile radius of the project site.
          </p>
          <p className="text-sm leading-relaxed text-foreground mt-3">
            These include <strong className="font-semibold">{totalTv}</strong> TV stations, <strong className="font-semibold">{totalFm}</strong> FM stations, <strong className="font-semibold">{totalAm}</strong> AM stations and <strong className="font-semibold">{totalAsr}</strong> ASR towers.
          </p>
          <p className="text-sm leading-relaxed text-foreground mt-3">
            Additionally, during construction, precautions must be taken to avoid disrupting tower operations, which may involve coordination with the tower operators. Proper planning and mitigation strategies will be crucial to integrating the FCC towers into the overall development plan while ensuring uninterrupted functionality for both the towers and the structure.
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

export const AviationCommunicationCompliance: React.FC = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const { setCurrentTab } = useTabContext();

  const faaSectionData = sections['aviation_communication_compliance'];
  const fccSectionData = sections['fcc'];
  const faaData = faaSectionData?.data as FaaObstaclesInfraApiData;
  const fccData = fccSectionData?.data as FccTvStationsInfraApiData;
  const faaScreenshot = screenshots['aviation-communication-compliance'];
  const fccScreenshot = screenshots['fcc'];

  const [selectedTab, setSelectedTab] = useState("aviation-communication-compliance");
  
  const handleTabChange = (tab: string) => {
    setSelectedTab(tab);
    setCurrentTab(tab);
  };

  // Set default tab when component mounts
  useEffect(() => {
    setCurrentTab('aviation-communication-compliance');
  }, [setCurrentTab]);

  if (!faaData && !fccData) return <ShimmerEffect />;

  return (
    <div className="space-y-4">
      <Tabs
        value={selectedTab}
        onValueChange={handleTabChange}
        className="w-full"
      >
        <TabsList className="flex w-full justify-between gap-0.5 p-1">
          <TabsTrigger value="aviation-communication-compliance" className="flex-1 px-1 py-1 text-sm">
            FAA
          </TabsTrigger>
          <TabsTrigger value="fcc" className="flex-1 px-1 py-1 text-sm">
            FCC
          </TabsTrigger>
        </TabsList>

        <TabsContent value="aviation-communication-compliance" className="mt-4">
          {faaData ? (
            <FAATabContent data={faaData} screenshot={faaScreenshot} />
          ) : (
            <ShimmerEffect />
          )}
        </TabsContent>

        <TabsContent value="fcc" className="mt-4">
          {fccData ? (
            <FCCTabContent data={fccData} screenshot={fccScreenshot} />
          ) : (
            <ShimmerEffect />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
};

