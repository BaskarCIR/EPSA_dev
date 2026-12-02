import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

/**
 * Maps NRI Hail Risk feature properties to GroupedProperties for popup display.
 * Attributes: objectid, nri_id, state, county, stcofips, hail_afreq, hail_rating, nri_ver.
 * geom is omitted from the popup.
 */
export const processHailRiskProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Hail Risk': {}
  };

  const fmt = (v: any): string => {
    if (v == null) return '';
    if (typeof v === 'number') return isFinite(v) ? String(v) : '';
    return String(v).trim();
  };

  if (properties.nri_id != null) groups['Hail Risk']['NRI ID'] = fmt(properties.nri_id);
  if (properties.state != null) groups['Hail Risk']['State'] = fmt(properties.state);
  if (properties.county != null) groups['Hail Risk']['County'] = fmt(properties.county);
  if (properties.stcofips != null) groups['Hail Risk']['FIPS Code'] = fmt(properties.stcofips);
  if (properties.hail_rating != null) groups['Hail Risk']['Hail Rating'] = fmt(properties.hail_rating);
  if (properties.nri_ver != null) groups['Hail Risk']['NRI Version'] = fmt(properties.nri_ver);

  return removeEmptyGroups(groups);
};

interface HailRiskPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class HailRiskPopup extends BasePopup {
  constructor({ feature, lngLat, map }: HailRiskPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties?.hail_rating || (feature.properties?.county ? `Hail Risk – ${feature.properties.county}` : 'Hail Risk'),
      processProperties: processHailRiskProperties
    });
  }
}
