import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processCEJSTEnergyProperties = (_properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Description': {
        'Description' :"This location meets the Climate and Economic Justice Screening Tool's (CEJST) threshold for disadvantage in the Energy Burden category, therefore meets the geographic eligibility for Additional Selection Criteria of the Clean Electricity Low Income Communities Bonus Credit Program."
      },
    };
    return removeEmptyGroups(groups);
};

interface CEJSTEnergyPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class CEJSTEnergyPopup extends BasePopup {
  constructor({ feature, lngLat, map }: CEJSTEnergyPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'Additional Selection Criteria | Geographic Option 1 | CEJST Energy',
      processProperties: processCEJSTEnergyProperties
    });
  }
}