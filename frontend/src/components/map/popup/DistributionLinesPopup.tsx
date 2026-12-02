import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processDistributionProperties = (properties: Record<string, any>): GroupedProperties => {
    // Helper: show '-' for null/undefined/empty string, but keep 0
    const val = (v: any) => (v === null || v === undefined || v === '' ? '-' : v);
    const fmtDate = (v: any) => {
      const raw = typeof v === 'string' ? v.trim() : v;
      if (raw === undefined || raw === null || raw === '') return '-';

      // Numeric epochs (seconds or milliseconds)
      if (typeof raw === 'number') {
        const ms = raw > 1e12 ? raw : raw * 1000; // 13 digits = ms, 10 digits = s
        return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
      }
      if (typeof raw === 'string' && /^\d{10,13}$/.test(raw)) {
        const n = parseInt(raw, 10);
        const ms = raw.length >= 13 ? n : n * 1000;
        return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
      }

      // Fallback: native parser for ISO-like strings
      const parsed = Date.parse(String(raw));
      if (!Number.isNaN(parsed)) {
        return new Date(parsed).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
      }
      return val(raw);
    };

    // Parse any JSON string present in raw_data for supplemental fields
    let extra: Record<string, any> = {};
    try {
      const raw = properties['raw_data'];
      if (typeof raw === 'string' && raw.trim().length) {
        extra = JSON.parse(raw);
      } else if (typeof raw === 'object' && raw) {
        extra = raw as Record<string, any>;
      }
    } catch {
      // ignore parse errors; extra stays empty
    }

    // Build Capacity/Electrical details from the new schema
    const capacity: Record<string, any> = {
      'Hosting Capacity (kW)': val(properties['hosting_capacity_kw']),
      'Voltage (kV)': val(properties['voltage_kv'])
    };

    // Dynamic mapping for raw_data based on utility/owner.
    // 1) normalize utility identifier
    const utilityKey = String(properties['owner_name'] || properties['utility_name'] || '')
      .trim()
      .toLowerCase();

    // 2) per-utility overrides: map raw_data keys -> friendly label
    const UTILITY_KEY_MAPS: Record<string, Record<string, string>> = {
      // examples; extend as needed without touching logic below
      'national_grid': {
        // Voltage/hosting capacity
        local_voltage_kv: 'Local Voltage (kV)',
        local_maximum_hosting_capacity_mw: 'Local Maximum Hosting Capacity (MW)',
        local_minimum_hosting_capacity_mw: 'Local Minimum Hosting Capacity (MW)',
        feeder_min_hc: 'Local Minimum Hosting Capacity (MW)', // alias
        anti_islanding_hosting_capacity_limit_mw: 'Anti-Islanding Hosting Capacity Limit (MW)',

        // DG metrics
        feeder_dg_connected_mw: 'Feeder DG Connected (MW)',
        feeder_dg_in_queue_mw: 'Feeder DG in Queue (MW)',
        feeder_queued_dg: 'Feeder DG in Queue (MW)', // alias
        feeder_dg_connected_since_last_hca_refresh_date_mw: 'Feeder DG Connected Since Last HCA Refresh Date (MW)',
        feeder_dg_connected_in_queue_refresh_date: 'Feeder DG Connected/In Queue Refresh Date',

        // Dates/flags/metadata
        nyiso_load_zone: 'NYISO Load Zone',
        hca_refresh_date: 'HCA Refresh Date',
        substation_backfeed_protection: 'Substation Backfeed Protection',
        operating_company: 'Operating Company',
        notes: 'Notes'
        ,
        // helpful URLs (if provided in raw_data)
        gridforce_feeder_url: 'Gridforce Feeder Url',
        gridforce_substation_url: 'Gridforce Substation Url'
      }
      // add more utilities here
    };

    // 3) default labels for common keys across utilities
    const DEFAULT_KEY_MAP: Record<string, string> = {
      feeder_min_hc: 'Feeder Min HC (kW)',
      feeder_queued_dg: 'Feeder DER in Queue (kW)',
      nyiso_load_zone: 'Load Zone',
      hca_refresh_date: 'HCA Refresh Date',
    };

    // 4) fallback label creator (snake_case → Title Case)
    const toTitle = (k: string) =>
      k
        .replace(/[_\s]+/g, ' ')
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase());

    // 5) produce feeder details dynamically from raw_data
    const feederDetails: Record<string, any> = {};
    const labelMap = { ...(DEFAULT_KEY_MAP || {}), ...(UTILITY_KEY_MAPS[utilityKey] || {}) };
    Object.keys(extra || {}).forEach((key) => {
      // Skip URL helper keys here; we'll apply them to Site Information instead
      if (utilityKey === 'national_grid' && (key === 'gridforce_feeder_url' || key === 'gridforce_substation_url')) {
        return;
      }
      const label = labelMap[key] || toTitle(key);
      const value = extra[key];

      // Special-case: for National Grid, convert feeder/substation URLs to anchors using IDs
      if (utilityKey === 'national_grid') {
        if (key === 'gridforce_feeder_url' && properties['feeder_id']) {
          const href = String(value || '').trim();
          if (href) {
            feederDetails[label] = `<a href="${href}" target="_blank" rel="noopener">${properties['feeder_id']}</a>`;
            return;
          }
        }
        if (key === 'gridforce_substation_url' && properties['substation']) {
          const href = String(value || '').trim();
          if (href) {
            feederDetails[label] = `<a href="${href}" target="_blank" rel="noopener">${properties['substation']}</a>`;
            return;
          }
        }
      }

      // Heuristic: format values for keys that look like dates
      if (label.toLowerCase().includes('date')) {
        feederDetails[label] = fmtDate(value);
      } else if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
        // Generic URL fallback
        feederDetails[label] = `<a href="${value}" target="_blank" rel="noopener">${value}</a>`;
      } else {
        feederDetails[label] = val(value);
      }
    });

    const ownerTitle = properties['owner_name'] ? toTitle(String(properties['owner_name'])) : '-';

    const groups: GroupedProperties = {
      'Site Information': {
        'Feeder Name': val(properties['feeder_name']),
        'Feeder ID': val(properties['feeder_id']),
        'Substation Name': val(properties['substation']),
        'State': val(properties['state']),
        'Owner Name': ownerTitle
      },
      'Capacity Details': capacity,
      'Other Details': feederDetails
    };

    // For National Grid: make Feeder ID/Substation Name clickable using helper URLs
    if (utilityKey === 'national_grid') {
      const feederUrl = String((extra as any)['gridforce_feeder_url'] || '').trim();
      if (feederUrl && properties['feeder_id']) {
        groups['Site Information']['Feeder ID'] = `<a href="${feederUrl}" target="_blank" rel="noopener">${properties['feeder_id']}</a>`;
      }
      const subUrl = String((extra as any)['gridforce_substation_url'] || '').trim();
      if (subUrl && properties['substation']) {
        groups['Site Information']['Substation Name'] = `<a href="${subUrl}" target="_blank" rel="noopener">${properties['substation']}</a>`;
      }
    }

    return removeEmptyGroups(groups);
};

interface DistributionLinesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class DistributionLinesPopup extends BasePopup {
constructor({ feature, lngLat, map }: DistributionLinesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.name || 'Distribution Line Feature',
      processProperties: processDistributionProperties
    });
  }
} 
