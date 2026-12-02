import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

interface MSASNonOnlyFFEThresholdPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

// Deprecated - replaced by EnergyCommunityPopup
export class MSASNonOnlyFFEThresholdPopup extends BasePopup {
  constructor({ feature, lngLat, map }: MSASNonOnlyFFEThresholdPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'MSAS Non-MSAS FFE Threshold',
      processProperties: MSASNonOnlyFFEThresholdPopup.processProperties
    });
  }

  private static processProperties(): GroupedProperties {
    const groups: GroupedProperties = {
      'Program Eligibility': {
        'Description':
          "This location is non-metropolitan statistical area (non-MSA), only meets the FFE threshold (not an energy community)."
      },
    };
    return removeEmptyGroups(groups);
  }
}