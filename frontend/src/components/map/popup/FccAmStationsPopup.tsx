import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processFccAmStationsProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Station Information': {},
      'Frequency & Power': {},
      'Location Information': {}
    };

    // Station Information Group
    if (properties['name']) {
      groups['Station Information']['Name'] = properties['name'];
    }
    if (properties['call_sign']) {
      groups['Station Information']['Call Sign'] = properties['call_sign'];
    }
    if (properties['facility_id']) {
      groups['Station Information']['Facility ID'] = properties['facility_id'];
    }
    if (properties['licensee']) {
      groups['Station Information']['Licensee'] = properties['licensee'];
    }
    if (properties['status']) {
      groups['Station Information']['Status'] = properties['status'];
    }

    // Frequency & Power Group
    if (properties['frequency_khz'] !== undefined && properties['frequency_khz'] !== null) {
      groups['Frequency & Power']['Frequency'] = `${properties['frequency_khz']} kHz`;
    }
    if (properties['header_hours']) {
      groups['Frequency & Power']['Header Hours'] = properties['header_hours'];
    }
    
    // Daytime Power & Towers
    if (properties['power_kw_day'] !== undefined && properties['power_kw_day'] !== null) {
      groups['Frequency & Power']['Power (Day)'] = `${properties['power_kw_day']} kW`;
    }
    if (properties['towers_day'] !== undefined && properties['towers_day'] !== null) {
      groups['Frequency & Power']['Towers (Day)'] = properties['towers_day'];
    }
    
    // Nighttime Power & Towers
    if (properties['power_kw_night'] !== undefined && properties['power_kw_night'] !== null) {
      groups['Frequency & Power']['Power (Night)'] = `${properties['power_kw_night']} kW`;
    }
    if (properties['towers_night'] !== undefined && properties['towers_night'] !== null) {
      groups['Frequency & Power']['Towers (Night)'] = properties['towers_night'];
    }
    
    // Unlimited Power & Towers
    if (properties['power_kw_unlimited'] !== undefined && properties['power_kw_unlimited'] !== null) {
      groups['Frequency & Power']['Power (Unlimited)'] = `${properties['power_kw_unlimited']} kW`;
    }
    if (properties['towers_unlimited'] !== undefined && properties['towers_unlimited'] !== null) {
      groups['Frequency & Power']['Towers (Unlimited)'] = properties['towers_unlimited'];
    }

    // Location Information Group
    if (properties['city']) {
      groups['Location Information']['City'] = properties['city'];
    }
    if (properties['state']) {
      groups['Location Information']['State'] = properties['state'];
    }

    return removeEmptyGroups(groups);
};

interface FccAmStationsPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FccAmStationsPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FccAmStationsPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: (feature.properties.call_sign || feature.properties.name || 'AM Station') as string,
      processProperties: processFccAmStationsProperties
    });
  }
}

