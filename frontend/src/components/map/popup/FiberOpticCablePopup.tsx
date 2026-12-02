import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processFiberOpticCableProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Cable Information': {}
    };

    // Cable Information Group
    if (properties['type']) {
      groups['Cable Information']['Type'] = properties['type'];
    }
    if (properties['type_inf']) {
      groups['Cable Information']['Type Information'] = properties['type_inf'];
    }
    if (properties['status']) {
      groups['Cable Information']['Status'] = properties['status'];
    }
    
    return removeEmptyGroups(groups);
};

interface FiberOpticCablePopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FiberOpticCablePopup extends BasePopup {
  constructor({ feature, lngLat, map }: FiberOpticCablePopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'Fiber Optic Cable',
      processProperties: processFiberOpticCableProperties
    });
  }
}

