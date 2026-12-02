import React from 'react';
import { useReportStore } from '@/stores/reportStore';
import { Legend } from '../components/Legend';
import type { BaseSectionProps } from './index';
import { Info } from 'lucide-react';

export const BatterySizing: React.FC<BaseSectionProps> = () => {
  const sections = useReportStore((s) => s.reportData.sections);
  const screenshots = useReportStore((s) => s.reportData.screenshots) as Record<string, string>;
  const section = sections['battery_sizing'];
  let data = section?.data as any | undefined;
  const error = section?.error as string | undefined;
  const screenshot = screenshots['battery_sizing'];

  // Fallback: if some BESS selections are missing in the report data, try localStorage
  try {
    if (data) {
      const rawSel = typeof window !== 'undefined' ? localStorage.getItem('epsa.bessSelections') : null;
      if (rawSel) {
        const sel = JSON.parse(rawSel);
        if (sel && typeof sel === 'object') {
          data = {
            manufacturer: data.manufacturer ?? sel.bessManufacturer ?? null,
            model: data.model ?? sel.bessModel ?? null,
            configuration: data.configuration ?? sel.bessConfiguration ?? (data.smart_stack ?? null),
            ...data,
          };
        }
      } else {
        // Also fall back to previous 'smart_stack' for configuration if present
        if ((data.configuration == null || data.configuration === '') && data.smart_stack) {
          data = { ...data, configuration: data.smart_stack };
        }
      }
    }
  } catch {}

  if (error) {
    return (
      <div className="space-y-2">
        <h3 className="font-semibold text-base">Battery Sizing</h3>
        <p className="text-sm text-red-600">Failed to load battery sizing: {error}</p>
      </div>
    );
  }

  // Explicit "no data" from backend (skip) or empty data
  const explicitlyNoData = !!data && (data.available === false || data.skipped === true);

  if (!data || explicitlyNoData) {
    return (
      <div className="space-y-2">
        <h3 className="font-semibold text-base">Battery Sizing</h3>
        <div className="rounded border p-4 bg-muted/30 flex items-start gap-3">
          <Info className="w-4 h-4 text-muted-foreground mt-0.5" />
          <div>
            <p className="text-sm text-muted-foreground">BESS layout not generated.</p>
            <p className="text-xs text-muted-foreground">Generate a BESS layout to populate this section.</p>
          </div>
        </div>
      </div>
    );
  }

  // Debug: print all BESS-related values when data changes
  React.useEffect(() => {
    try {
      // Only log in dev to avoid noisy prod logs
      if (import.meta?.env?.DEV) {
        console.log('[BatterySizing] data snapshot', {
          energy_backup_mwh: data?.energy_backup_mwh,
          manufacturer: data?.manufacturer,
          model: data?.model,
          configuration: data?.configuration,
          energy_per_container_mwh: data?.energy_per_container_mwh,
          energy_requirement_mw: data?.energy_requirement_mw,
          energy_buffer_pct: data?.energy_buffer_pct,
          round_trip_efficiency_pct: data?.round_trip_efficiency_pct,
          unit_count: data?.unit_count,
          num_containers: data?.num_containers,
          layout: data?.layout,
          params: data?.params,
        });
      }
    } catch {}
  }, [data]);

  return (
    <div className="space-y-3">
      <h3 className="font-semibold text-base">Battery Sizing</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* 1) Energy Backup first */}
        <div className="rounded border p-3 md:col-span-2">
          <div className="text-xs text-muted-foreground">Energy Backup (MWh)</div>
          <div className="text-sm font-medium">
            {data.energy_backup_mwh != null ? Number(data.energy_backup_mwh).toLocaleString() : '—'}
          </div>
        </div>
        {/* Equipment selection */}
        <div className="rounded border p-3">
          <div className="text-xs text-muted-foreground">Manufacturer</div>
          <div className="text-sm font-medium">{data.manufacturer ? String(data.manufacturer) : '—'}</div>
        </div>
        <div className="rounded border p-3">
          <div className="text-xs text-muted-foreground">Model</div>
          <div className="text-sm font-medium">{data.model ? String(data.model) : '—'}</div>
        </div>
        <div className="rounded border p-3">
          <div className="text-xs text-muted-foreground">Configuration</div>
          <div className="text-sm font-medium">{data.configuration ? String(data.configuration) : '—'}</div>
        </div>

        {/* Inputs and computed */}
        {'energy_requirement_mw' in data && data.energy_requirement_mw != null && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Energy Requirement (MW)</div>
            <div className="text-sm font-medium">{Number(data.energy_requirement_mw).toLocaleString()}</div>
          </div>
        )}
        {'energy_buffer_pct' in data && data.energy_buffer_pct != null && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Energy Buffer (%)</div>
            <div className="text-sm font-medium">{Number(data.energy_buffer_pct).toLocaleString()}</div>
          </div>
        )}
        {'round_trip_efficiency_pct' in data && data.round_trip_efficiency_pct != null && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Round Trip Efficiency (%)</div>
            <div className="text-sm font-medium">{Number(data.round_trip_efficiency_pct).toLocaleString()}</div>
          </div>
        )}
        {'energy_per_container_mwh' in data && data.energy_per_container_mwh != null && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Energy Per Container (MWh)</div>
            <div className="text-sm font-medium">{Number(data.energy_per_container_mwh).toLocaleString()}</div>
          </div>
        )}


        {'nameplate_mw' in data && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Nameplate Power (MW)</div>
            <div className="text-sm font-medium">{Number(data.nameplate_mw).toLocaleString()}</div>
          </div>
        )}
        {'energy_mwh' in data && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Energy Capacity (MWh)</div>
            <div className="text-sm font-medium">{Number(data.energy_mwh).toLocaleString()}</div>
          </div>
        )}
        {'duration_hours' in data && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Duration (hours)</div>
            <div className="text-sm font-medium">{Number(data.duration_hours).toLocaleString()}</div>
          </div>
        )}
        <div className="rounded border p-3">
          <div className="text-xs text-muted-foreground">Container Count</div>
          <div className="text-sm font-medium">
            {(() => {
              const fromNum = data.num_containers;
              const fromUnit = data.unit_count;
              const fromLayout = (data.layout?.rows != null && data.layout?.cols != null)
                ? Number(data.layout.rows) * Number(data.layout.cols)
                : null;
              const val = (fromNum != null ? fromNum : (fromUnit != null ? fromUnit : fromLayout));
              return val != null ? Number(val).toLocaleString() : '—';
            })()}
          </div>
        </div>
        {/* 3) Number of containers, rows and columns */}
        {'layout' in data && (data.layout?.rows != null || data.layout?.cols != null) && (
          <div className="rounded border p-3">
            <div className="text-xs text-muted-foreground">Layout (Rows × Cols)</div>
            <div className="text-sm font-medium">
              {(data.layout?.rows ?? '—')} × {(data.layout?.cols ?? '—')}
            </div>
          </div>
        )}

        {/* Unit dimensions */}
        {'unit_dimensions_mm' in data && data.unit_dimensions_mm && (
          <div className="rounded border p-3 md:col-span-2">
            <div className="text-xs text-muted-foreground">Unit Dimensions (ft)</div>
            <div className="text-sm font-medium">
              {['width_mm','depth_mm','height_mm'].map((k) => {
                const mmVal = data.unit_dimensions_mm?.[k];
                const n = Number(mmVal);
                if (!Number.isFinite(n)) return '—';
                const ft = Math.round((n / 304.8) * 100) / 100;
                return Number(ft).toLocaleString();
              }).join(' × ')}
            </div>
          </div>
        )}

        {/* Setbacks / roadway */}
        {'params' in data && data.params && (
          <>
            {/* 4) Road/Fence, Battery/Road, Internal, Main Access */}
            {'roadToFenceFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Road → Fence (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.roadToFenceFt).toLocaleString()}</div>
              </div>
            )}
            {'batteryToRoadEdgeFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Battery → Road (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.batteryToRoadEdgeFt).toLocaleString()}</div>
              </div>
            )}
            {'internalRoadWidthFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Internal Road Width (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.internalRoadWidthFt).toLocaleString()}</div>
              </div>
            )}
            {'mainAccessRoadWidthFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Main Access Road (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.mainAccessRoadWidthFt).toLocaleString()}</div>
              </div>
            )}
            {/* Container Spacing */}
            {'sideToSideFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Container Side-to-Side (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.sideToSideFt).toLocaleString()}</div>
              </div>
            )}
            {'rearToRearFt' in data.params && (
              <div className="rounded border p-3">
                <div className="text-xs text-muted-foreground">Container Rear-to-Rear (ft)</div>
                <div className="text-sm font-medium">{Number(data.params.rearToRearFt).toLocaleString()}</div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Auxiliary Equipment Section */}
      {'auxiliary_equipment' in data && data.auxiliary_equipment && (
        <div className="space-y-3 mt-4">
          <h4 className="font-semibold text-sm border-b pb-2">Auxiliary Equipment</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* PCS Units */}
            {data.auxiliary_equipment.pcs && data.auxiliary_equipment.pcs.length > 0 && (
              <div className="rounded border p-3 bg-orange-500/10">
                <div className="text-xs text-muted-foreground">Power Conversion Systems (PCS)</div>
                <div className="text-sm font-medium">
                  {data.auxiliary_equipment.pcs.length} × {data.auxiliary_equipment.pcs[0]?.type || 'PCS Unit'}
                </div>
                {data.auxiliary_equipment.pcs[0]?.footprint && (
                  <div className="text-xs text-muted-foreground mt-1">
                    Footprint: {data.auxiliary_equipment.pcs[0].footprint.W}' × {data.auxiliary_equipment.pcs[0].footprint.L}'
                  </div>
                )}
              </div>
            )}

            {/* Transformers */}
            {data.auxiliary_equipment.transformers && data.auxiliary_equipment.transformers.length > 0 && (
              <div className="rounded border p-3 bg-yellow-500/10">
                <div className="text-xs text-muted-foreground">Transformers</div>
                <div className="text-sm font-medium">
                  {data.auxiliary_equipment.transformers.length} × {data.auxiliary_equipment.transformers[0]?.type || 'Transformer'}
                </div>
                {data.auxiliary_equipment.transformers[0]?.footprint && (
                  <div className="text-xs text-muted-foreground mt-1">
                    Footprint: {data.auxiliary_equipment.transformers[0].footprint.W}' × {data.auxiliary_equipment.transformers[0].footprint.L}'
                  </div>
                )}
              </div>
            )}

            {/* Switchgear */}
            {data.auxiliary_equipment.switchgear && data.auxiliary_equipment.switchgear.length > 0 && (
              <div className="rounded border p-3 bg-purple-500/10">
                <div className="text-xs text-muted-foreground">Switchgear</div>
                <div className="text-sm font-medium">
                  {data.auxiliary_equipment.switchgear[0]?.type || 'Switchgear'}
                </div>
                {data.auxiliary_equipment.switchgear[0]?.footprint && (
                  <div className="text-xs text-muted-foreground mt-1">
                    Footprint: {data.auxiliary_equipment.switchgear[0].footprint.W}' × {data.auxiliary_equipment.switchgear[0].footprint.L}'
                  </div>
                )}
              </div>
            )}

            {/* Control Building */}
            {data.auxiliary_equipment.control_building && (
              <div className="rounded border p-3 bg-teal-500/10">
                <div className="text-xs text-muted-foreground">Control Building</div>
                <div className="text-sm font-medium">
                  {data.auxiliary_equipment.control_building.type || 'Control Building'}
                </div>
                {data.auxiliary_equipment.control_building.footprint && (
                  <div className="text-xs text-muted-foreground mt-1">
                    Footprint: {data.auxiliary_equipment.control_building.footprint.W}' × {data.auxiliary_equipment.control_building.footprint.L}'
                  </div>
                )}
              </div>
            )}

            {/* Containment Basin */}
            {data.auxiliary_equipment.containment_basin && (
              <div className="rounded border p-3 bg-sky-500/10 md:col-span-2">
                <div className="text-xs text-muted-foreground">Fire Water Containment Basin</div>
                <div className="text-sm font-medium">
                  {data.auxiliary_equipment.containment_basin.required_gallons?.toLocaleString() || '—'} gallons capacity
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Area: {data.auxiliary_equipment.containment_basin.area_sqft?.toLocaleString() || '—'} sq ft
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fire Code Compliance */}
      {'fire_code_compliance' in data && data.fire_code_compliance && (
        <div className="mt-4 rounded border p-3 bg-green-500/10">
          <div className="flex items-center gap-2">
            <span className={`inline-block w-2 h-2 rounded-full ${data.fire_code_compliance.nfpa_855_compliant ? 'bg-green-500' : 'bg-yellow-500'}`}></span>
            <div className="text-xs font-medium">
              {data.fire_code_compliance.nfpa_855_compliant ? 'NFPA 855 Compliant' : 'Review Fire Code Compliance'}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-2 text-xs text-muted-foreground">
            <div>Fire Lane Width: {data.fire_code_compliance.fire_lane_width_ft || '—'} ft</div>
            <div>Internal Road: {data.fire_code_compliance.internal_road_width_ft || '—'} ft</div>
            {data.fire_code_compliance.max_travel_distance_ft && (
              <div className="col-span-2">
                Max Travel Distance: {data.fire_code_compliance.max_travel_distance_ft} ft 
                {data.fire_code_compliance.travel_distance_compliant ? ' ✓' : ' (exceeds limit)'}
              </div>
            )}
          </div>
        </div>
      )}
      {'notes' in data && data.notes && (
        <div className="rounded border p-3">
          <div className="text-xs text-muted-foreground mb-1">Notes</div>
          <div className="text-sm whitespace-pre-wrap">{String(data.notes)}</div>
        </div>
      )}

      {/* Map Screenshot Section */}
      <div className="bg-muted p-4 rounded-lg space-y-4">
        <h4 className="font-semibold">BESS Layout Visualization</h4>
        <div className="bg-muted/50 p-4 rounded-lg space-y-4">
          <div className="relative w-full" style={{ paddingBottom: '56.25%' }}>
            <div className="absolute inset-0 bg-muted/50 rounded-lg flex items-center justify-center border overflow-hidden">
              {screenshot ? (
                <img
                  src={screenshot}
                  alt="BESS Layout Visualization"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-muted-foreground">
                  <p className="text-sm">Loading layout...</p>
                </div>
              )}
            </div>
          </div>
          <Legend tabId="battery-sizing" />
        </div>
      </div>
    </div>
  );
};