import React, { useEffect, useState } from "react";
import { ScrollableTabs } from './ScrollableTabs';
import { MeteorologyApiData, FemaNriApiData, FemaNriMetric } from "../types/reportSectionTypes";
import { useTabContext } from '../contexts/TabContext';

interface MeteorologicalAssessmentProps {
  data: MeteorologyApiData;
  femaNriData?: FemaNriApiData;
  locationName?: string | { county: string; state_code: string };
  screenshots?: Record<string, string>;
  auxiliaryData?: Record<string, any>;
}

export const MeteorologicalAssessment: React.FC<MeteorologicalAssessmentProps> = ({
  data,
  femaNriData: femaNriDataProp,
  locationName,
  screenshots = {},
  auxiliaryData,
}) => {
  // NRI data can come from direct prop OR from auxiliaryData (chunked flow)
  const femaNriData = femaNriDataProp || (auxiliaryData?.fema_nri_analysis as FemaNriApiData | undefined);
  const { setCurrentTab } = useTabContext();
  const { wind, temperature, precipitation, clearDays, seismicHazard, windZone } =
    data?.meteorologyData ?? {};
  const [activeTab, setActiveTab] = useState(windZone ? "wind-zone" : "wind");
  // Hybrids whose technologies fall in different Risk Categories get one map per category.
  const windMaps = windZone
    ? [
        { key: "wind-zone", category: windZone.risk_category },
        {
          key: "wind-zone-alt",
          category: (windZone.categories ?? [])
            .map((c: { risk_category?: string }) => c.risk_category)
            .find((c: string | undefined) => c && c !== windZone.risk_category),
        },
      ].filter((m) => m.category)
    : [];
  // Which wind map the live map shows; the screenshots below show both.
  const [windMap, setWindMap] = useState("wind-zone");

  // Keep the live map on this section's tab when the section opens.
  useEffect(() => {
    setCurrentTab(activeTab === "wind-zone" ? windMap : activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setCurrentTab(tab === "wind-zone" ? windMap : tab);
  };

  const handleWindMapChange = (key: string) => {
    setWindMap(key);
    setCurrentTab(key);
  };

  const tabs = [
    ...(windZone ? [{ id: "wind-zone", label: "Wind Hazard Zone" }] : []),
    { id: "wind", label: "Wind Analysis" },
    { id: "temperature", label: "Temperature" },
    { id: "precipitation", label: "Precipitation" },
    { id: "clear-days", label: "Clear Sunny Days" },
    { id: "seismic-hazard", label: "Seismic Hazard Zone" },
    { id: "national-risk-index", label: "National Risk Index" },
  ];

  return (
    <div className="space-y-4">
      <ScrollableTabs tabs={tabs} activeTab={activeTab} onTabChange={handleTabChange} />

      {activeTab === "wind-zone" && windZone && (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Wind Hazard Zone</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">{windZone.analysis_summary}</p>
              <p className="text-xs text-muted-foreground mt-2 italic">
                Data source: ASCE 7-22 basic wind speed maps by Risk Category
              </p>
            </div>
          </div>
          {windMaps.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Map shows:</span>
              {windMaps.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => handleWindMapChange(m.key)}
                  className={`px-3 py-1 rounded-md text-sm border ${
                    windMap === m.key ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"
                  }`}
                >
                  Risk Category {m.category}
                </button>
              ))}
            </div>
          )}
          {windMaps
            .filter((m) => screenshots[m.key])
            .map((m) => (
              <div key={m.key} className="bg-muted p-4 rounded-lg space-y-4">
                <h4 className="font-semibold">ASCE 7-22 Basic Wind Speed Map (Risk Category {m.category})</h4>
                <div className="relative w-full" style={{ paddingBottom: "56.25%" }}>
                  <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
                    <img src={screenshots[m.key]} alt={`ASCE 7-22 Basic Wind Speed Map (Risk Category ${m.category})`} className="w-full h-full object-contain" />
                  </div>
                </div>
              </div>
            ))}
          {windZone.table_data && windZone.table_data.length > 0 && (
            <div className="bg-muted p-4 rounded-lg space-y-4">
              <h4 className="font-semibold">Design Wind Speed by Risk Category</h4>
              <div className="bg-card p-6 rounded-lg border">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="text-left p-3 text-sm font-semibold text-foreground">Metric</th>
                        <th className="text-right p-3 text-sm font-semibold text-foreground">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {windZone.table_data.map((row, index) => (
                        <tr key={index} className="border-b border-border/50 hover:bg-muted/50">
                          <td className="p-3 text-sm text-foreground">{row.metric}</td>
                          <td className="p-3 text-sm text-right text-foreground font-medium">{row.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "wind" && (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Wind Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                {wind?.analysis_summary}
              </p>
              <p className="text-xs text-muted-foreground mt-2 italic">
                Data source:ERA5 reanalysis
              </p>
            </div>
          </div>
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Wind Patterns and Analysis</h4>
            <MeteoChart data={wind} type="wind" title="Wind Analysis" />
          </div>
        </div>
      )}

      {activeTab === "temperature" && (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Temperature Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                {temperature?.analysis_summary}
              </p>
            </div>
          </div>
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Temperature Patterns</h4>
            <MeteoChart data={temperature} type="temperature" title="Temperature Analysis" />
          </div>
        </div>
      )}

      {activeTab === "precipitation" && (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Precipitation Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                {precipitation?.analysis_summary}
              </p>
            </div>
          </div>
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Precipitation Patterns</h4>
            <MeteoChart data={precipitation} type="precipitation" title="Precipitation Analysis" />
          </div>
        </div>
      )}

      {activeTab === "clear-days" && (
        <div className="space-y-4">
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Clear Sunny Days Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                {clearDays?.analysis_summary}
              </p>
            </div>
          </div>
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Sunshine and Clear Sky Analysis</h4>
            <MeteoChart data={clearDays} type="clear-days" title="Clear Days Analysis" />
          </div>
        </div>
      )}

      {activeTab === "seismic-hazard" && (
        <div className="space-y-4">
          {seismicHazard ? (
            <>
              <div className="bg-muted p-4 rounded-lg space-y-4">
                <h3 className="text-lg font-semibold text-foreground">
                  Seismic Hazard Zone Analysis
                </h3>
                <div className="bg-muted/50 p-4 rounded-lg">
                  <p className="text-sm leading-relaxed text-foreground">
                    {seismicHazard.analysis_summary}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2 italic">
                    Data source: USGS Seismic Hazard Database
                  </p>
                </div>
              </div>
              {seismicHazard.table_data && seismicHazard.table_data.length > 0 && (
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h4 className="font-semibold">Seismic Hazard Data</h4>
                  <div className="bg-card p-6 rounded-lg border">
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="text-left p-3 text-sm font-semibold text-foreground">Metric</th>
                            <th className="text-right p-3 text-sm font-semibold text-foreground">Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {seismicHazard.table_data.map((row: any, index: number) => (
                            <tr key={index} className="border-b border-border/50 hover:bg-muted/50">
                              <td className="p-3 text-sm text-foreground">{row.metric}</td>
                              <td className="p-3 text-sm text-right text-foreground font-medium">
                                {row.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {activeTab === "national-risk-index" && (
        <UnifiedNriTabContent femaNriData={femaNriData} locationName={locationName} />
      )}
    </div>
  );
};

const MeteoChart = ({
  data,
  type,
}: {
  data: any;
  type: string;
  title: string;
}) => {
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  const renderWindChart = () => {
    const WindRose = () => {
      const size = 400;
      const center = size / 2;
      const maxRadius = center - 60;

      const directionToAngle = {
        N: 0, NNE: 22.5, NE: 45, ENE: 67.5,
        E: 90, ESE: 112.5, SE: 135, SSE: 157.5,
        S: 180, SSW: 202.5, SW: 225, WSW: 247.5,
        W: 270, WNW: 292.5, NW: 315, NNW: 337.5,
      };

      const maxSpeed = Math.max(...(data?.monthly_avg_speed || [0]));
      const speedScale = Math.max(maxSpeed, 20);
      const compassDirections = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
      const speedRings = [5, 10, 15, 20];

      return (
        <svg width={size} height={size} className="mx-auto">
          {speedRings.map((speed) => (
            <g key={speed}>
              <circle
                cx={center} cy={center}
                r={(speed / speedScale) * maxRadius}
                fill="none" stroke="#d1d5db" strokeWidth="1.5"
              />
              <text
                x={center + 5}
                y={center - (speed / speedScale) * maxRadius - 5}
                fontSize="11" fill="#000000" fontWeight="600" textAnchor="start"
              >
                {speed} mph
              </text>
            </g>
          ))}

          {compassDirections.map((dir) => {
            const angle = directionToAngle[dir as keyof typeof directionToAngle];
            const radian = ((angle - 90) * Math.PI) / 180;
            const x2 = center + maxRadius * Math.cos(radian);
            const y2 = center + maxRadius * Math.sin(radian);
            return (
              <line key={dir} x1={center} y1={center} x2={x2} y2={y2} stroke="#9ca3af" strokeWidth="1.5" />
            );
          })}

          {(() => {
            const monthData = (data?.predominant_direction || [])
              .map((direction: string, index: number) => {
                const angle = directionToAngle[direction as keyof typeof directionToAngle];
                if (angle === undefined) return null;
                const speed = data?.monthly_avg_speed?.[index] || 0;
                const radian = ((angle - 90) * Math.PI) / 180;
                const radius = (speed / speedScale) * maxRadius;
                const x = center + radius * Math.cos(radian);
                const y = center + radius * Math.sin(radian);
                return { index, x, y, direction, speed, angle, radian, month: months[index] };
              })
              .filter(Boolean);

            const labelsOverlap = (x1: number, y1: number, x2: number, y2: number, padding = 18) => {
              const textWidth = 20;
              const textHeight = 12;
              const left1 = x1 - textWidth / 2 - padding / 2;
              const right1 = x1 + textWidth / 2 + padding / 2;
              const top1 = y1 - textHeight / 2 - padding / 2;
              const bottom1 = y1 + textHeight / 2 + padding / 2;
              const left2 = x2 - textWidth / 2 - padding / 2;
              const right2 = x2 + textWidth / 2 + padding / 2;
              const top2 = y2 - textHeight / 2 - padding / 2;
              const bottom2 = y2 + textHeight / 2 + padding / 2;
              return !(right1 < left2 || left1 > right2 || bottom1 < top2 || top1 > bottom2);
            };

            const calculateLabelPositions = (items: any[]) => {
              const positionedItems: any[] = [];
              items.forEach((item) => {
                const offsets = [
                  { x: 0, y: -18 }, { x: 0, y: 22 }, { x: 20, y: -10 }, { x: 20, y: 10 },
                  { x: -20, y: -10 }, { x: -20, y: 10 }, { x: 25, y: 0 }, { x: -25, y: 0 },
                  { x: 14, y: -18 }, { x: 14, y: 22 }, { x: -14, y: -18 }, { x: -14, y: 22 },
                  { x: 0, y: -30 }, { x: 0, y: 34 }, { x: 30, y: -5 }, { x: 30, y: 5 },
                  { x: -30, y: -5 }, { x: -30, y: 5 },
                ];

                let labelX = item.x;
                let labelY = item.y - 18;
                let foundPosition = false;

                for (const offset of offsets) {
                  const testX = item.x + offset.x;
                  const testY = item.y + offset.y;
                  if (testX < 25 || testX > size - 25 || testY < 15 || testY > size - 15) continue;
                  const hasOverlap = positionedItems.some((existing) =>
                    labelsOverlap(testX, testY, existing.labelX, existing.labelY)
                  );
                  if (!hasOverlap) {
                    labelX = testX;
                    labelY = testY;
                    foundPosition = true;
                    break;
                  }
                }

                if (!foundPosition) {
                  for (let radius = 25; radius <= 50; radius += 5) {
                    for (let angle = 0; angle < 360; angle += 15) {
                      const radian = (angle * Math.PI) / 180;
                      const testX = item.x + radius * Math.cos(radian);
                      const testY = item.y + radius * Math.sin(radian);
                      if (testX < 25 || testX > size - 25 || testY < 15 || testY > size - 15) continue;
                      const hasOverlap = positionedItems.some((existing) =>
                        labelsOverlap(testX, testY, existing.labelX, existing.labelY)
                      );
                      if (!hasOverlap) { labelX = testX; labelY = testY; foundPosition = true; break; }
                    }
                    if (foundPosition) break;
                  }
                }

                positionedItems.push({ ...item, labelX, labelY });
              });
              return positionedItems;
            };

            const positionedData = calculateLabelPositions(monthData as any[]);

            const getMonthColor = (monthIndex: number) => {
              if (monthIndex >= 11 || monthIndex <= 1) return "#3b82f6";
              if (monthIndex >= 2 && monthIndex <= 4) return "#10b981";
              if (monthIndex >= 5 && monthIndex <= 7) return "#f59e0b";
              return "#ef4444";
            };

            return positionedData.map((item: any) => (
              <g key={item.index}>
                <circle cx={item.x} cy={item.y} r="6" fill={getMonthColor(item.index)} stroke="white" strokeWidth="2" />
                <text x={item.labelX} y={item.labelY} textAnchor="middle" fontSize="9" fontWeight="700" fill="#000000" stroke="#ffffff" strokeWidth="0.5" className="pointer-events-none">
                  {item.month}
                </text>
                {(Math.abs(item.labelX - item.x) > 12 || Math.abs(item.labelY - item.y) > 20) && (
                  <line x1={item.x} y1={item.y} x2={item.labelX} y2={item.labelY} stroke="#666666" strokeWidth="1" strokeDasharray="1,2" opacity="0.7" />
                )}
              </g>
            ));
          })()}

          {compassDirections.map((dir) => {
            const angle = directionToAngle[dir as keyof typeof directionToAngle];
            const radian = ((angle - 90) * Math.PI) / 180;
            const labelRadius = maxRadius + 25;
            const x = center + labelRadius * Math.cos(radian);
            const y = center + labelRadius * Math.sin(radian);
            return (
              <text key={dir} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize="16" fontWeight="800" fill="#000000">
                {dir}
              </text>
            );
          })}

          <circle cx={center} cy={center} r="3" fill="#000000" />
        </svg>
      );
    };

    return (
      <div className="bg-white p-6 rounded-lg border">
        <h4 className="text-lg font-semibold mb-4 text-black">Wind Rose - Monthly Direction & Speed Analysis</h4>
        <div className="flex flex-col items-center">
          <WindRose />
          <div className="mt-6 space-y-4">
            <div className="text-center text-sm font-bold text-black">Seasonal Legend</div>
            <div className="grid grid-cols-2 gap-3 max-w-lg mx-auto">
              <div className="flex items-center gap-2 bg-blue-50 px-3 py-2 rounded-lg border border-blue-200">
                <div className="w-5 h-5 bg-blue-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">Winter (Dec-Feb)</span>
              </div>
              <div className="flex items-center gap-2 bg-green-50 px-3 py-2 rounded-lg border border-green-200">
                <div className="w-5 h-5 bg-green-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">Spring (Mar-May)</span>
              </div>
              <div className="flex items-center gap-2 bg-orange-50 px-3 py-2 rounded-lg border border-orange-200">
                <div className="w-5 h-5 bg-orange-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">Summer (Jun-Aug)</span>
              </div>
              <div className="flex items-center gap-2 bg-red-50 px-3 py-2 rounded-lg border border-red-200">
                <div className="w-5 h-5 bg-red-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">Fall (Sep-Nov)</span>
              </div>
            </div>
            <div className="text-center text-sm text-black font-medium bg-gray-50 px-4 py-3 rounded-lg border max-w-2xl mx-auto">
              <strong>How to read:</strong> Each dot represents one month. Position shows wind direction, distance from center shows wind speed (mph). Colors indicate seasons.
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderTemperatureChart = () => {
    const allTemps = [...(data?.monthly_min_temp || []), ...(data?.monthly_max_temp || []), ...(data?.monthly_avg_temp || [])];
    const minTempVal = Math.min(...allTemps);
    const maxTempVal = Math.max(...allTemps);
    const tempRange = maxTempVal - minTempVal;
    const padding = Math.max(10, tempRange * 0.1);
    const chartMinTemp = minTempVal - padding;
    const chartMaxTemp = maxTempVal + padding;
    const chartRange = chartMaxTemp - chartMinTemp;

    return (
      <div className="bg-white p-4 rounded-lg border">
        <h4 className="text-sm font-semibold mb-3 text-black">Monthly Temperature Range (°F)</h4>
        <div className="space-y-3">
          {(data?.monthly_avg_temp || []).map((avgTemp: number, index: number) => {
            const minTemp = data?.monthly_min_temp?.[index] ?? 0;
            const maxTemp = data?.monthly_max_temp?.[index] ?? 0;
            const minPos = ((minTemp - chartMinTemp) / chartRange) * 100;
            const maxPos = ((maxTemp - chartMinTemp) / chartRange) * 100;
            const avgPos = ((avgTemp - chartMinTemp) / chartRange) * 100;
            const rangeWidth = maxPos - minPos;

            return (
              <div key={index} className="flex items-center gap-3">
                <span className="w-10 text-xs text-black font-medium flex-shrink-0">{months[index]}</span>
                <div className="flex-1 relative h-8">
                  <div className="absolute inset-0 bg-gray-200 rounded-full" />
                  <div
                    className="absolute bg-blue-200 rounded-full h-8 border border-blue-300"
                    style={{ left: `${Math.max(0, Math.min(minPos, 95))}%`, width: `${Math.max(2, Math.min(rangeWidth, 100 - Math.max(0, minPos)))}%` }}
                  />
                  <div
                    className="absolute bg-red-600 rounded-full h-8 w-1 border border-red-800"
                    style={{ left: `${Math.max(0, Math.min(avgPos, 99))}%` }}
                  />
                </div>
                <div className="text-xs text-black font-medium flex-shrink-0 w-32 text-right">
                  <span className="text-blue-600">{minTemp}°</span>
                  <span className="text-gray-500 mx-1">-</span>
                  <span className="text-red-600">{maxTemp}°</span>
                  <br />
                  <span className="text-gray-600 text-[10px]">(avg: {avgTemp}°)</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex justify-between text-xs text-gray-500 border-t pt-2">
          <span>{Math.round(chartMinTemp)}°F</span>
          <span>{Math.round(chartMaxTemp)}°F</span>
        </div>
        <div className="mt-3 flex items-center justify-center gap-4 text-xs">
          <div className="flex items-center gap-1">
            <div className="w-4 h-2 bg-blue-200 border border-blue-300 rounded"></div>
            <span className="text-black">Temperature Range</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-1 h-4 bg-red-600 border border-red-800 rounded"></div>
            <span className="text-black">Average</span>
          </div>
        </div>
      </div>
    );
  };

  const renderPrecipitationChart = () => {
    const maxRainfall = Math.max(...(data?.monthly_rainfall || [0]));
    const maxRainyDays = Math.max(...(data?.monthly_rainy_days || [0]));
    const rainfallScale = Math.max(maxRainfall, 6);
    const rainyDaysScale = Math.max(maxRainyDays, 20);

    return (
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-lg border">
          <h4 className="text-sm font-semibold mb-3 text-black">Monthly Rainfall (inches)</h4>
          <div className="space-y-2">
            {(data?.monthly_rainfall || []).map((rainfall: number, index: number) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-8 text-xs text-black font-medium">{months[index]}</span>
                <div className="flex-1 bg-gray-200 rounded-full h-4 relative overflow-hidden">
                  <div className="bg-blue-400 h-4 rounded-full" style={{ width: `${Math.min((rainfall / rainfallScale) * 100, 100)}%` }} />
                  <span className="absolute right-1 top-0 text-xs leading-4 text-black font-medium bg-white/80 px-1 rounded">{rainfall}"</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white p-4 rounded-lg border">
          <h4 className="text-sm font-semibold mb-3 text-black">Rainy Days per Month</h4>
          <div className="space-y-2">
            {(data?.monthly_rainy_days || []).map((days: number, index: number) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-8 text-xs text-black font-medium">{months[index]}</span>
                <div className="flex-1 bg-gray-200 rounded-full h-4 relative overflow-hidden">
                  <div className="bg-gray-500 h-4 rounded-full" style={{ width: `${Math.min((days / rainyDaysScale) * 100, 100)}%` }} />
                  <span className="absolute right-1 top-0 text-xs leading-4 text-black font-medium bg-white/80 px-1 rounded">{days} days</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderClearDaysChart = () => (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-lg border">
        <h4 className="text-sm font-semibold mb-3 text-black">Clear Sunny Days per Month</h4>
        <div className="space-y-2">
          {(data?.monthly_clear_days || []).map((days: number, index: number) => (
            <div key={index} className="flex items-center gap-2">
              <span className="w-8 text-xs text-black font-medium">{months[index]}</span>
              <div className="flex-1 bg-gray-200 rounded-full h-4 relative">
                <div className="bg-yellow-400 h-4 rounded-full" style={{ width: `${(days / 31) * 100}%` }} />
                <span className="absolute right-2 top-0 text-xs leading-4 text-black font-medium">{days} days</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white p-4 rounded-lg border text-center">
        <h4 className="text-sm font-semibold mb-2 text-black">Annual Sunshine Hours</h4>
        <div className="text-3xl font-bold text-black">{data?.annual_sunshine_hours}</div>
        <div className="text-sm text-black">hours per year</div>
      </div>
    </div>
  );

  switch (type) {
    case "wind":
      return renderWindChart();
    case "temperature":
      return renderTemperatureChart();
    case "precipitation":
      return renderPrecipitationChart();
    case "clear-days":
      return renderClearDaysChart();
    default:
      return <div>Chart type not supported</div>;
  }
};

const UnifiedNriTabContent: React.FC<{
  femaNriData?: FemaNriApiData;
  locationName?: string | { county: string; state_code: string };
}> = ({ femaNriData, locationName }) => {
  const parseLocation = (loc?: string | { county: string; state_code: string }): { county: string; state: string } => {
    if (!loc) return { county: '', state: '' };
    if (typeof loc === 'object' && loc !== null) {
      return { county: loc.county || '', state: loc.state_code || '' };
    }
    const parts = loc.split(',').map(s => s.trim());
    if (parts.length >= 2) {
      const county = parts[0].replace(' County', '').trim();
      const state = parts[1].trim();
      return { county, state };
    }
    return { county: '', state: '' };
  };

  const locationStr = typeof locationName === 'string' ? locationName : locationName ? `${locationName.county} County, ${locationName.state_code}` : '';
  const { county, state } = parseLocation(locationName);
  const locationText = county && state ? `${county} County, ${state}` : locationStr || 'this location';

  if (!femaNriData) {
    return null;
  }

  const formatRating = (rating: string | null): string => {
    if (!rating) return "N/A";
    return rating.replace(/_/g, ' ').split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ');
  };

  const formatScore = (score: number | null) => {
    if (score === null) return "N/A";
    return score.toFixed(2);
  };

  const formatPercentile = (percentile: number | null) => {
    if (percentile === null) return "N/A";
    return `${percentile.toFixed(1)}%`;
  };

  const generateSummary = (): string => {
    const nri = femaNriData.national_risk_index;
    const eal = femaNriData.expected_annual_loss;
    const sv = femaNriData.social_vulnerability;
    const cr = femaNriData.community_resilience;

    const nriRating = formatRating(nri.rating);
    const ealRating = formatRating(eal.rating);
    const svRating = formatRating(sv.rating);
    const crRating = formatRating(cr.rating);

    let summary = `The National Risk Index assessment for ${locationText} provides a comprehensive evaluation of natural hazard risks and community resilience. `;
    if (nri.rating) summary += `The overall Risk Index rating is "${nriRating}" when compared to the rest of the U.S. `;
    if (eal.rating) summary += `Expected Annual Loss due to natural hazards is rated as "${ealRating}". `;
    if (sv.rating && cr.rating) summary += `Social Vulnerability is rated as "${svRating}" while Community Resilience is rated as "${crRating}". `;

    const highRiskHazards: string[] = [];
    Object.entries(femaNriData.hazard_types).forEach(([key, value]) => {
      if (value.rating) {
        const ratingLower = value.rating.toLowerCase();
        const hazardName = key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        if (ratingLower.includes('high') || ratingLower.includes('very high')) {
          highRiskHazards.push(hazardName);
        }
      }
    });

    if (highRiskHazards.length > 0) {
      summary += `Notable high-risk hazards include ${highRiskHazards.slice(0, 3).join(', ')}${highRiskHazards.length > 3 ? ', and others' : ''}. `;
    }

    if (nri.rating) {
      const ratingLower = nri.rating.toLowerCase();
      if (ratingLower.includes('high') || ratingLower.includes('very high')) {
        summary += `These risk factors should be carefully considered in infrastructure planning and operational resilience strategies.`;
      } else if (ratingLower.includes('moderate')) {
        summary += `While risks are moderate, appropriate mitigation measures should be incorporated into project planning.`;
      } else {
        summary += `The area demonstrates relatively favorable risk characteristics for infrastructure development.`;
      }
    }

    return summary;
  };

  const MetricCard: React.FC<{ title: string; data: FemaNriMetric }> = ({ title, data: metricData }) => (
    <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
      <div className="text-sm font-medium text-foreground mb-3">{title}</div>
      <div className="space-y-3">
        <div>
          <div className="text-xs text-muted-foreground mb-1">Score</div>
          <div className="text-2xl font-bold text-primary">{formatScore(metricData.score)}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground mb-1">Rating</div>
          <div className="inline-block px-3 py-1 rounded-full text-sm font-semibold border text-primary">
            {formatRating(metricData.rating)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground mb-1">State Percentile</div>
          <div className="text-xl font-bold text-primary">{formatPercentile(metricData.state_percentile)}</div>
        </div>
      </div>
    </div>
  );

  const hazardTypeLabels: Record<string, string> = {
    avalanche: 'Avalanche', coastal_flooding: 'Coastal Flooding', tsunami: 'Tsunami',
    volcanic_activity: 'Volcanic Activity', cold_wave: 'Cold Wave', drought: 'Drought',
    earthquake: 'Earthquake', hail: 'Hail', heat_wave: 'Heat Wave', hurricane: 'Hurricane',
    ice_storm: 'Ice Storm', landslide: 'Landslide', lightning: 'Lightning',
    riverine_flooding: 'Riverine Flooding', strong_wind: 'Strong Wind', tornado: 'Tornado',
    wildfire: 'Wildfire', winter_weather: 'Winter Weather',
  };

  const hazardTableData = Object.entries(femaNriData.hazard_types)
    .map(([key, value]) => ({ hazard: hazardTypeLabels[key] || key, score: value.score, rating: value.rating }))
    .filter(item => item.rating !== null || item.score !== null)
    .sort((a, b) => {
      const ratingPriority = (rating: string | null) => {
        if (!rating) return 0;
        const r = rating.toLowerCase();
        if (r.includes('very high')) return 5;
        if (r.includes('high') || r.includes('relatively high')) return 4;
        if (r.includes('moderate') || r.includes('relatively moderate')) return 3;
        if (r.includes('low') || r.includes('relatively low')) return 2;
        if (r.includes('very low')) return 1;
        return 0;
      };
      return ratingPriority(b.rating) - ratingPriority(a.rating);
    });

  return (
    <div className="space-y-6">
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">National Risk Index</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground mb-4">{generateSummary()}</p>
          <p className="text-xs text-muted-foreground mt-2 italic">Data source: FEMA National Risk Index</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="National Risk Index" data={femaNriData.national_risk_index} />
        <MetricCard title="Expected Annual Loss" data={femaNriData.expected_annual_loss} />
        <MetricCard title="Social Vulnerability" data={femaNriData.social_vulnerability} />
        <MetricCard title="Community Resilience" data={femaNriData.community_resilience} />
      </div>

      {hazardTableData.length > 0 && (
        <div className="bg-card p-6 rounded-lg border">
          <h4 className="font-semibold text-lg mb-4 text-foreground">Hazard Type Risk Index</h4>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left p-3 text-sm font-semibold text-foreground">Hazard Type</th>
                  <th className="text-right p-3 text-sm font-semibold text-foreground">Score</th>
                  <th className="text-center p-3 text-sm font-semibold text-foreground">Rating</th>
                </tr>
              </thead>
              <tbody>
                {hazardTableData.map((item, index) => (
                  <tr key={index} className="border-b border-border/50 hover:bg-muted/50">
                    <td className="p-3 text-sm text-foreground">{item.hazard}</td>
                    <td className="p-3 text-sm text-right text-foreground">
                      {item.score !== null && item.score !== undefined ? formatScore(item.score) : 'N/A'}
                    </td>
                    <td className="p-3 text-sm text-center">
                      {item.rating ? (
                        <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold border text-primary">
                          {formatRating(item.rating)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">N/A</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-muted/50 p-4 rounded-lg border border-border">
        <h4 className="font-semibold text-sm mb-2 text-foreground">Understanding the Metrics</h4>
        <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
          <li><strong>Score:</strong> Composite score calculated from multiple hazard indicators</li>
          <li><strong>Rating:</strong> Categorical assessment (Very Low, Low, Moderate, High, Very High)</li>
          <li><strong>State Percentile:</strong> Position relative to all counties in the state (0-100)</li>
          <li><strong>Hazard Type Risk Index:</strong> Individual risk assessment for specific natural hazards</li>
        </ul>
      </div>
    </div>
  );
};
