import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

const capitalizeWords = (text: string): string => {
  if (!text) return '';
  return text
    .toString()
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (m) => m.toUpperCase())
    .trim();
};

const pickCategory = (props: Record<string, any>): string => {
  const candidates = [
    'hazard_class',
    'hazard',
    'class',
    'category',
    'rating',
    'level',
    'risk_level',
  ];
  for (const key of candidates) {
    if (props[key] != null && String(props[key]).length > 0) {
      return capitalizeWords(String(props[key]));
    }
  }
  return 'Earthquake Hazard';
};

export const processEarthquakeHazardProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Earthquake Hazard': {}
  };

  // Specific columns provided by the user
  const riskLevel = properties['risk_level'];
  if (riskLevel !== null && riskLevel !== undefined && String(riskLevel).length > 0) {
    groups['Earthquake Hazard']['Risk Level'] = capitalizeWords(String(riskLevel));
  }

  const lowCont = properties['low_cont'];
  if (lowCont !== null && lowCont !== undefined && String(lowCont).length > 0) {
    (groups['Earthquake Hazard'] as any)['Low Cont'] = typeof lowCont === 'number' ? lowCont : String(lowCont);
  }

  const highCont = properties['high_cont'];
  if (highCont !== null && highCont !== undefined && String(highCont).length > 0) {
    (groups['Earthquake Hazard'] as any)['High Cont'] = typeof highCont === 'number' ? highCont : String(highCont);
  }

  const rangeCont = properties['range_cont'];
  if (rangeCont !== null && rangeCont !== undefined && String(rangeCont).length > 0) {
    (groups['Earthquake Hazard'] as any)['Range Cont'] = typeof rangeCont === 'number' ? rangeCont : String(rangeCont);
  }

  return removeEmptyGroups(groups);
};

interface EarthquakeHazardPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class EarthquakeHazardPopup extends BasePopup {
  constructor({ feature, lngLat, map }: EarthquakeHazardPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: pickCategory(feature.properties) || 'Earthquake Hazard',
      processProperties: processEarthquakeHazardProperties
    });
  }
}


