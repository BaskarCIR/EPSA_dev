import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processStateWetlandProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      '': {} // Empty string to remove the header
    };
    
    // Add main wetland properties without grouping
    if (properties.wetland_code) {
      groups['']['Wetland Code'] = properties.wetland_code;
    }
    if (properties.wetland_type) {
      groups['']['Wetland Type'] = properties.wetland_type;
    }
    if (properties.state) {
      groups['']['State'] = properties.state;
    }

    // Add any other available properties, excluding updated_at and similar timestamp fields
    Object.keys(properties).forEach(key => {
      if (!['wetland_code', 'wetland_type', 'state', 'updated_at', 'created_at', 'timestamp'].includes(key.toLowerCase()) && properties[key] !== null && properties[key] !== undefined && properties[key] !== '') {
        groups[''][key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())] = properties[key];
      }
    });

    return removeEmptyGroups(groups);
};

interface StateWetlandPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class StateWetlandPopup extends BasePopup {
  constructor({ feature, lngLat, map }: StateWetlandPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: `State Wetland Information`,
      processProperties: processStateWetlandProperties
    });
  }
} 