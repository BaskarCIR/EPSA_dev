import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processCategory1Properties = (_properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Description': {
        'Description' : "This location meets the New Market Tax Credit Program's thresholds for low income, therefore meets the geographic eligibility requirement for Category 1 of the 48e Low Income Communities Bonus Credit Program."
      },
    };
    return removeEmptyGroups(groups);
};

interface Category1EligibilityPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class Category1EligibilityPopup extends BasePopup {
  constructor({ feature, lngLat, map }: Category1EligibilityPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'Category 1 Eligibility',
      processProperties: processCategory1Properties
    });
  }
}