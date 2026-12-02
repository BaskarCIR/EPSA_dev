import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processNaturalGasProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Pipeline Details': {}
    };

    if (properties.typepipe) {
      groups['Pipeline Details']['Type'] = properties.typepipe;
    }
    if (properties.operator) {
      groups['Pipeline Details']['Operator'] = properties.operator;
    }
    if (properties.status) {
      groups['Pipeline Details']['Status'] = properties.status;
    }

    return removeEmptyGroups(groups);
};

interface NaturalGasPipelinesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class NaturalGasPipelinesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: NaturalGasPipelinesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: `${feature.properties.typepipe || 'Pipeline'}`,
      processProperties: processNaturalGasProperties
    });
  }
}