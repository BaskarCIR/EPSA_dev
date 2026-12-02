import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processCountiesProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'County Information': {}
    };

    if (properties.county_name) {
      groups['County Information']['County Name'] = properties.county_name;
    }
    if (properties.state_name) {
      groups['County Information']['State'] = properties.state_name;
    }
    if (properties.state_abbreviation) {
      groups['County Information']['State Abbreviation'] = properties.state_abbreviation;
    }

    return removeEmptyGroups(groups);
};

interface CountiesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class CountiesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: CountiesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the county name as the title
      title: feature.properties.county_name || feature.properties.NAME || 'County',
      processProperties: processCountiesProperties
    });
  }
}