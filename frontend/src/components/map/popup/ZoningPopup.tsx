import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processZoningProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Zoning Information': {},
      'Additional Details': {}
    };

    // Zoning Information Group (from vector tile data)
    if (properties.zone_code) {
      groups['Zoning Information']['Zone Code'] = properties.zone_code;
    }
    if (properties.zone_name) {
      groups['Zoning Information']['Zone Name'] = properties.zone_name;
    }
    if (properties.zone_type) {
      groups['Zoning Information']['Zone Type'] = properties.zone_type;
    }
    if (properties.zone_sub_type) {
      groups['Zoning Information']['Zone Subtype'] = properties.zone_sub_type;
    }

    // Additional Details Group
    if (properties.municipality) {
      groups['Additional Details']['Municipality'] = properties.municipality;
    }
    if (properties.county) {
      groups['Additional Details']['County'] = properties.county;
    }
    if (properties.state) {
      groups['Additional Details']['State'] = properties.state;
    }
    if (properties.jurisdiction) {
      groups['Additional Details']['Jurisdiction'] = properties.jurisdiction;
    }

    return removeEmptyGroups(groups);
};

interface ZoningPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class ZoningPopup extends BasePopup {
  constructor({ feature, lngLat, map }: ZoningPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: `Zoning: ${feature.properties.zone_code || 'Unknown'}`,
      processProperties: processZoningProperties
    });
  }
} 