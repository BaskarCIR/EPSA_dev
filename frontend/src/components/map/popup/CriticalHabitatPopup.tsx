import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processCriticalHabitatProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Critical Habitat Information': {},
      'Physical Features': {}
    };

    // Critical Habitat Information
    if (properties['sciname']) {
      groups['Critical Habitat Information']['Scientific Name'] = properties['sciname'];
    }
    if (properties['comname']) {
      groups['Critical Habitat Information']['Common Name'] = properties['comname'];
    }
    if (properties['status']) {
      groups['Critical Habitat Information']['Status'] = properties['status'];
    }
    
    

    // Physical Features Group
    if (properties['shape_area']) {
      groups['Physical Features']['Shape Area'] = properties['shape_area'];
    }
    if (properties['shape_length']) {
      groups['Physical Features']['Shape Length'] = properties['shape_length'];
    }

     // Clean up empty groups
    Object.keys(groups).forEach(groupName => {
      if (Object.keys(groups[groupName]).length === 0) {
        delete groups[groupName];
      }
    });

    return removeEmptyGroups(groups);
};

interface CriticalHabitatPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class CriticalHabitatPopup extends BasePopup {
  constructor({ feature, lngLat, map }: CriticalHabitatPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.comname || 'Critical Habitat Zone',
      processProperties: processCriticalHabitatProperties
    });
  }
} 