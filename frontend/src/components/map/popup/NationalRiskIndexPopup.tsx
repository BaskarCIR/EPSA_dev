import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';

export const processNationalRiskIndexProperties = (properties: Record<string, any>): GroupedProperties => {
  const formatText = (v: any): string => {
    if (v == null) return '';
    const s = String(v).replace(/_/g, ' ').trim().toLowerCase();
    return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  };
  const formatLabel = (v: string): string => formatText(v);

  const groups: GroupedProperties = {
    'National Risk Index Overview': {},
    'Expected Annual Loss': {},
    'Community Resilience': {},
    'Social Vulnerability': {},
    'Hazard Type Risk Index': {}
  };

  // Overview
  if (properties['county_name']) groups['National Risk Index Overview']['County'] = formatText(properties['county_name']);
  if (properties['state_name']) groups['National Risk Index Overview']['State'] = formatText(properties['state_name']);
  if (properties['national_risk_index_score_composite'] != null) groups['National Risk Index Overview']['NRI Composite Score'] = properties['national_risk_index_score_composite'];
  if (properties['national_risk_index_rating_composite']) groups['National Risk Index Overview']['NRI Composite Rating'] = formatText(properties['national_risk_index_rating_composite']);

  // Expected Annual Loss
  if (properties['expected_annual_loss_score_composite'] != null) groups['Expected Annual Loss']['EAL Composite Score'] = properties['expected_annual_loss_score_composite'];
  if (properties['expected_annual_loss_rating_composite']) groups['Expected Annual Loss']['EAL Composite Rating'] = formatText(properties['expected_annual_loss_rating_composite']);

  // Community Resilience
  if (properties['community_resilience_score'] != null) groups['Community Resilience']['Resilience Score'] = properties['community_resilience_score'];
  if (properties['community_resilience_rating']) groups['Community Resilience']['Resilience Rating'] = formatText(properties['community_resilience_rating']);

  // Social Vulnerability
  if (properties['social_vulnerability_score'] != null) groups['Social Vulnerability']['SoVI Score'] = properties['social_vulnerability_score'];
  if (properties['social_vulnerability_rating']) groups['Social Vulnerability']['SoVI Rating'] = formatText(properties['social_vulnerability_rating']);

  // Hazard Type Risk Index
  Object.keys(properties || {}).forEach((k) => {
    if (k.endsWith('_hazard_type_risk_index_score')) {
      const base = k.replace('_hazard_type_risk_index_score', '');
      const ratingKey = `${base}_hazard_type_risk_index_rating`;
      const label = formatLabel(base);
      const score = properties[k];
      const rating = formatText(properties[ratingKey]);
      if (score != null || rating != null) {
        (groups['Hazard Type Risk Index'] as Record<string, any>)[label] = rating != null ? `${rating} (${score})` : `${score}`;
      }
    }
  });

  // Remove empty groups to match other popups' behavior
  Object.keys(groups).forEach(groupName => {
    if (Object.keys(groups[groupName]).length === 0) {
      delete groups[groupName];
    }
  });

  return groups;
};

interface NationalRiskIndexPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class NationalRiskIndexPopup extends BasePopup {
  constructor({ feature, lngLat, map }: NationalRiskIndexPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.national_risk_index_rating_composite || 'National Risk Index',
      processProperties: processNationalRiskIndexProperties
    });
  }
}


