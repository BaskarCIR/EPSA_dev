import React, { useState } from 'react';
import { ShimmerEffect } from '../components/shimmer';
import { Button } from '../../ui/button';
import { useReportStore } from '../../../stores/reportStore';
import { PVSystemData } from '../types/reportSectionTypes';
import { XL_G11_STC } from '../utils/moduleSpecs';

export const SystemDesign: React.FC = () => {
  const [isLoadingPvSystem, setIsLoadingPvSystem] = useState(false);
  const sections = useReportStore((state) => state.reportData.sections);
  
  // Get PV system data from store
  const sectionData = sections['system_design_equipment'];
  const pvSystemData = sectionData?.data as PVSystemData;
  const moduleStc = XL_G11_STC[pvSystemData?.selected_module?.wattage as number];

  const fetchPVSystemData = async () => {
    setIsLoadingPvSystem(true);
    try {
      // Implement your fetch logic here
    } catch (error) {
      console.error('Error fetching PV system data:', error);
    } finally {
      setIsLoadingPvSystem(false);
    }
  };

  if (!pvSystemData) {
    return <ShimmerEffect />;
  }

  return (
    <div className="space-y-4">
    {isLoadingPvSystem ? (
      <ShimmerEffect />
    ) : pvSystemData ? (
      <>
        {/* PV System Design Header */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h3 className="text-lg font-semibold text-foreground">PV System Design and Equipment</h3>
          <div className="bg-muted/50 p-4 rounded-lg">
            <p className="text-sm leading-relaxed text-foreground">
              This analysis provides optimal solar system configuration based on the buildable area from constraint mapping. 
              Using industry-standard ratios and Q-cells modules, the system is designed for maximum efficiency and optimal 
              DC/AC ratio to ensure cost-effective energy production. The design includes module selection, inverter 
              configuration, and capacity calculations based on available land area.
            </p>
          </div>
        </div>

        {/* System Summary */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">System Summary</h4>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="text-center">
                <div className="text-2xl font-bold text-foreground">{pvSystemData?.dc_capacity_mw?.toFixed(2) ?? '-'} MW</div>
                <div className="text-sm text-muted-foreground">DC Capacity</div>
              </div>
            </div>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="text-center">
                <div className="text-2xl font-bold text-foreground">{pvSystemData?.ac_capacity_mw?.toFixed(2) ?? '-'} MW</div>
                <div className="text-sm text-muted-foreground">AC Capacity</div>
              </div>
            </div>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="text-center">
                <div className="text-2xl font-bold text-foreground">{pvSystemData?.system_summary?.land_area_acres?.toFixed(1) ?? '-'}</div>
                <div className="text-sm text-muted-foreground">Buildable Acres</div>
              </div>
            </div>
            <div className="bg-muted/50 p-4 rounded-lg">
              <div className="text-center">
                <div className="text-2xl font-bold text-foreground">{pvSystemData?.dc_ac_ratio_achieved?.toFixed(2) ?? '-'}</div>
                <div className="text-sm text-muted-foreground">DC/AC Ratio</div>
              </div>
            </div>
          </div>
        </div>

        {/* Module Configuration */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Selected Module Configuration</h4>
          <div className="bg-muted/50 p-4 rounded-lg">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="font-medium">Manufacturer:</span>
                <div className="text-muted-foreground">{pvSystemData?.selected_module?.manufacturer ?? '-'}</div>
              </div>
              <div>
                <span className="font-medium">Model:</span>
                <div className="text-muted-foreground">{pvSystemData?.selected_module?.model ?? '-'}</div>
              </div>
              <div>
                <span className="font-medium">Module Wattage:</span>
                <div className="text-muted-foreground">{pvSystemData?.selected_module?.wattage ?? '-'}W</div>
              </div>
              <div>
                <span className="font-medium">Total Modules:</span>
                <div className="text-muted-foreground">{pvSystemData?.selected_module?.count?.toLocaleString() ?? '-'}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Inverter Configuration */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Inverter Configuration</h4>
          <div className="bg-muted/50 p-4 rounded-lg">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="font-medium">Inverter Type:</span>
                <div className="text-muted-foreground capitalize">{pvSystemData?.inverter_config?.type ?? '-'}</div>
              </div>
              <div>
                <span className="font-medium">Number of Inverters:</span>
                <div className="text-muted-foreground">{pvSystemData?.inverter_config?.count ?? '-'}</div>
              </div>
              <div>
                <span className="font-medium">Individual Capacity:</span>
                <div className="text-muted-foreground">
                  {pvSystemData?.inverter_config?.individual_capacity_kw != null
                    ? pvSystemData.inverter_config.individual_capacity_kw >= 1000 
                      ? `${(pvSystemData.inverter_config.individual_capacity_kw / 1000).toFixed(1)} MW`
                      : `${pvSystemData.inverter_config.individual_capacity_kw} kW`
                    : '-'
                  }
                </div>
              </div>
              <div>
                <span className="font-medium">Total AC Capacity:</span>
                <div className="text-muted-foreground">{pvSystemData?.inverter_config?.total_capacity_mw?.toFixed(2) ?? '-'} MW</div>
              </div>
            </div>
          </div>
        </div>

        {/* Module Technical Specifications */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Module Technical Specifications</h4>
          <div className="bg-muted/50 p-4 rounded-lg">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold">Category</th>
                    <th className="text-left p-2 font-semibold">Parameter</th>
                    <th className="text-left p-2 font-semibold">Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b">
                    <td rowSpan={4} className="p-2 font-medium align-top bg-muted/30">Main characteristics</td>
                    <td className="p-2">Module model</td>
                    <td className="p-2 text-muted-foreground">{pvSystemData?.selected_module?.model ?? '-'}</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Manufacturer</td>
                    <td className="p-2 text-muted-foreground">Hanwha Q CELLS</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Technology</td>
                    <td className="p-2 text-muted-foreground">Monocrystalline Si, half-cell Q.ANTUM DUO Z</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Maximum system voltage</td>
                    <td className="p-2 text-muted-foreground">1,500 V</td>
                  </tr>
                  <tr className="border-b">
                    <td rowSpan={6} className="p-2 font-medium align-top bg-muted/30">Standard Test Conditions (STC)</td>
                    <td className="p-2">Peak (rated) power PMPP (W)</td>
                    <td className="p-2 text-muted-foreground">{pvSystemData?.selected_module?.wattage ?? '-'} W</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Module efficiency (%)</td>
                    <td className="p-2 text-muted-foreground">
                      {moduleStc ? `≥ ${moduleStc.efficiency}%` : '-'}
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">MPP voltage VMPP (V)</td>
                    <td className="p-2 text-muted-foreground">
                      {moduleStc ? `${moduleStc.vmpp} V` : '-'}
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">MPP current IMPP (A)</td>
                    <td className="p-2 text-muted-foreground">
                      {moduleStc ? `${moduleStc.impp} A` : '-'}
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Open-circuit voltage VOC (V)</td>
                    <td className="p-2 text-muted-foreground">
                      {moduleStc ? `${moduleStc.voc} V` : '-'}
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Short-circuit current ISC (A)</td>
                    <td className="p-2 text-muted-foreground">
                      {moduleStc ? `${moduleStc.isc} A` : '-'}
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td rowSpan={3} className="p-2 font-medium align-top bg-muted/30">Temperature coefficients</td>
                    <td className="p-2">Power β (% / °C)</td>
                    <td className="p-2 text-muted-foreground">−0.34</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Voltage β (% / °C)</td>
                    <td className="p-2 text-muted-foreground">−0.27</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Current α (% / °C)</td>
                    <td className="p-2 text-muted-foreground">0.04</td>
                  </tr>
                  <tr className="border-b">
                    <td rowSpan={4} className="p-2 font-medium align-top bg-muted/30">Mechanical</td>
                    <td className="p-2">Length</td>
                    <td className="p-2 text-muted-foreground">95.1 in (2,416 mm)</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Width</td>
                    <td className="p-2 text-muted-foreground">44.6 in (1,134 mm)</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Thickness</td>
                    <td className="p-2 text-muted-foreground">1.38 in (35 mm)</td>
                  </tr>
                  <tr className="border-b">
                    <td className="p-2">Weight</td>
                    <td className="p-2 text-muted-foreground">75.8 lb (34.4 kg)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Inverter Technical Specifications */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Inverter Technical Specifications</h4>
          <div className="bg-muted/50 p-4 rounded-lg">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="text-left p-2 font-semibold">Category</th>
                    <th className="text-left p-2 font-semibold">Parameter</th>
                    <th className="text-left p-2 font-semibold">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {pvSystemData?.inverter_config?.type?.toLowerCase() === 'string' ? (
                    <>
                      <tr className="border-b">
                        <td rowSpan={4} className="p-2 font-medium align-top bg-muted/30">Main characteristics</td>
                        <td className="p-2">Inverter model</td>
                        <td className="p-2 text-muted-foreground">SCH125KTL-AIO/US-600</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Inverter type</td>
                        <td className="p-2 text-muted-foreground">String</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Manufacturer</td>
                        <td className="p-2 text-muted-foreground">Chint Power Systems (CPS)</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Max. DC→AC efficiency</td>
                        <td className="p-2 text-muted-foreground">99.1% (peak)</td>
                      </tr>
                      <tr className="border-b">
                        <td rowSpan={2} className="p-2 font-medium align-top bg-muted/30">Input side (DC)</td>
                        <td className="p-2">MPPT search range</td>
                        <td className="p-2 text-muted-foreground">870 - 1,300 Vdc</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Max. input voltage</td>
                        <td className="p-2 text-muted-foreground">1,500 Vdc</td>
                      </tr>
                      <tr className="border-b">
                        <td rowSpan={5} className="p-2 font-medium align-top bg-muted/30">Output side (AC)</td>
                        <td className="p-2">Rated power</td>
                        <td className="p-2 text-muted-foreground">125 kW</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Maximum power (datasheet)</td>
                        <td className="p-2 text-muted-foreground">132 kVA (selectable head-room)</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Nominal power (datasheet)</td>
                        <td className="p-2 text-muted-foreground">125 kVA</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Output voltage</td>
                        <td className="p-2 text-muted-foreground">600 Vac</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Output frequency</td>
                        <td className="p-2 text-muted-foreground">60 Hz</td>
                      </tr>
                    </>
                  ) : (
                    <>
                      <tr className="border-b">
                        <td rowSpan={4} className="p-2 font-medium align-top bg-muted/30">Main characteristics</td>
                        <td className="p-2">Inverter model</td>
                        <td className="p-2 text-muted-foreground">SG4400UD-MV-US</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Inverter type</td>
                        <td className="p-2 text-muted-foreground">Central (MV containerised)</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Manufacturer</td>
                        <td className="p-2 text-muted-foreground">Sungrow</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Max. DC→AC efficiency</td>
                        <td className="p-2 text-muted-foreground">98.9%</td>
                      </tr>
                      <tr className="border-b">
                        <td rowSpan={2} className="p-2 font-medium align-top bg-muted/30">Input side (DC)</td>
                        <td className="p-2">MPPT search range</td>
                        <td className="p-2 text-muted-foreground">915 - 1,500 Vdc†</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Max. input voltage</td>
                        <td className="p-2 text-muted-foreground">1,500 Vdc</td>
                      </tr>
                      <tr className="border-b">
                        <td rowSpan={5} className="p-2 font-medium align-top bg-muted/30">Output side (AC)</td>
                        <td className="p-2">Rated power</td>
                        <td className="p-2 text-muted-foreground">4,400 kVA @ 40°C</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Maximum power (datasheet)</td>
                        <td className="p-2 text-muted-foreground">4,400 kVA (same; optional spec at 45°C)</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Nominal power (datasheet)</td>
                        <td className="p-2 text-muted-foreground">— (not separately specified; equal to rated)</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Output voltage</td>
                        <td className="p-2 text-muted-foreground">34.5 kV</td>
                      </tr>
                      <tr className="border-b">
                        <td className="p-2">Output frequency</td>
                        <td className="p-2 text-muted-foreground">60 Hz</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Design Notes */}
        <div className="bg-muted p-4 rounded-lg space-y-4">
          <h4 className="font-semibold">Design Notes</h4>
          <div className="bg-muted/50 p-4 rounded-lg text-sm text-muted-foreground space-y-2">
            <p>
              <strong>Module Selection:</strong> The selected {pvSystemData?.selected_module?.wattage ?? '-'}W module 
              provides the closest match to the optimal module count for maximizing the DC capacity 
              based on available buildable area.
            </p>
            <p>
              <strong>Inverter Selection:</strong> {pvSystemData?.inverter_config?.type?.toLowerCase() === 'string' 
                ? 'String inverters are selected for AC capacity under 10MW for better modularity and maintenance.'
                : 'Central inverters are selected for AC capacity over 10MW for better economy of scale.'
              }
            </p>
            <p>
              <strong>DC/AC Ratio:</strong> The achieved {pvSystemData?.dc_ac_ratio_achieved?.toFixed(2) ?? '-'} ratio is 
              within the acceptable range of 1.20-1.40. The final ratio is determined by the number of whole 
              inverter units required, ensuring both practical system design and optimal inverter loading.
            </p>
          </div>
        </div>
      </>
    ) : (
      <div className="flex items-center justify-center p-8 text-muted-foreground">
        <div className="text-center">
          <p className="mb-2">No PV system design available</p>
          <p className="text-xs mb-4">Please complete constraint mapping first to generate buildable area data</p>
          <Button 
            variant="outline" 
            onClick={() => fetchPVSystemData()}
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