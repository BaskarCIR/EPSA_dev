import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';
import { api } from '@/lib/api';

const toNumber = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

const joinNonEmpty = (parts: Array<unknown>, sep: string): string => {
  return parts
    .map((p) => (p === null || p === undefined ? '' : String(p).trim()))
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined')
    .join(sep);
};

const formatMaybeNumber = (v: unknown, suffix?: string): string | null => {
  const n = toNumber(v);
  if (n === null) return null;
  const text = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return suffix ? `${text}${suffix}` : text;
};

const formatPermitStatus = (props: Record<string, any>): string | null => {
  const parts: string[] = [];
  const status = (props['new_permit_or_existing_update'] ?? '').toString().trim();
  if (status) parts.push(status);
  const first = formatMaybeNumber(props['first_permit_issue_year']);
  if (first) parts.push(`First Permit: ${first}`);
  const latest = formatMaybeNumber(props['latest_permit_issue_year']);
  if (latest) parts.push(`Updated: ${latest}`);
  return parts.length ? parts.join(' ΓÇó ') : null;
};

const formatOperatorBrand = (props: Record<string, any>): string | null => {
  const parts: string[] = [];
  const brand = (props['brand'] ?? '').toString().trim();
  if (brand) parts.push(`Brand: ${brand}`);
  const am = (props['new_permit_or_asset_manager_source'] ?? '').toString().trim();
  if (am) parts.push(`Asset Manager: ${am}`);
  return parts.length ? parts.join(' ΓÇó ') : null;
};

const formatPowerEmissions = (props: Record<string, any>): string | null => {
  const parts: string[] = [];
  const gen = (props['generator_type'] ?? '').toString().trim();
  if (gen) parts.push(`Generator: ${gen}`);
  const co2e = formatMaybeNumber(props['co2e_tpy'], ' tpy');
  if (co2e) parts.push(`CO2e: ${co2e}`);
  const nox = formatMaybeNumber(props['nox_tpy'], ' tpy');
  if (nox) parts.push(`NOx: ${nox}`);
  const vocs = formatMaybeNumber(props['vocs_tpy'], ' tpy');
  if (vocs) parts.push(`VOCs: ${vocs}`);
  return parts.length ? parts.join(' ΓÇó ') : null;
};

const formatWaterUsage = (props: Record<string, any>): string | null => {
  const parts: string[] = [];
  const stress = (props['water_stress'] ?? '').toString().trim();
  if (stress) parts.push(`Stress: ${stress}`);
  const daily = formatMaybeNumber(props['daily_water_consumption_gallons'], ' gal/day');
  if (daily) parts.push(`Daily: ${daily}`);
  const annual = formatMaybeNumber(props['annual_water_consumption_gallons'], ' gal/yr');
  if (annual) parts.push(`Annual: ${annual}`);
  return parts.length ? parts.join(' ΓÇó ') : null;
};

const STATE_EJ_PERCENTILE_FIELDS = [
  'state_percentile_for_ej_index_for_particulate_matter',
  'state_percentile_for_ej_index_for_ozone',
  'state_percentile_for_ej_index_for_nitrogen_dioxide_no2',
  'state_percentile_for_ej_index_for_diesel_particulate_matter',
  'state_percentile_for_ej_index_for_toxic_releases_to_air',
  'state_percentile_for_ej_index_for_traffic_proximity_and_volume',
  'state_percentile_for_ej_index_for_lead_paint_indicator',
  'state_percentile_for_ej_index_for_superfund_proximity',
  'state_percentile_for_ej_index_for_rmp_proximity',
  'state_percentile_for_ej_index_for_hazardous_waste_proximity',
  'state_percentile_for_ej_index_for_underground_storage_tanks_us',
  'state_percentile_for_ej_index_for_wastewater_discharge_indicato',
  'state_percentile_for_ej_index_for_drinking_water_non_compliance',
] as const;

const computeStateEjAverage = (props: Record<string, any>): number | null => {
  const nums: number[] = [];
  for (const k of STATE_EJ_PERCENTILE_FIELDS) {
    const n = toNumber(props[k]);
    if (n !== null) nums.push(n);
  }
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
};

export const processDataCentreProperties = (properties: Record<string, any>): GroupedProperties => {
  // Single group name ensures stable row order in BasePopup.
  const group: Record<string, string> = {};

  // 1) Facility Name
  if (properties['name']) group['Facility Name'] = String(properties['name']);

  // 2) Company / Operator
  if (properties['companyname']) group['Company / Operator'] = String(properties['companyname']);

  // 3) Location (one line)
  const location = joinNonEmpty(
    [properties['address'], properties['city'], properties['statename'], properties['zip']],
    ', '
  );
  if (location) group['Location'] = location;

  // 4) Facility ID
  if (properties['unique_id']) group['Facility ID'] = String(properties['unique_id']);

  // 5) Listing Type
  if (properties['listingtype']) group['Listing Type'] = String(properties['listingtype']);

  // 6) Capacity
  if (properties['capacitytype']) group['Capacity'] = String(properties['capacitytype']);

  // 7) Permit Status
  const permit = formatPermitStatus(properties);
  if (permit) group['Permit Status'] = permit;

  // 8) Operator / Brand
  const op = formatOperatorBrand(properties);
  if (op) group['Operator / Brand'] = op;

  // 9) Power & Emissions
  const pe = formatPowerEmissions(properties);
  if (pe) group['Power & Emissions'] = pe;

  // 10) Water Usage
  const water = formatWaterUsage(properties);
  if (water) group['Water Usage'] = water;

  // 11) Environmental Justice Score (avg of state percentile columns)
  const ejAvg = computeStateEjAverage(properties);
  if (ejAvg !== null) group['Environmental Justice Score'] = `${Math.round(ejAvg)}`;

  // 12) Nearby Population
  const pop = formatMaybeNumber(properties['total_population_within_1_mile_of_site']);
  if (pop) group['Nearby Population'] = pop;

  // Image slot (loader placeholder) ΓÇö actual URL resolved post-render.
  if (properties['map_image_firebase_url']) {
    const path = String(properties['map_image_firebase_url']).trim();
    if (path) {
      group['Image'] = `
        <div class="dc-image-slot" data-dc-image-path="${path}">
          <div class="dc-loader" aria-label="Loading image"></div>
        </div>
      `;
    }
  }

  return removeEmptyGroups({ '': group });
};

interface DataCentrePopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class DataCentrePopup extends BasePopup {
  constructor({ feature, lngLat, map }: DataCentrePopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.name || feature.properties.id || 'Data Centre',
      processProperties: processDataCentreProperties
    });

    // Resolve signed image URL only for the clicked feature's popup.
    // Run on open and also retry briefly in case DOM is attached a tick later.
    this.on('open', () => this.resolveSignedImageUrl({ attempt: 0 }));
    setTimeout(() => this.resolveSignedImageUrl({ attempt: 0 }), 0);
  }

  private async resolveSignedImageUrl(params: { attempt: number }): Promise<void> {
    try {
      const container = this.getElement();
      if (!container) {
        if (params.attempt < 10) {
          setTimeout(() => this.resolveSignedImageUrl({ attempt: params.attempt + 1 }), 50);
        }
        return;
      }
      const slot = container.querySelector<HTMLElement>('.dc-image-slot[data-dc-image-path]');
      if (!slot) {
        if (params.attempt < 10) {
          setTimeout(() => this.resolveSignedImageUrl({ attempt: params.attempt + 1 }), 50);
        }
        return;
      }

      // Avoid duplicate requests if called multiple times (open + retry).
      if (slot.getAttribute('data-dc-image-loading') === '1') return;
      if (slot.getAttribute('data-dc-image-loaded') === '1') return;

      const path = slot.getAttribute('data-dc-image-path')?.trim();
      if (!path) return;

      if (path.startsWith('http://') || path.startsWith('https://')) {
        slot.innerHTML = `<img src="${path}" alt="Datacenter image" class="dc-image" onerror="this.style.display='none'"/>`;
        slot.setAttribute('data-dc-image-loaded', '1');
        return;
      }

      slot.setAttribute('data-dc-image-loading', '1');

      // Use the app's authenticated axios client so the request is visible
      // and uses the same auth behavior as other API calls.
      const resp = await api.get<{ signed_url?: string }>('/datacenters/signed-image-url', {
        params: { path },
      });

      const signedUrl = (resp.data?.signed_url || '').trim();
      if (!signedUrl) {
        slot.innerHTML = '<span class="text-muted">Image unavailable</span>';
        slot.removeAttribute('data-dc-image-loading');
        return;
      }

      slot.innerHTML = `<img src="${signedUrl}" alt="Datacenter image" class="dc-image" onerror="this.style.display='none'"/>`;
      slot.setAttribute('data-dc-image-loaded', '1');
      slot.removeAttribute('data-dc-image-loading');
    } catch {
      // Best-effort: keep loader or show unavailable.
      const container = this.getElement();
      const slot = container?.querySelector<HTMLElement>('.dc-image-slot[data-dc-image-path]');
      if (slot) {
        slot.innerHTML = '<span class="text-muted">Image unavailable</span>';
        slot.removeAttribute('data-dc-image-loading');
      }
    }
  }
}

