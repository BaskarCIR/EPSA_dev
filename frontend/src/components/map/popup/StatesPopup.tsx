// src/StatesPopup.tsx
import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processStatesProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'State Information': {}
    };

    if (properties.name) {
      groups['State Information']['Name'] = properties.name;
    }
    if (properties.state_code) {
      groups['State Information']['Abbreviation'] = properties.state_code;
    }

    return removeEmptyGroups(groups);
};

interface StatesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class StatesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: StatesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.STATE_NAME || 'State',
      processProperties: processStatesProperties
    });
  }
}

// end
