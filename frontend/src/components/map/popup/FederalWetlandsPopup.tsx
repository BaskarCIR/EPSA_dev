import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';

export const processFederalWetlandProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Wetland Information': {}
  };
  
  // Add main wetland properties
  if (properties.wetland_type) {
    groups['Wetland Information']['Wetland Type'] = properties.wetland_type;
  }
  if (properties.attribute) {
    groups['Wetland Information']['Attribute'] = properties.attribute;
  }
  if (properties.state) {
    groups['Wetland Information']['State'] = properties.state;
  }

  // Clean up empty groups
  Object.keys(groups).forEach(groupName => {
    if (Object.keys(groups[groupName]).length === 0) {
      delete groups[groupName];
    }
  });

  return groups;
};

interface FederealWetlandPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FederalWetlandPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FederealWetlandPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.wetland_type || 'Federal Wetland Feature',
      processProperties: processFederalWetlandProperties
    });
  }
} 