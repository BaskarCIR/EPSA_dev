import React, { useState, useEffect } from 'react';
import { ScrollableTabs } from './ScrollableTabs';
import { Legend } from '../components/Legend';
import { useTabContext } from '../contexts/TabContext';
import { FaaNoticeCriteria, FaaNoticePoint, FaaNoticeStructure, FaaObstaclesInfraApiData, FccTvStationsInfraApiData } from '../types/reportSectionTypes';
import { describeCounts, formatReportEdgeDistanceMiles } from '../utils/narrativeFormat';

interface AviationCommunicationComplianceProps {
  data: FaaObstaclesInfraApiData;
  fccData?: FccTvStationsInfraApiData;
  screenshotUrl?: string;
  fccScreenshotUrl?: string;
  screenshots?: Record<string, string>;
  auxiliaryData?: Record<string, any>;
}

export const AviationCommunicationCompliance: React.FC<AviationCommunicationComplianceProps> = ({
  data,
  fccData: fccDataProp,
  screenshotUrl,
  fccScreenshotUrl,
  screenshots = {},
  auxiliaryData,
}) => {
  const [activeTab, setActiveTab] = useState("aviation-communication-compliance");
  const { setCurrentTab } = useTabContext();

  // FCC data can come from direct prop OR from auxiliaryData (chunked flow)
  const fccData = fccDataProp || (auxiliaryData?.fcc as FccTvStationsInfraApiData | undefined);
  const fccScreenshot = fccScreenshotUrl || (auxiliaryData?.fcc_screenshots as Record<string, string>)?.['fcc'] || screenshots['fcc'] || null;

  useEffect(() => {
    setCurrentTab('aviation-communication-compliance');
  }, [setCurrentTab]);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setCurrentTab(tab);
  };

  const tabs = [
    { id: "aviation-communication-compliance", label: "FAA" },
    { id: "fcc", label: "FCC" },
    ...(data?.notice_criteria ? [{ id: "faa-notice-criteria", label: "FAA Notice Criteria" }] : []),
  ];

  return (
    <div className="space-y-4">
      <ScrollableTabs tabs={tabs} activeTab={activeTab} onTabChange={handleTabChange} />

      {activeTab === "aviation-communication-compliance" && (
        <FAATabContent data={data} screenshot={screenshots['aviation-communication-compliance'] || screenshotUrl || null} />
      )}

      {activeTab === "faa-notice-criteria" && data?.notice_criteria && (
        <NoticeCriteriaTabContent notice={data.notice_criteria} screenshot={screenshots['faa-notice-criteria'] || null} />
      )}

      {activeTab === "fcc" && (
        <>
          {fccData ? (
            <FCCTabContent data={fccData} screenshot={fccScreenshot} />
          ) : (
            <div className="bg-muted p-4 rounded-lg">
              <p className="text-sm text-muted-foreground">Loading FCC data...</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};

const FAATabContent: React.FC<{ data: FaaObstaclesInfraApiData; screenshot: string | null }> = ({ data, screenshot }) => {
  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {data?.total_obstacles ? (
              <>
                Based on FAA compliance and USAF data, <strong className="font-semibold">{data.total_obstacles}</strong> FAA towers are located within a two-mile radius of the project site. FAA obstructions, such as tall structures, or buildings nearby, may influence the design and height specifications of the structure, potentially imposing constraints on its overall configuration and capacity. These factors are critical to ensuring compliance with airspace safety regulations.
              </>
            ) : (
              <>
                Based on FAA compliance and USAF data, <strong>No</strong> FAA towers were located within a two-mile radius of the project site. These factors are critical to ensuring compliance with airspace safety regulations.
              </>
            )}
          </p>
        </div>
      </div>

      {screenshot && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">FAA Obstacles Map</h4>
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img src={screenshot} alt="FAA Obstacles Map" className="w-full h-full object-contain" />
            </div>
          </div>
          <Legend tabId="aviation-communication-compliance" />
        </div>
      )}

      {data?.obstacles?.features?.length > 0 && (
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
                {data.obstacles.features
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

const NOTICE_VERDICT_LABEL: Record<FaaNoticeCriteria['verdict'], string> = {
  required: 'Notice required',
  not_required: 'Notice not required',
  unavailable: 'Not evaluated (FAA service unavailable)',
};

const TECHNOLOGY_LABEL: Record<string, string> = { solar: 'Solar PV', bess: 'BESS', datacenter: 'Data Center' };

/** "Not required" / "Required" pill, as a coloured status rather than plain text. */
const NoticePill: React.FC<{ required: boolean }> = ({ required }) => (
  <span
    className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
      required ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'
    }`}
  >
    {required ? 'Required' : 'Not required'}
  </span>
);

const ResultDot: React.FC<{ exceeds: boolean }> = ({ exceeds }) => (
  <span
    title={exceeds ? 'Exceeds notice criteria' : 'Below notice criteria'}
    className={`inline-block w-2 h-2 rounded-full ml-2 align-middle ${exceeds ? 'bg-red-600' : 'bg-green-600'}`}
  />
);

/**
 * OE/AAA pre-screen: one summary row per technology, then the boundary points once with one
 * column per technology. Every technology is screened on the same points (only the height differs).
 */
const NoticeStructureTables: React.FC<{ notice: FaaNoticeCriteria }> = ({ notice }) => {
  const structures = notice.structures;
  const label = (s: FaaNoticeStructure) => TECHNOLOGY_LABEL[s.project_type] ?? s.faa_structure_type;
  const points = new Map<string, FaaNoticePoint>();
  structures.forEach((s) => s.table_points.forEach((p) => { if (!points.has(p.label)) points.set(p.label, p); }));
  const lookups = structures.map((s) => new Map(s.table_points.map((p) => [p.label, p])));
  const screened = Math.max(...structures.map((s) => s.points_screened));
  return (
    <>
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">OE/AAA Pre-screening Results by Technology</h4>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left p-2">Technology</th>
                <th className="text-left p-2">FAA Structure Type</th>
                <th className="text-right p-2">Height AGL (ft)</th>
                <th className="text-right p-2">Points Screened</th>
                <th className="text-right p-2">Points Exceeding</th>
                <th className="text-right p-2">Highest AMSL (ft)</th>
                <th className="text-left p-2">FAA Notice</th>
              </tr>
            </thead>
            <tbody>
              {structures.map((s) => (
                <tr key={s.project_type} className="border-t">
                  <td className="p-2 font-medium">{label(s)}</td>
                  <td className="p-2">{s.faa_structure_type}</td>
                  <td className="p-2 text-right">{s.height_ft}</td>
                  <td className="p-2 text-right">{s.points_screened}</td>
                  <td className="p-2 text-right">{s.points_exceeding}</td>
                  <td className="p-2 text-right">{s.highest_point?.amsl_ft ?? '-'}</td>
                  <td className="p-2"><NoticePill required={s.notice_required} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">Representative Boundary Points (AMSL, ft)</h4>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="text-left p-2">ID</th>
                <th className="text-right p-2">Latitude</th>
                <th className="text-right p-2">Longitude</th>
                <th className="text-right p-2">Site Elev. (ft)</th>
                {structures.map((s) => (
                  <th key={s.project_type} className="text-right p-2 whitespace-nowrap">
                    {label(s)}
                    <div className="text-xs font-normal text-muted-foreground">+{s.height_ft} ft AGL</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...points.values()].map((p) => (
                <tr key={p.label} className="border-t">
                  <td className="p-2 font-medium">{p.label}</td>
                  <td className="p-2 text-right tabular-nums">{p.lat.toFixed(6)}&deg;</td>
                  <td className="p-2 text-right tabular-nums">{p.lon.toFixed(6)}&deg;</td>
                  <td className="p-2 text-right tabular-nums">{p.site_elev_ft}</td>
                  {structures.map((s, i) => {
                    const q = lookups[i].get(p.label);
                    return (
                      <td key={s.project_type} className="p-2 text-right tabular-nums whitespace-nowrap">
                        {q ? q.amsl_ft : p.site_elev_ft + s.height_ft}
                        <ResultDot exceeds={Boolean(q?.exceeds)} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {screened > points.size && (
          <p className="text-xs text-muted-foreground">
            Representative points shown; all boundary points were screened for each technology.
            A green dot is below the notice criteria, a red dot exceeds them.
          </p>
        )}
      </div>
    </>
  );
};

/** FAA Notice Criteria tab, laid out like the FAA and FCC tabs: summary, map, then the tables. */
const NoticeCriteriaTabContent: React.FC<{ notice: FaaNoticeCriteria; screenshot: string | null }> = ({ notice, screenshot }) => {
  const required = notice.verdict === 'required';
  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg space-y-3">
          {notice.analysis_summary.split(/\n\n/).map((para, i) => (
            <p key={i} className="text-sm leading-relaxed text-foreground">{para}</p>
          ))}
          <p className="text-xs text-muted-foreground italic">
            Source: {notice.source}
            {notice.run_at && <> &middot; screened {new Date(notice.run_at).toUTCString()}</>}
          </p>
        </div>
      </div>

      {notice.verdict !== 'unavailable' && notice.structures.length > 0 && (
        <div className={`border-l-4 p-4 rounded-lg ${required ? 'bg-red-50 border-red-600' : 'bg-green-50 border-green-600'}`}>
          <p className={`text-sm ${required ? 'text-red-800' : 'text-green-800'}`}>
            <strong className="font-semibold">{required ? 'Notice required: ' : 'No notice required: '}</strong>
            {notice.verdict_text ?? notice.structures[0]?.verdict}
          </p>
        </div>
      )}
      {notice.verdict === 'unavailable' && (
        <div className="bg-muted p-4 rounded-lg text-sm">{NOTICE_VERDICT_LABEL.unavailable}</div>
      )}

      {screenshot && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">FAA Notice Criteria Map</h4>
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img src={screenshot} alt="FAA Notice Criteria Map" className="w-full h-full object-contain" />
            </div>
          </div>
          <Legend tabId="faa-notice-criteria" />
        </div>
      )}

      {notice.structures.length > 0 && <NoticeStructureTables notice={notice} />}

      {notice.nearby_airports.length > 0 && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Airports within {notice.context_radius_nm ?? 10} NM</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="text-left p-2 min-w-[180px]">Facility</th>
                  <th className="text-left p-2">Type</th>
                  <th className="text-left p-2">Use</th>
                  <th className="text-right p-2">Longest Runway (ft)</th>
                  <th className="text-right p-2">Distance (mi)</th>
                  <th className="text-left p-2">Direction</th>
                </tr>
              </thead>
              <tbody>
                {notice.nearby_airports.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="p-2 min-w-[180px]">{a.name} ({a.id})</td>
                    <td className="p-2">{a.type}</td>
                    <td className="p-2">{a.use}</td>
                    <td className="p-2 text-right">{a.longest_runway_ft != null ? a.longest_runway_ft.toLocaleString() : '-'}</td>
                    <td className="p-2 text-right">{a.distance_mi.toFixed(2)}</td>
                    <td className="p-2">{a.direction}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {notice.energy_note && (
        <p className="text-xs text-muted-foreground italic">{notice.energy_note}</p>
      )}
    </div>
  );
};

const FCCTabContent: React.FC<{ data: FccTvStationsInfraApiData; screenshot: string | null }> = ({ data, screenshot }) => {
  const totalTowers = data?.total_towers ?? ((data?.total_tv_stations || 0) + (data?.total_fm_stations || 0) + (data?.total_am_stations || 0) + (data?.total_asr_towers || 0));
  const totalTv = data?.total_tv_stations || 0;
  const totalFm = data?.total_fm_stations || 0;
  const totalAm = data?.total_am_stations || 0;
  const totalAsr = data?.total_asr_towers || 0;
  const breakdown = describeCounts([
    [totalTv, 'TV station', 'TV stations'],
    [totalFm, 'FM station', 'FM stations'],
    [totalAm, 'AM station', 'AM stations'],
    [totalAsr, 'ASR tower', 'ASR towers'],
  ]);

  return (
    <div className="space-y-4">
      <div className="bg-muted p-4 rounded-lg">
        <div className="bg-muted p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground">
            {totalTowers > 0 ? (
              <>
                During the late development stage, it's essential to assess compliance with FCC requirements. There are <strong className="font-semibold">{totalTowers}</strong> communication towers present in a two-mile radius of the project site.
              </>
            ) : (
              <>
                During the late development stage, it's essential to assess compliance with FCC requirements. <strong>No</strong> communication towers were found within a two-mile radius of the project site.
              </>
            )}
          </p>
          {totalTowers > 0 && breakdown.length > 0 && (
            <p className="text-sm leading-relaxed text-foreground mt-3">
              These include {breakdown}.
            </p>
          )}
          <p className="text-sm leading-relaxed text-foreground mt-3">
            Additionally, during construction, precautions must be taken to avoid disrupting tower operations, which may involve coordination with the tower operators. Proper planning and mitigation strategies will be crucial to integrating the FCC towers into the overall development plan while ensuring uninterrupted functionality for both the towers and the structure.
          </p>
        </div>
      </div>

      {screenshot && (
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">FCC Stations Map</h4>
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              <img src={screenshot} alt="FCC Stations Map" className="w-full h-full object-contain" />
            </div>
          </div>
          <Legend tabId="fcc" />
        </div>
      )}

      {data?.tv_stations?.features?.length > 0 && (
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

      {data?.fm_stations?.features?.length > 0 && (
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

      {data?.am_stations?.features?.length > 0 && (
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

      {data?.asr_towers?.features?.length > 0 && (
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
