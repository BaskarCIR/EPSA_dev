import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processFaaObstaclesProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Obstacle Information': {},
      'Height Information': {},
      'Technical Details': {},
      'Location Information': {}
    };

    // Obstacle Information Group
    if (properties['name']) {
      groups['Obstacle Information']['Name'] = properties['name'];
    }
    if (properties['study_number']) {
      groups['Obstacle Information']['Study Number'] = properties['study_number'];
    }
    if (properties['obstacle_type']) {
      groups['Obstacle Information']['Obstacle Type'] = properties['obstacle_type'];
    }
    if (properties['location']) {
      groups['Obstacle Information']['Location'] = properties['location'];
    }

    // Height Information Group
    if (properties['agl_height_ft']) {
      groups['Height Information']['Height AGL (Feet)'] = properties['agl_height_ft'];
    }
    if (properties['agl_height_m']) {
      groups['Height Information']['Height AGL (Meters)'] = properties['agl_height_m'];
    }
    if (properties['amsl_height_ft']) {
      groups['Height Information']['Height AMSL (Feet)'] = properties['amsl_height_ft'];
    }
    if (properties['amsl_height_m']) {
      groups['Height Information']['Height AMSL (Meters)'] = properties['amsl_height_m'];
    }

    // Technical Details Group
    if (properties['lighting']) {
      groups['Technical Details']['Lighting'] = properties['lighting'];
    }
    if (properties['marking']) {
      groups['Technical Details']['Marking'] = properties['marking'];
    }
    if (properties['accuracy']) {
      groups['Technical Details']['Accuracy'] = properties['accuracy'];
    }
    if (properties['horizontal_accuracy_class']) {
      groups['Technical Details']['Horizontal Accuracy Class'] = properties['horizontal_accuracy_class'];
    }
    if (properties['horizontal_accuracy_ft'] !== undefined && properties['horizontal_accuracy_ft'] !== null) {
      groups['Technical Details']['Horizontal Accuracy'] = `${properties['horizontal_accuracy_ft']} ft`;
    }
    if (properties['vertical_accuracy_class']) {
      groups['Technical Details']['Vertical Accuracy Class'] = properties['vertical_accuracy_class'];
    }
    if (properties['vertical_accuracy_ft'] !== undefined && properties['vertical_accuracy_ft'] !== null) {
      groups['Technical Details']['Vertical Accuracy'] = `${properties['vertical_accuracy_ft']} ft`;
    }
    return removeEmptyGroups(groups);
};

interface FaaObstaclesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FaaObstaclesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FaaObstaclesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: (feature.properties.name || feature.properties.study_number || feature.properties.obstacle_type || 'FAA Obstacle') as string,
      processProperties: processFaaObstaclesProperties
    });
  }
}

