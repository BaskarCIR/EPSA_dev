import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processFccFmStationsProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Station Information': {},
      'Technical Details': {},
      'Location Information': {}
    };

    // Station Information Group
    if (properties['name']) {
      groups['Station Information']['Name'] = properties['name'];
    }
    if (properties['call_sign']) {
      groups['Station Information']['Call Sign'] = properties['call_sign'];
    }
    if (properties['facility_id'] !== undefined && properties['facility_id'] !== null) {
      groups['Station Information']['Facility ID'] = properties['facility_id'];
    }
    if (properties['licensee']) {
      groups['Station Information']['Licensee'] = properties['licensee'];
    }
    if (properties['status']) {
      groups['Station Information']['Status'] = properties['status'];
    }

    // Technical Details Group
    if (properties['frequency_mhz'] !== undefined && properties['frequency_mhz'] !== null) {
      groups['Technical Details']['Frequency'] = `${properties['frequency_mhz']} MHz`;
    }
    if (properties['channel_number'] !== undefined && properties['channel_number'] !== null) {
      groups['Technical Details']['Channel Number'] = properties['channel_number'];
    }
    if (properties['channel_class']) {
      groups['Technical Details']['Channel Class'] = properties['channel_class'];
    }
    if (properties['power_v_kw'] !== undefined && properties['power_v_kw'] !== null) {
      groups['Technical Details']['Power (Vertical)'] = `${properties['power_v_kw']} kW`;
    }
    if (properties['power_h_kw'] !== undefined && properties['power_h_kw'] !== null) {
      groups['Technical Details']['Power (Horizontal)'] = `${properties['power_h_kw']} kW`;
    }
    if (properties['haat_m'] !== undefined && properties['haat_m'] !== null) {
      groups['Technical Details']['HAAT (Meters)'] = `${properties['haat_m']} m`;
    }
    if (properties['haat_ft'] !== undefined && properties['haat_ft'] !== null) {
      groups['Technical Details']['HAAT (Feet)'] = `${properties['haat_ft']} ft`;
    }
    if (properties['service_contour_url']) {
      const serviceContourUrl = String(properties['service_contour_url']).trim();
      if (serviceContourUrl) {
        // Check if it's a URL and format as hyperlink
        if (/^https?:\/\//i.test(serviceContourUrl)) {
          groups['Technical Details']['Service Contour URL'] = `<a href="${serviceContourUrl}" target="_blank" rel="noopener">${serviceContourUrl}</a>`;
        } else {
          groups['Technical Details']['Service Contour URL'] = serviceContourUrl;
        }
      }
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

interface FccFmStationsPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FccFmStationsPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FccFmStationsPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: (feature.properties.call_sign || feature.properties.name || 'FM Station') as string,
      processProperties: processFccFmStationsProperties
    });
  }
}

