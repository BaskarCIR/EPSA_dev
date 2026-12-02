import React, { useState, useRef } from "react";
import { ShimmerEffect } from "../components/shimmer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useReportStore } from '../../../stores/reportStore';
import { MeteorologyApiData, FemaNriApiData, FemaNriMetric } from "../types/reportSectionTypes";
import { ArrowLeft, ArrowRight } from "lucide-react";

export const MeteorologicalAssessment: React.FC = () => {
  const sections = useReportStore((state) => state.reportData.sections);
  const locationName = useReportStore((state) => state.reportData.metadata.locationName);
  const tabsScrollRef = useRef<HTMLDivElement>(null);
  const [selectedMeteoTab, setSelectedMeteoTab] = useState("wind");
  
  // Get meteorology data from store
  const sectionData = sections['meteorology_assessment'];
  const meteorologyData = sectionData?.data as MeteorologyApiData;
  
  // Get FEMA NRI data from store (for datacenter projects)
  const femaNriSectionData = sections['fema_nri_analysis'];
  const femaNriData = femaNriSectionData?.data as FemaNriApiData;
  
  if (!meteorologyData?.meteorologyData) {
    return <ShimmerEffect />;
  }

  const handleTabChange = (value: string) => {
    setSelectedMeteoTab(value);
    // Scroll the selected tab into view
    setTimeout(() => {
      const activeTab = tabsScrollRef.current?.querySelector(`[data-state="active"]`) as HTMLElement;
      if (activeTab && tabsScrollRef.current) {
        const containerRect = tabsScrollRef.current.getBoundingClientRect();
        const tabRect = activeTab.getBoundingClientRect();
        const scrollLeft = tabsScrollRef.current.scrollLeft;
        const tabLeft = tabRect.left - containerRect.left + scrollLeft;
        const tabRight = tabLeft + tabRect.width;
        const containerWidth = tabsScrollRef.current.clientWidth;
        const currentScrollLeft = scrollLeft;
        const currentScrollRight = currentScrollLeft + containerWidth;

        if (tabLeft < currentScrollLeft) {
          // Tab is to the left, scroll to show it
          tabsScrollRef.current.scrollTo({ left: tabLeft - 20, behavior: 'smooth' });
        } else if (tabRight > currentScrollRight) {
          // Tab is to the right, scroll to show it
          tabsScrollRef.current.scrollTo({ left: tabRight - containerWidth + 20, behavior: 'smooth' });
        }
      }
    }, 100);
  };
  
  const meteoInner = meteorologyData?.meteorologyData ?? {} as any;
  const { wind, temperature, precipitation, clearDays, seismicHazard } = meteoInner;

  return (
    <div className="space-y-4">
      <Tabs
        value={selectedMeteoTab}
        onValueChange={(value) => {
          setSelectedMeteoTab(value);
          handleTabChange(value);
        }}
        className="w-full"
      >
        <div className="relative">
          <button
            type="button"
            aria-label="Scroll tabs left"
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-background/90 border shadow-sm hover:bg-background hidden md:inline-flex items-center justify-center"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' })}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="w-full overflow-hidden">
            <div
              ref={tabsScrollRef}
              className="w-full overflow-x-auto whitespace-nowrap pb-3 -mb-3 px-8 md:px-10 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
            >
              <TabsList className="inline-flex w-fit min-w-full md:min-w-0">
                <TabsTrigger value="wind">Wind Analysis</TabsTrigger>
                <TabsTrigger value="temperature">Temperature</TabsTrigger>
                <TabsTrigger value="precipitation">Precipitation</TabsTrigger>
                <TabsTrigger value="clear-days">Clear Sunny Days</TabsTrigger>
                <TabsTrigger value="seismic-hazard">Seismic Hazard Zone</TabsTrigger>
                <TabsTrigger value="national-risk-index">National Risk Index</TabsTrigger>
              </TabsList>
            </div>
          </div>
          <button
            type="button"
            aria-label="Scroll tabs right"
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-1.5 rounded-full bg-background/90 border shadow-sm hover:bg-background hidden md:inline-flex items-center justify-center"
            onClick={() => tabsScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <TabsContent value="wind" className="mt-4">
          <div className="space-y-4">
              <>
                {/* Wind Analysis Header */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Wind Analysis
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg">
                    <p className="text-sm leading-relaxed text-foreground">
                      {wind?.analysis_summary ?? 'No wind analysis data available.'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-2 italic">
                      Data source:ERA5 reanalysis
                    </p>
                  </div>
                </div>

                {/* Wind Charts */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h4 className="font-semibold">Wind Patterns and Analysis</h4>
                  <MeteoChart
                    data={wind}
                    type="wind"
                    title="Wind Analysis"
                  />
                </div>
              </>
          </div>
        </TabsContent>

        <TabsContent value="temperature" className="mt-4">
          <div className="space-y-4">
              <>
                {/* Temperature Analysis Header */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Temperature Analysis
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg">
                    <p className="text-sm leading-relaxed text-foreground">
                      {temperature?.analysis_summary ?? 'No temperature data available.'}
                    </p>
                  </div>
                </div>

                {/* Temperature Charts */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h4 className="font-semibold">Temperature Patterns</h4>
                  <MeteoChart
                    data={temperature}
                    type="temperature"
                    title="Temperature Analysis"
                  />
                </div>
              </>
          </div>
        </TabsContent>

        <TabsContent value="precipitation" className="mt-4">
          <div className="space-y-4">
              <>
                {/* Precipitation Analysis Header */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Precipitation Analysis
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg">
                    <p className="text-sm leading-relaxed text-foreground">
                      {precipitation?.analysis_summary ?? 'No precipitation data available.'}
                    </p>
                  </div>
                </div>

                {/* Precipitation Charts */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h4 className="font-semibold">Precipitation Patterns</h4>
                  <MeteoChart
                    data={precipitation}
                    type="precipitation"
                    title="Precipitation Analysis"
                  />
                </div>
              </>
          </div>
        </TabsContent>

        <TabsContent value="clear-days" className="mt-4">
          <div className="space-y-4">
              <>
                {/* Clear Days Analysis Header */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Clear Sunny Days Analysis
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg">
                    <p className="text-sm leading-relaxed text-foreground">
                      {clearDays?.analysis_summary ?? 'No clear days data available.'}
                    </p>
                  </div>
                </div>

                {/* Clear Days Charts */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h4 className="font-semibold">
                    Sunshine and Clear Sky Analysis
                  </h4>
                  <MeteoChart
                    data={clearDays}
                    type="clear-days"
                    title="Clear Days Analysis"
                  />
                </div>
              </>
          </div>
        </TabsContent>

        <TabsContent value="seismic-hazard" className="mt-4">
          <div className="space-y-4">
            {seismicHazard ? (
              <>
                {/* Seismic Hazard Analysis Header */}
                <div className="bg-muted p-4 rounded-lg space-y-4">
                  <h3 className="text-lg font-semibold text-foreground">
                    Seismic Hazard Zone Analysis
                  </h3>
                  <div className="bg-muted/50 p-4 rounded-lg">
                    <p className="text-sm leading-relaxed text-foreground">
                      {seismicHazard?.analysis_summary ?? 'No seismic hazard data available.'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-2 italic">
                      Data source: USGS Seismic Hazard Database
                    </p>
                  </div>
                </div>

                {/* Seismic Hazard Table */}
                {seismicHazard?.table_data && seismicHazard.table_data.length > 0 && (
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
                            {seismicHazard.table_data.map((row, index) => (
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
            ) : (
              <div className="bg-muted p-4 rounded-lg space-y-4">
                <h3 className="text-lg font-semibold text-foreground">
                  Seismic Hazard Zone Analysis
                </h3>
                <div className="bg-muted/50 p-4 rounded-lg">
                  <p className="text-sm text-muted-foreground">
                    No seismic hazard data available for this location.
                  </p>
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* FEMA NRI Tab - For all project types */}
        <TabsContent value="national-risk-index" className="mt-4">
          <UnifiedNriTabContent
            femaNriData={femaNriData}
            locationName={locationName}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
};

// Meteorology chart component
const MeteoChart = ({
  data,
  type,
}: {
  data: any;
  type: string;
  title: string;
}) => {
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  const renderWindChart = () => {
    // Wind Rose component that plots each month's direction and speed
    const WindRose = () => {
      const size = 400;
      const center = size / 2;
      const maxRadius = center - 60;

      // Direction mappings
      const directionToAngle = {
        N: 0,
        NNE: 22.5,
        NE: 45,
        ENE: 67.5,
        E: 90,
        ESE: 112.5,
        SE: 135,
        SSE: 157.5,
        S: 180,
        SSW: 202.5,
        SW: 225,
        WSW: 247.5,
        W: 270,
        WNW: 292.5,
        NW: 315,
        NNW: 337.5,
      };

      const avgSpeedArr = data?.monthly_avg_speed ?? [];
      const maxSpeed = avgSpeedArr.length > 0 ? Math.max(...avgSpeedArr) : 0;
      const speedScale = Math.max(maxSpeed, 20); // Minimum scale of 20 mph

      // Generate compass directions
      const compassDirections = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

      // Speed rings (concentric circles with labels)
      const speedRings = [5, 10, 15, 20];

      return (
        <svg width={size} height={size} className="mx-auto">
          {/* Speed rings */}
          {speedRings.map((speed) => (
            <g key={speed}>
              <circle
                cx={center}
                cy={center}
                r={(speed / speedScale) * maxRadius}
                fill="none"
                stroke="#d1d5db"
                strokeWidth="1.5"
              />
              {/* Speed labels */}
              <text
                x={center + 5}
                y={center - (speed / speedScale) * maxRadius - 5}
                fontSize="11"
                fill="#000000"
                fontWeight="600"
                textAnchor="start"
              >
                {speed} mph
              </text>
            </g>
          ))}

          {/* Grid lines for major directions */}
          {compassDirections.map((dir) => {
            const angle =
              directionToAngle[dir as keyof typeof directionToAngle];
            const radian = ((angle - 90) * Math.PI) / 180;
            const x2 = center + maxRadius * Math.cos(radian);
            const y2 = center + maxRadius * Math.sin(radian);

            return (
              <line
                key={dir}
                x1={center}
                y1={center}
                x2={x2}
                y2={y2}
                stroke="#9ca3af"
                strokeWidth="1.5"
              />
            );
          })}

          {/* Plot each month's wind data */}
          {(() => {
            // First pass: calculate all data point positions
            const monthData = (data?.predominant_direction ?? [])
              .map((direction: string, index: number) => {
                const angle =
                  directionToAngle[direction as keyof typeof directionToAngle];
                if (angle === undefined) return null;

                const speed = (data?.monthly_avg_speed ?? [])[index] ?? 0;
                const radian = ((angle - 90) * Math.PI) / 180;
                const radius = (speed / speedScale) * maxRadius;
                const x = center + radius * Math.cos(radian);
                const y = center + radius * Math.sin(radian);

                return {
                  index,
                  x,
                  y,
                  direction,
                  speed,
                  angle,
                  radian,
                  month: months[index],
                };
              })
              .filter(Boolean);

            // Function to check if two rectangular label areas would overlap
            const labelsOverlap = (
              x1: number,
              y1: number,
              x2: number,
              y2: number,
              padding = 18
            ) => {
              // Approximate text dimensions (width: ~20px, height: ~12px for 10px font)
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

              return !(
                right1 < left2 ||
                left1 > right2 ||
                bottom1 < top2 ||
                top1 > bottom2
              );
            };

            // Calculate label positions with more comprehensive overlap detection
            const calculateLabelPositions = (data: any[]) => {
              const positionedItems: any[] = [];

              data.forEach((item) => {
                // Extended offset options with more granular positions
                const offsets = [
                  { x: 0, y: -18 }, // Above
                  { x: 0, y: 22 }, // Below
                  { x: 20, y: -10 }, // Upper right
                  { x: 20, y: 10 }, // Lower right
                  { x: -20, y: -10 }, // Upper left
                  { x: -20, y: 10 }, // Lower left
                  { x: 25, y: 0 }, // Right
                  { x: -25, y: 0 }, // Left
                  { x: 14, y: -18 }, // Far upper right
                  { x: 14, y: 22 }, // Far lower right
                  { x: -14, y: -18 }, // Far upper left
                  { x: -14, y: 22 }, // Far lower left
                  { x: 0, y: -30 }, // Far above
                  { x: 0, y: 34 }, // Far below
                  { x: 30, y: -5 }, // Far right upper
                  { x: 30, y: 5 }, // Far right lower
                  { x: -30, y: -5 }, // Far left upper
                  { x: -30, y: 5 }, // Far left lower
                ];

                let labelX = item.x;
                let labelY = item.y - 18; // Default position
                let foundPosition = false;

                // Try each offset position
                for (const offset of offsets) {
                  const testX = item.x + offset.x;
                  const testY = item.y + offset.y;

                  // Check bounds (keep labels within SVG area)
                  if (
                    testX < 25 ||
                    testX > size - 25 ||
                    testY < 15 ||
                    testY > size - 15
                  ) {
                    continue;
                  }

                  // Check if this position overlaps with any existing labels
                  const hasOverlap = positionedItems.some((existingItem) =>
                    labelsOverlap(
                      testX,
                      testY,
                      existingItem.labelX,
                      existingItem.labelY
                    )
                  );

                  if (!hasOverlap) {
                    labelX = testX;
                    labelY = testY;
                    foundPosition = true;
                    break;
                  }
                }

                // If no position found, use a radial placement strategy
                if (!foundPosition) {
                  for (let radius = 25; radius <= 50; radius += 5) {
                    for (let angle = 0; angle < 360; angle += 15) {
                      const radian = (angle * Math.PI) / 180;
                      const testX = item.x + radius * Math.cos(radian);
                      const testY = item.y + radius * Math.sin(radian);

                      // Check bounds
                      if (
                        testX < 25 ||
                        testX > size - 25 ||
                        testY < 15 ||
                        testY > size - 15
                      ) {
                        continue;
                      }

                      const hasOverlap = positionedItems.some((existingItem) =>
                        labelsOverlap(
                          testX,
                          testY,
                          existingItem.labelX,
                          existingItem.labelY
                        )
                      );

                      if (!hasOverlap) {
                        labelX = testX;
                        labelY = testY;
                        foundPosition = true;
                        break;
                      }
                    }
                    if (foundPosition) break;
                  }
                }

                const positionedItem = { ...item, labelX, labelY };
                positionedItems.push(positionedItem);
              });

              return positionedItems;
            };

            const positionedData = calculateLabelPositions(monthData as any[]);

            // Color based on month (seasonal)
            const getMonthColor = (monthIndex: number) => {
              if (monthIndex >= 11 || monthIndex <= 1) return "#3b82f6"; // Winter - Blue
              if (monthIndex >= 2 && monthIndex <= 4) return "#10b981"; // Spring - Green
              if (monthIndex >= 5 && monthIndex <= 7) return "#f59e0b"; // Summer - Orange
              return "#ef4444"; // Fall - Red
            };

            return positionedData.map((item: any) => (
              <g key={item.index}>
                {/* Data point */}
                <circle
                  cx={item.x}
                  cy={item.y}
                  r="6"
                  fill={getMonthColor(item.index)}
                  stroke="white"
                  strokeWidth="2"
                />
                {/* Month label with intelligent positioning */}
                <text
                  x={item.labelX}
                  y={item.labelY}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#000000"
                  stroke="#ffffff"
                  strokeWidth="0.5"
                  className="pointer-events-none"
                >
                  {item.month}
                </text>
                {/* Connecting line from point to label when significantly offset */}
                {(Math.abs(item.labelX - item.x) > 12 ||
                  Math.abs(item.labelY - item.y) > 20) && (
                  <line
                    x1={item.x}
                    y1={item.y}
                    x2={item.labelX}
                    y2={item.labelY}
                    stroke="#666666"
                    strokeWidth="1"
                    strokeDasharray="1,2"
                    opacity="0.7"
                  />
                )}
              </g>
            ));
          })()}

          {/* Direction labels */}
          {compassDirections.map((dir) => {
            const angle =
              directionToAngle[dir as keyof typeof directionToAngle];
            const radian = ((angle - 90) * Math.PI) / 180;
            const labelRadius = maxRadius + 25;
            const x = center + labelRadius * Math.cos(radian);
            const y = center + labelRadius * Math.sin(radian);

            return (
              <text
                key={dir}
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="16"
                fontWeight="800"
                fill="#000000"
              >
                {dir}
              </text>
            );
          })}

          {/* Center point */}
          <circle cx={center} cy={center} r="3" fill="#000000" />
        </svg>
      );
    };

    return (
      <div className="bg-white p-6 rounded-lg border">
        <h4 className="text-lg font-semibold mb-4 text-black">
          Wind Rose - Monthly Direction & Speed Analysis
        </h4>
        <div className="flex flex-col items-center">
          <WindRose />
          <div className="mt-6 space-y-4">
            <div className="text-center text-sm font-bold text-black">
              Seasonal Legend
            </div>
            <div className="grid grid-cols-2 gap-3 max-w-lg mx-auto">
              <div className="flex items-center gap-2 bg-blue-50 px-3 py-2 rounded-lg border border-blue-200">
                <div className="w-5 h-5 bg-blue-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">
                  Winter (Dec-Feb)
                </span>
              </div>
              <div className="flex items-center gap-2 bg-green-50 px-3 py-2 rounded-lg border border-green-200">
                <div className="w-5 h-5 bg-green-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">
                  Spring (Mar-May)
                </span>
              </div>
              <div className="flex items-center gap-2 bg-orange-50 px-3 py-2 rounded-lg border border-orange-200">
                <div className="w-5 h-5 bg-orange-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">
                  Summer (Jun-Aug)
                </span>
              </div>
              <div className="flex items-center gap-2 bg-red-50 px-3 py-2 rounded-lg border border-red-200">
                <div className="w-5 h-5 bg-red-500 rounded-full border-2 border-white shadow-sm"></div>
                <span className="font-semibold text-black text-sm">
                  Fall (Sep-Nov)
                </span>
              </div>
            </div>
            <div className="text-center text-sm text-black font-medium bg-gray-50 px-4 py-3 rounded-lg border max-w-2xl mx-auto">
              <strong>How to read:</strong> Each dot represents one month.
              Position shows wind direction, distance from center shows wind
              speed (mph). Colors indicate seasons.
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderTemperatureChart = () => {
    const minTempArr = data?.monthly_min_temp ?? [];
    const maxTempArr = data?.monthly_max_temp ?? [];
    const avgTempArr = data?.monthly_avg_temp ?? [];
    const allTemps = [...minTempArr, ...maxTempArr, ...avgTempArr];
    if (allTemps.length === 0) return <div className="text-sm text-muted-foreground p-4">No temperature data available.</div>;
    const minTemp = Math.min(...allTemps);
    const maxTemp = Math.max(...allTemps);

    // Add padding to the range (10°F on each side)
    const tempRange = maxTemp - minTemp;
    const padding = Math.max(10, tempRange * 0.1); // At least 10°F padding or 10% of range
    const chartMinTemp = minTemp - padding;
    const chartMaxTemp = maxTemp + padding;
    const chartRange = chartMaxTemp - chartMinTemp;

    return (
      <div className="bg-white p-4 rounded-lg border">
        <h4 className="text-sm font-semibold mb-3 text-black">
          Monthly Temperature Range (°F)
        </h4>
        <div className="space-y-3">
          {avgTempArr.map((avgTemp: number, index: number) => {
            const minTemp = minTempArr[index] ?? 0;
            const maxTemp = maxTempArr[index] ?? 0;

            // Calculate positions as percentages
            const minPos = ((minTemp - chartMinTemp) / chartRange) * 100;
            const maxPos = ((maxTemp - chartMinTemp) / chartRange) * 100;
            const avgPos = ((avgTemp - chartMinTemp) / chartRange) * 100;
            const rangeWidth = maxPos - minPos;

            return (
              <div key={index} className="flex items-center gap-3">
                <span className="w-10 text-xs text-black font-medium flex-shrink-0">
                  {months[index]}
                </span>
                <div className="flex-1 relative h-8">
                  {/* Background bar */}
                  <div className="absolute inset-0 bg-gray-200 rounded-full" />

                  {/* Temperature range bar */}
                  <div
                    className="absolute bg-blue-200 rounded-full h-8 border border-blue-300"
                    style={{
                      left: `${Math.max(0, Math.min(minPos, 95))}%`,
                      width: `${Math.max(
                        2,
                        Math.min(rangeWidth, 100 - Math.max(0, minPos))
                      )}%`,
                    }}
                  />

                  {/* Average temperature marker */}
                  <div
                    className="absolute bg-red-600 rounded-full h-8 w-1 border border-red-800"
                    style={{ left: `${Math.max(0, Math.min(avgPos, 99))}%` }}
                  />
                </div>

                {/* Temperature values - positioned outside the bar to avoid overlap */}
                <div className="text-xs text-black font-medium flex-shrink-0 w-32 text-right">
                  <span className="text-blue-600">{minTemp}°</span>
                  <span className="text-gray-500 mx-1">-</span>
                  <span className="text-red-600">{maxTemp}°</span>
                  <br />
                  <span className="text-gray-600 text-[10px]">
                    (avg: {avgTemp}°)
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Temperature scale reference */}
        <div className="mt-4 flex justify-between text-xs text-gray-500 border-t pt-2">
          <span>{Math.round(chartMinTemp)}°F</span>
          <span>{Math.round(chartMaxTemp)}°F</span>
        </div>

        {/* Legend */}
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
    const rainfallArr = data?.monthly_rainfall ?? [];
    const rainyDaysArr = data?.monthly_rainy_days ?? [];
    if (rainfallArr.length === 0) return <div className="text-sm text-muted-foreground p-4">No precipitation data available.</div>;
    const maxRainfall = Math.max(...rainfallArr);
    const maxRainyDays = rainyDaysArr.length > 0 ? Math.max(...rainyDaysArr) : 0;
    const rainfallScale = Math.max(maxRainfall, 6); // Minimum scale of 6 inches
    const rainyDaysScale = Math.max(maxRainyDays, 20); // Minimum scale of 20 days

    return (
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-lg border">
          <h4 className="text-sm font-semibold mb-3 text-black">
            Monthly Rainfall (inches)
          </h4>
          <div className="space-y-2">
            {rainfallArr.map((rainfall: number, index: number) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-8 text-xs text-black font-medium">
                  {months[index]}
                </span>
                <div className="flex-1 bg-gray-200 rounded-full h-4 relative overflow-hidden">
                  <div
                    className="bg-blue-400 h-4 rounded-full"
                    style={{
                      width: `${Math.min(
                        (rainfall / rainfallScale) * 100,
                        100
                      )}%`,
                    }}
                  />
                  <span className="absolute right-1 top-0 text-xs leading-4 text-black font-medium bg-white/80 px-1 rounded">
                    {rainfall}"
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white p-4 rounded-lg border">
          <h4 className="text-sm font-semibold mb-3 text-black">
            Rainy Days per Month
          </h4>
          <div className="space-y-2">
            {rainyDaysArr.map((days: number, index: number) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-8 text-xs text-black font-medium">
                  {months[index]}
                </span>
                <div className="flex-1 bg-gray-200 rounded-full h-4 relative overflow-hidden">
                  <div
                    className="bg-gray-500 h-4 rounded-full"
                    style={{
                      width: `${Math.min((days / rainyDaysScale) * 100, 100)}%`,
                    }}
                  />
                  <span className="absolute right-1 top-0 text-xs leading-4 text-black font-medium bg-white/80 px-1 rounded">
                    {days} days
                  </span>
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
        <h4 className="text-sm font-semibold mb-3 text-black">
          Clear Sunny Days per Month
        </h4>
        <div className="space-y-2">
          {(data?.monthly_clear_days ?? []).map((days: number, index: number) => (
            <div key={index} className="flex items-center gap-2">
              <span className="w-8 text-xs text-black font-medium">
                {months[index]}
              </span>
              <div className="flex-1 bg-gray-200 rounded-full h-4 relative">
                <div
                  className="bg-yellow-400 h-4 rounded-full"
                  style={{ width: `${(days / 31) * 100}%` }}
                />
                <span className="absolute right-2 top-0 text-xs leading-4 text-black font-medium">
                  {days} days
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white p-4 rounded-lg border text-center">
        <h4 className="text-sm font-semibold mb-2 text-black">
          Annual Sunshine Hours
        </h4>
        <div className="text-3xl font-bold text-black">
          {data.annual_sunshine_hours}
        </div>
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

// Unified NRI Tab Content Component
const UnifiedNriTabContent: React.FC<{
  femaNriData?: FemaNriApiData;
  locationName: string | { county: string; state_code: string };
}> = ({ femaNriData, locationName }) => {
  // Parse location name to extract county and state
  const parseLocation = (loc: string | { county: string; state_code: string }): { county: string; state: string } => {
    if (typeof loc === 'object' && loc !== null) {
      return { county: loc.county || '', state: loc.state_code || '' };
    }
    
    if (!loc) return { county: '', state: '' };
    
    // Handle format like "Shelby County, TN" or "Shelby County, Tennessee"
    const parts = loc.split(',').map(s => s.trim());
    if (parts.length >= 2) {
      const county = parts[0].replace(' County', '').trim();
      const state = parts[1].trim();
      return { county, state };
    }
    
    return { county: '', state: '' };
  };

  const locationStr = typeof locationName === 'string' ? locationName : `${locationName.county} County, ${locationName.state_code}`;
  const { county, state } = parseLocation(locationName);
  const locationText = county && state ? `${county} County, ${state}` : locationStr || 'this location';

  if (!femaNriData) {
    return (
      <div className="space-y-4">
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold text-foreground">National Risk Index</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm text-muted-foreground">
              No data available for this metric.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Format rating text: replace underscores with spaces and capitalize
  const formatRating = (rating: string | null): string => {
    if (!rating) return "N/A";
    return rating
      .replace(/_/g, ' ')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  const formatScore = (score: number | null) => {
    if (score === null) return "N/A";
    return score.toFixed(2);
  };

  const formatPercentile = (percentile: number | null) => {
    if (percentile === null) return "N/A";
    return `${percentile.toFixed(1)}%`;
  };

  // Generate comprehensive summary text
  const generateSummary = (): string => {
    const nri = femaNriData?.national_risk_index;
    const eal = femaNriData?.expected_annual_loss;
    const sv = femaNriData?.social_vulnerability;
    const cr = femaNriData?.community_resilience;

    if (!nri && !eal) return 'National Risk Index data is not available for this location.';

    const nriRating = formatRating(nri?.rating);
    const ealRating = formatRating(eal?.rating);
    const svRating = formatRating(sv?.rating);
    const crRating = formatRating(cr?.rating);

    let summary = `The National Risk Index assessment for ${locationText} provides a comprehensive evaluation of natural hazard risks and community resilience. `;
    
    if (nri?.rating) {
      summary += `The overall Risk Index rating is "${nriRating}" when compared to the rest of the U.S. `;
    }
    
    if (eal?.rating) {
      summary += `Expected Annual Loss due to natural hazards is rated as "${ealRating}". `;
    }
    
    if (sv?.rating && cr?.rating) {
      summary += `Social Vulnerability is rated as "${svRating}" while Community Resilience is rated as "${crRating}". `;
    }

    // Analyze hazard types to add context
    const hazardTypes = femaNriData?.hazard_types ?? {};
    const highRiskHazards: string[] = [];
    const moderateRiskHazards: string[] = [];

    Object.entries(hazardTypes).forEach(([key, value]) => {
      if (value.rating) {
        const ratingLower = value.rating.toLowerCase();
        const hazardName = key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        if (ratingLower.includes('high') || ratingLower.includes('very high')) {
          highRiskHazards.push(hazardName);
        } else if (ratingLower.includes('moderate') || ratingLower.includes('relatively moderate')) {
          moderateRiskHazards.push(hazardName);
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

  // Helper component for metric cards
  const MetricCard: React.FC<{
    title: string;
    data: FemaNriMetric;
  }> = ({ title, data }) => (
    <div className="bg-primary/10 p-4 rounded-lg border border-primary/20">
      <div className="text-sm font-medium text-foreground mb-3">{title}</div>
      <div className="space-y-3">
        <div>
          <div className="text-xs text-muted-foreground mb-1">Score</div>
          <div className="text-2xl font-bold text-primary">
            {formatScore(data.score)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground mb-1">Rating</div>
          <div className="inline-block px-3 py-1 rounded-full text-sm font-semibold border text-primary">
            {formatRating(data.rating)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground mb-1">State Percentile</div>
          <div className="text-xl font-bold text-primary">
            {formatPercentile(data.state_percentile)}
          </div>
        </div>
      </div>
    </div>
  );

  // Prepare hazard types table data
  const hazardTypeLabels: Record<string, string> = {
    avalanche: 'Avalanche',
    coastal_flooding: 'Coastal Flooding',
    tsunami: 'Tsunami',
    volcanic_activity: 'Volcanic Activity',
    cold_wave: 'Cold Wave',
    drought: 'Drought',
    earthquake: 'Earthquake',
    hail: 'Hail',
    heat_wave: 'Heat Wave',
    hurricane: 'Hurricane',
    ice_storm: 'Ice Storm',
    landslide: 'Landslide',
    lightning: 'Lightning',
    riverine_flooding: 'Riverine Flooding',
    strong_wind: 'Strong Wind',
    tornado: 'Tornado',
    wildfire: 'Wildfire',
    winter_weather: 'Winter Weather',
  };

  const hazardTableData = Object.entries(femaNriData?.hazard_types ?? {})
    .map(([key, value]) => ({
      hazard: hazardTypeLabels[key] || key,
      score: value.score,
      rating: value.rating,
    }))
    .filter(item => item.rating !== null || item.score !== null)
    .sort((a, b) => {
      // Sort by rating priority (High > Moderate > Low)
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
      {/* Summary Section */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h3 className="text-lg font-semibold text-foreground">National Risk Index</h3>
        <div className="bg-muted/50 p-4 rounded-lg">
          <p className="text-sm leading-relaxed text-foreground mb-4">
            {generateSummary()}
          </p>
          <p className="text-xs text-muted-foreground mt-2 italic">
            Data source: FEMA National Risk Index
          </p>
        </div>
      </div>

      {/* Four Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="National Risk Index" data={femaNriData?.national_risk_index} />
        <MetricCard title="Expected Annual Loss" data={femaNriData?.expected_annual_loss} />
        <MetricCard title="Social Vulnerability" data={femaNriData?.social_vulnerability} />
        <MetricCard title="Community Resilience" data={femaNriData?.community_resilience} />
      </div>

      {/* Hazard Types Table */}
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

      {/* Understanding the Metrics */}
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
