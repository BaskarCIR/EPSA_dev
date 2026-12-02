import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processEnergyCommunityProperties = (properties: Record<string, any>): GroupedProperties => {
    const symbology = properties?.symbology || '-';
    const description = `Energy community: Brownfield; or MSA/non‑MSA with ≥0.17% fossil‑fuel employment or ≥25% fossil‑fuel tax revenues and above‑national‑average unemployment; or a tract (or adjacent tract) with a post‑1999 coal mine closure or post‑2009 retired coal‑fired unit. Projects here may qualify for the IRA Energy Community bonus credit.`;

    const groups: GroupedProperties = {
      '': {
        Symbology: String(symbology),
      },
      'Program Eligibility': {
        Description: description,
      },
    };
    return removeEmptyGroups(groups);
};

interface EnergyCommunityPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class EnergyCommunityPopup extends BasePopup {
  constructor({ feature, lngLat, map }: EnergyCommunityPopupProps) {
    const status = (feature.properties as any)?.status || 'Energy Community';
    super({
      feature,
      lngLat,
      map,
      title: String(status),
      processProperties: processEnergyCommunityProperties
    });
  }
}


