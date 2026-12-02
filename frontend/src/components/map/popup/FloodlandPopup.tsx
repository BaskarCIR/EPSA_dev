import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';

export const processFloodlandProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Flood Zone Information': {},
    'Physical Features': {}
  };
  if (properties['dfirm_id']) groups['Flood Zone Information']['DFIRM ID'] = properties['dfirm_id'];
  if (properties['fld_zone']) groups['Flood Zone Information']['Flood Zone'] = properties['fld_zone'];
  if (properties['zone_subty']) groups['Flood Zone Information']['Zone Subtype'] = properties['zone_subty'];
  if (properties['sfha_tf']) groups['Flood Zone Information']['SFHA'] = properties['sfha_tf'] === true ? 'Yes' : 'No';
  if (properties['state']) groups['Flood Zone Information']['State'] = properties['state'];

  // Clean up empty groups
  Object.keys(groups).forEach(groupName => {
    if (Object.keys(groups[groupName]).length === 0) {
      delete groups[groupName];
    }
  });

  return groups;
};

interface FloodlandPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FloodlandPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FloodlandPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.wetland_type || 'Floodlands Hazard Zone',
      processProperties: processFloodlandProperties
    });
  }
} 