import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processSubstationsProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Substation Details': {},
    };

    // Order: name, substation (type), operator, frequency, max_volt, min_volt
    groups['Substation Details']['Name'] = (properties['name'] ?? '-') as string;

    {
      const substationType = properties['substation'] ?? properties['substation_type'] ?? properties['type'];
      groups['Substation Details']['Substation Type'] = (substationType ?? '-') as string;
    }

    groups['Substation Details']['Operator'] = (properties['operator'] ?? properties['owner'] ?? '-') as string;

    {
      const freq = properties['frequency'] ?? properties['freq'] ?? properties['freq_hz'];
      groups['Substation Details']['Frequency (Hz)'] = (freq ?? '-') as string;
    }

    groups['Substation Details']['Max Voltage'] = (
      properties['max_volt'] !== undefined && properties['max_volt'] !== null && properties['max_volt'] !== ''
        ? String(properties['max_volt']) + ' kV'
        : '-'
    );
    groups['Substation Details']['Min Voltage'] = (
      properties['min_volt'] !== undefined && properties['min_volt'] !== null && properties['min_volt'] !== ''
        ? String(properties['min_volt']) + ' kV'
        : '-'
    );

    return removeEmptyGroups(groups);
};

interface SubstationsPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class SubstationsPopup extends BasePopup {
  constructor({ feature, lngLat, map }: SubstationsPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.name || 'Substation Feature',
      processProperties: processSubstationsProperties
    });
  }
} 