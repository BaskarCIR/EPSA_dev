import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

interface MSASNonEnergyCommunitiesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

// Deprecated - replaced by EnergyCommunityPopup
export class MSASNonEnergyCommunitiesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: MSASNonEnergyCommunitiesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'MSAS Non-MSAS Energy Communities',
      processProperties: MSASNonEnergyCommunitiesPopup.processProperties
    });
  }

  private static processProperties(): GroupedProperties {
    const groups: GroupedProperties = {
      'Program Eligibility': {
        'Description':
          "This location is non-metropolitan statistical area (non-MSA), and is a energy community, as it meets both the Fossil Fuel Employment (FFE) threshold and the unemployment rate requirement."
      },
    };
    return removeEmptyGroups(groups);
  }
}