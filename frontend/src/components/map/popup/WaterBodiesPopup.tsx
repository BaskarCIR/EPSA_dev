import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processWaterBodiesProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Water Body Information': {}
    };
    
    // Only add specific attributes: id3dhp and featuretypelabel (exclude geom)
    if (properties.id3dhp !== null && properties.id3dhp !== undefined && properties.id3dhp !== '') {
      groups['Water Body Information']['ID'] = String(properties.id3dhp);
    }
    if (properties.featuretypelabel !== null && properties.featuretypelabel !== undefined && properties.featuretypelabel !== '') {
      groups['Water Body Information']['Feature Type Label'] = String(properties.featuretypelabel);
    }

    return removeEmptyGroups(groups);
};

interface WaterBodiesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class WaterBodiesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: WaterBodiesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: `Water Body Information`,
      processProperties: processWaterBodiesProperties
    });
  }
}

