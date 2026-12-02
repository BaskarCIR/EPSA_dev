import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processPersistentPovertyProperties = (_properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Program Eligibility': {
        'Description':
          "This location meets the U.S. Department of Agriculture, Economic Research Service's threshold for Persistent Poverty, therefore meets the geographic eligibility for Additional Selection Criteria of the Clean Electricity Low Income Communities Bonus Credit Program."
      },
    };
    return removeEmptyGroups(groups);
};

interface PersistentPovertyCountyPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class PersistentPovertyCountyPopup extends BasePopup {
  constructor({ feature, lngLat, map }: PersistentPovertyCountyPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'Additional Selection Criteria |  Geographic Option 2 | Persistent Poverty County',
      processProperties: processPersistentPovertyProperties
    });
  }
}