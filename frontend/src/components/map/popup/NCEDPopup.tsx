import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processNCEDProperties = (properties: Record<string, any>): GroupedProperties => {
    const formatValue = (value: any): string => {
      if (value === null || value === undefined || value === -999999 || value === 'NOT AVAILABLE' || value === '0') {
        return '';
      }
      if (typeof value === 'number' && value > 1000000000000) {
        const date = new Date(value);
        return isNaN(date.getTime()) ? 'N/A' : date.toLocaleDateString();
      }
      return String(value);
    };
    const groups: GroupedProperties = {
      'Site Information': {},
      'Easement Details': {},
      'Owner and Access Info': {},
      'Data Provider': {}
    };

    const addIfValid = (group: string, key: string, value: any) => {
      const formatted = formatValue(value);
      if (formatted) {
        groups[group][key] = formatted;
      }
    };

    // Site Information Group
    if (properties['site_name']) {
      groups['Site Information']['Site Name'] = properties['site_name'];
    }
    addIfValid('Site Information', 'Year Established', properties['year_est']); // fix to check weather the year value is zero.
    if (properties['estm_acres']) {
      groups['Site Information']['Total Acres'] = properties['estm_acres'];
    }
    if (properties['county']) {
      groups['Site Information']['County'] = properties['county'];
    }
    if (properties['state']) {
      groups['Site Information']['State'] = properties['state'];
    }
    if (properties['public_access']) {
      groups['Site Information']['Access'] = properties['public_access'];
    }

    // Easement Details Group
    if (properties['esmt_holder_name']) {
      groups['Easement Details']['Easement Holder Name'] = properties['esmt_holder_name'];
    }
    if (properties['esmt_holder_type']) {
      groups['Easement Details']['Easement Holder Type'] = properties['esmt_holder_type'];
    }
    if (properties['esmt_purpose']) {
      groups['Easement Details']['Easement Purpose'] = properties['esmt_purpose'];
    }
    if (properties['gap_code']) {
      groups['Easement Details']['GAP Status'] = properties['gap_code'];
    }

    // Owner and Access Info Group
    if (properties['own_type']) {
      groups['Owner and Access Info']['Owner Type'] = properties['own_type'];
    }
    if (properties['public_access']) {
      groups['Owner and Access Info']['Access'] = properties['public_access'];
    }

    // Data Provider Group
    if (properties['data_provider']) {
      groups['Data Provider']['Data Source'] = properties['data_provider'];
    }
    if (properties['data_agg']) {
      groups['Data Provider']['Data Aggregator'] = properties['data_agg'];
    }

    return removeEmptyGroups(groups);
};

interface NCEDPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class NCEDPopup extends BasePopup {
  constructor({ feature, lngLat, map }: NCEDPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'NCED Feature',
      processProperties: processNCEDProperties
    });
  }
} 