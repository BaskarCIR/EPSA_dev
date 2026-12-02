import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processOpenInfraMapProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Basic Information': {},
    'Technical Details': {},
    'Location Info': {},
    'Source Information': {}
  };

  // Basic Information Group
  if (properties.name) {
    groups['Basic Information']['Name'] = properties.name;
  }
  if (properties.operator) {
    groups['Basic Information']['Operator'] = properties.operator;
  }
  if (properties.operator_type) {
    groups['Basic Information']['Operator Type'] = properties.operator_type;
  }
  if (properties.status) {
    groups['Basic Information']['Status'] = properties.status;
  }

  // Technical Details Group
  if (properties.voltage) {
    groups['Technical Details']['Voltage'] = `${parseFloat(properties.voltage).toFixed(0)} kV`;
  }
  if (properties.frequency) {
    groups['Technical Details']['Frequency'] = `${properties.frequency} Hz`;
  }
  if (properties.cables) {
    groups['Technical Details']['Cables'] = properties.cables;
  }
  if (properties.circuits) {
    groups['Technical Details']['Circuits'] = properties.circuits;
  }
  if (properties.output) {
    const output = parseFloat(properties.output);
    groups['Technical Details']['Power Output'] = `${output.toFixed(2)} MW`;
  }
  if (properties.source) {
    groups['Technical Details']['Generation Type'] = properties.source;
  }

  // Location Info Group
  if (properties.location) {
    groups['Location Info']['Location'] = properties.location;
  }
  if (properties.country) {
    groups['Location Info']['Country'] = properties.country;
  }
  if (properties.region) {
    groups['Location Info']['Region'] = properties.region;
  }

  // Source Information Group
  if (properties.source_ref) {
    groups['Source Information']['Source Reference'] = properties.source_ref;
  }
  if (properties.ref) {
    groups['Source Information']['Reference'] = properties.ref;
  }

  return removeEmptyGroups(groups);
};

interface OpenInfraMapPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class OpenInfraMapPopup extends BasePopup {
  constructor({ feature, lngLat, map }: OpenInfraMapPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: OpenInfraMapPopup.getTitle(feature),
      processProperties: processOpenInfraMapProperties
    });
  }

  private static getTitle(feature: GISFeature): string {
    const sourceLayer = feature.layer['source-layer'];
    const name = feature.properties.name || '';
    
    switch (sourceLayer) {
      case 'power_substation':
        return `Substation${name ? `: ${name}` : ''}`;
      case 'power_plant':
        return `Power Plant${name ? `: ${name}` : ''}`;
      case 'power_generator':
        return `Power Generator${name ? `: ${name}` : ''}`;
      case 'power_line':
        return `Power Line${name ? `: ${name}` : ''}`;
      default:
        return 'Power Infrastructure';
    }
  }
} 