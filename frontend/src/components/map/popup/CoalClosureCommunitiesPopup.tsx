import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

interface CoalClosureCommunitiesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

// Deprecated - replaced by EnergyCommunityPopup
export class CoalClosureCommunitiesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: CoalClosureCommunitiesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      // Use the full county name (e.g. "Morgan County") as the title
      title: 'Coal Closure Communities',
      processProperties: CoalClosureCommunitiesPopup.processProperties
    });
  }

  private static processProperties(): GroupedProperties {
    const groups: GroupedProperties = {
      'Program Eligibility': {
        'Description':
          "This location is an energy community because it directly adjoins a census tract with a qualifying coal closure or this location is an energy community due to a coal mine closure." 
      },
    };
    return removeEmptyGroups(groups);
  }
}