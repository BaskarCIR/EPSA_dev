import React, { useState } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Button } from '../../ui/button';
import { useReportStore } from '../../../stores/reportStore';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import { MonthlyProduction, EnergyYieldData } from '../types/reportSectionTypes';

const fmt = (v: number | undefined | null, digits: number) => v != null ? v.toFixed(digits) : '-';
const fmtLocale = (v: number | undefined | null) => v != null ? v.toLocaleString() : '-';

export const EnergyYieldAnalysis: React.FC = () => {
  const [isLoadingEnergyYield, setIsLoadingEnergyYield] = useState(false);
  const sections = useReportStore((state) => state.reportData.sections);
  
  // Get energy yield data from store
  const sectionData = sections['energy_yield_analysis'];
  const energyYieldData = sectionData?.data as EnergyYieldData;

  const fetchEnergyYieldData = async () => {
    setIsLoadingEnergyYield(true);
    try {
      // Implement your fetch logic here
    } catch (error) {
      console.error('Error fetching energy yield data:', error);
    } finally {
      setIsLoadingEnergyYield(false);
    }
  };

  if (!energyYieldData) {
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
      {isLoadingEnergyYield ? (
        <ShimmerEffect />
      ) : energyYieldData ? (
        <>
          {/* Energy Yield Analysis Header */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h3 className="text-lg font-semibold text-foreground">Energy Yield Analysis</h3>
            <div className="bg-muted/50 p-4 rounded-lg">
              <p className="text-sm leading-relaxed text-foreground">
                This comprehensive energy yield analysis provides annual production estimates based on site-specific 
                solar resources, system configuration, and NREL PVWatts modeling. The analysis incorporates 
                horizontal single-axis tracking with backtracking, detailed system losses, and local weather data 
                to provide accurate energy generation forecasts for project financial modeling and performance evaluation.
              </p>
            </div>
          </div>

          {/* Annual Production Summary */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Annual Production Summary</h4>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-muted/50 p-4 rounded-lg">
                <div className="text-center">
                  <div className="text-2xl font-bold text-foreground">
                    {fmt(energyYieldData?.energy_summary?.annual_metrics?.energy_yield_gwh, 2)}
                  </div>
                  <div className="text-sm text-muted-foreground">GWh/year</div>
                </div>
              </div>
              <div className="bg-muted/50 p-4 rounded-lg">
                <div className="text-center">
                  <div className="text-2xl font-bold text-foreground">
                    {fmt(energyYieldData?.capacity_factor, 1)}%
                  </div>
                  <div className="text-sm text-muted-foreground">Capacity Factor</div>
                </div>
              </div>
              <div className="bg-muted/50 p-4 rounded-lg">
                <div className="text-center">
                  <div className="text-2xl font-bold text-foreground">
                    {fmt(energyYieldData?.specific_yield_kwh_kwp, 0)}
                  </div>
                  <div className="text-sm text-muted-foreground">kWh/kWp</div>
                </div>
              </div>
              <div className="bg-muted/50 p-4 rounded-lg">
                <div className="text-center">
                  <div className="text-2xl font-bold text-foreground">
                    {fmt(energyYieldData?.performance_ratio, 1)}%
                  </div>
                  <div className="text-sm text-muted-foreground">Performance Ratio</div>
                </div>
              </div>
            </div>
          </div>

          {/* Monthly Production Chart */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Monthly Energy Production</h4>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={energyYieldData?.monthly_production ?? []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis 
                      dataKey="month" 
                      tick={{ fontSize: 12 }}
                      tickFormatter={(value) => value.substring(0, 3)}
                    />
                    <YAxis 
                      label={{ value: 'Energy (MWh)', angle: -90, position: 'insideLeft' }}
                      tick={{ fontSize: 12 }}
                      tickFormatter={(value) => (value / 1000).toFixed(0)}
                    />
                    <Tooltip 
                      formatter={(value: number) => [(value / 1000).toFixed(1) + ' MWh', 'AC Energy']}
                      labelStyle={{ color: '#000' }}
                    />
                    <Bar 
                      dataKey="ac_energy_kwh" 
                      fill="#0F9ED5"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 text-sm text-muted-foreground text-center">
                Monthly AC energy production showing seasonal variation throughout the year
              </div>
            </div>
          </div>

          {/* System Configuration Summary */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">System Configuration</h4>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="font-medium">DC Capacity:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.energy_summary?.system_configuration?.dc_capacity_mw, 2)} MW</div>
                </div>
                <div>
                  <span className="font-medium">AC Capacity:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.energy_summary?.system_configuration?.ac_capacity_mw, 2)} MW</div>
                </div>
                <div>
                  <span className="font-medium">Module Count:</span>
                  <div className="text-muted-foreground">{fmtLocale(energyYieldData?.energy_summary?.system_configuration?.module_count)}</div>
                </div>
                <div>
                  <span className="font-medium">Module Model:</span>
                  <div className="text-muted-foreground">{energyYieldData?.energy_summary?.system_configuration?.module_model ?? '-'}</div>
                </div>
                <div>
                  <span className="font-medium">Inverter Type:</span>
                  <div className="text-muted-foreground capitalize">{energyYieldData?.energy_summary?.system_configuration?.inverter_type ?? '-'}</div>
                </div>
                <div>
                  <span className="font-medium">Inverter Count:</span>
                  <div className="text-muted-foreground">{energyYieldData?.energy_summary?.system_configuration?.inverter_count ?? '-'}</div>
                </div>
                <div className="col-span-2">
                  <span className="font-medium">Tracking Type:</span>
                  <div className="text-muted-foreground">{energyYieldData?.energy_summary?.system_configuration?.tracking_type ?? '-'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* PVWatts Parameters */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Simulation Parameters</h4>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="font-medium">System Capacity:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.pvwatts_parameters?.system_capacity, 0)} kW</div>
                </div>
                <div>
                  <span className="font-medium">DC/AC Ratio:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.pvwatts_parameters?.dc_ac_ratio, 2)}</div>
                </div>
                <div>
                  <span className="font-medium">Tilt Angle:</span>
                  <div className="text-muted-foreground">{energyYieldData?.pvwatts_parameters?.tilt ?? '-'}° (Horizontal Tracker)</div>
                </div>
                <div>
                  <span className="font-medium">Azimuth:</span>
                  <div className="text-muted-foreground">{energyYieldData?.pvwatts_parameters?.azimuth ?? '-'}° (South-facing)</div>
                </div>
                <div>
                  <span className="font-medium">Ground Coverage Ratio:</span>
                  <div className="text-muted-foreground">{energyYieldData?.pvwatts_parameters?.gcr != null ? (energyYieldData.pvwatts_parameters.gcr * 100).toFixed(0) : '-'}%</div>
                </div>
                <div>
                  <span className="font-medium">Inverter Efficiency:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.pvwatts_parameters?.inv_eff, 1)}%</div>
                </div>
                <div>
                  <span className="font-medium">Total System Losses:</span>
                  <div className="text-muted-foreground">{fmt(energyYieldData?.pvwatts_parameters?.losses, 1)}%</div>
                </div>
                <div>
                  <span className="font-medium">Weather Station:</span>
                  <div className="text-muted-foreground">{energyYieldData?.energy_summary?.location?.weather_station ?? '-'}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Environmental Impact */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Environmental Impact</h4>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="font-medium">CO₂ Avoided:</span>
                  <div className="text-muted-foreground">{fmtLocale(energyYieldData?.energy_summary?.environmental_impact?.co2_avoided_tons_year)} tons/year</div>
                </div>
                <div>
                  <span className="font-medium">Homes Powered:</span>
                  <div className="text-muted-foreground">{fmtLocale(energyYieldData?.energy_summary?.environmental_impact?.homes_powered)} homes/year</div>
                </div>
              </div>
            </div>
          </div>

          {/* Monthly Production Table */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Detailed Monthly Production</h4>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="text-left p-2 font-semibold">Month</th>
                      <th className="text-right p-2 font-semibold">AC Energy (MWh)</th>
                      <th className="text-right p-2 font-semibold">POA Irradiance (kWh/m²)</th>
                      <th className="text-right p-2 font-semibold">Daily Average (MWh)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(energyYieldData?.monthly_production ?? []).map((month: MonthlyProduction, index: number) => {
                      const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][index];
                      const dailyAverage = (month?.ac_energy_kwh ?? 0) / 1000 / daysInMonth;
                      return (
                        <tr key={month?.month ?? index} className="border-b hover:bg-muted/50 transition-colors">
                          <td className="p-2">{month?.month ?? '-'}</td>
                          <td className="p-2 text-right">{((month?.ac_energy_kwh ?? 0) / 1000).toFixed(1)}</td>
                          <td className="p-2 text-right">{fmt(month?.poa_irradiance_kwh_m2, 1)}</td>
                          <td className="p-2 text-right">{dailyAverage.toFixed(1)}</td>
                        </tr>
                      );
                    })}
                    <tr className="border-t-2 font-semibold bg-muted/50">
                      <td className="p-2">Annual Total</td>
                      <td className="p-2 text-right">{fmt(energyYieldData?.annual_energy_yield_mwh, 1)}</td>
                      <td className="p-2 text-right">
                        {(energyYieldData?.monthly_production ?? [])
                          .reduce((sum: number, month: MonthlyProduction) => sum + (month?.poa_irradiance_kwh_m2 ?? 0), 0)
                          .toFixed(1)}
                      </td>
                      <td className="p-2 text-right">{fmt(energyYieldData?.annual_energy_yield_mwh != null ? energyYieldData.annual_energy_yield_mwh / 365 : null, 1)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Analysis Notes */}
          <div className="bg-muted p-4 rounded-lg space-y-4">
            <h4 className="font-semibold">Analysis Notes</h4>
            <div className="bg-muted/50 p-4 rounded-lg text-sm text-muted-foreground space-y-2">
              <p>
                <strong>Methodology:</strong> Energy yield calculations performed using NREL PVWatts V8 API 
                with typical meteorological year (TMY) data from the nearest weather station.
              </p>
              <p>
                <strong>System Losses:</strong> The {fmt(energyYieldData?.pvwatts_parameters?.losses, 1)}% total 
                system loss factor includes soiling (5.69%), temperature effects (6.52%), inverter losses (7.34%), 
                wiring losses (1.57%), and other standard derating factors.
              </p>
              <p>
                <strong>Tracking Configuration:</strong> Horizontal single-axis tracking with backtracking enabled 
                to minimize row-to-row shading during early morning and late afternoon periods.
              </p>
              <p>
                <strong>Performance Metrics:</strong> The {fmt(energyYieldData?.capacity_factor, 1)}% capacity 
                factor and {fmt(energyYieldData?.specific_yield_kwh_kwp, 0)} kWh/kWp specific yield indicate 
                {(energyYieldData?.capacity_factor ?? 0) > 25 ? ' excellent' : (energyYieldData?.capacity_factor ?? 0) > 20 ? ' good' : ' moderate'} 
                solar resource utilization for this location.
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-center p-8 text-muted-foreground">
          <div className="text-center">
            <p className="mb-2">No energy yield analysis available</p>
            <p className="text-xs mb-4">Please ensure PV system design is completed first</p>
            <Button 
              variant="outline" 
              onClick={() => fetchEnergyYieldData()}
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