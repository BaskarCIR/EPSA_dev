import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processDistributionNetworkCoverageProperties = (
  properties: Record<string, any>
): GroupedProperties => {
  const val = (v: unknown) =>
    v === null || v === undefined || v === '' ? 'N/A' : String(v);

  const provider =
    properties.utility_name ??
    properties.owner_name ??
    properties.company_name ??
    properties.name ??
    properties.utility;

  const groups: GroupedProperties = {
    'Utility Coverage': {
      'Utility / Service Provider': val(provider),
      State: val(properties.state ?? properties.state_code),
    },
    'Hosting Capacity': {},
  };

  if (properties.hosting_capacity_kw != null && properties.hosting_capacity_kw !== '') {
    groups['Hosting Capacity']['Hosting Capacity (kW)'] = val(properties.hosting_capacity_kw);
  }
  if (properties.voltage_kv != null && properties.voltage_kv !== '') {
    groups['Hosting Capacity']['Voltage (kV)'] = val(properties.voltage_kv);
  }
  if (properties.feeder_name) {
    groups['Hosting Capacity']['Feeder Name'] = val(properties.feeder_name);
  }
  if (properties.feeder_id) {
    groups['Hosting Capacity']['Feeder ID'] = val(properties.feeder_id);
  }
  if (properties.substation) {
    groups['Hosting Capacity']['Substation'] = val(properties.substation);
  }

  return removeEmptyGroups(groups);
};

interface DistributionNetworkCoveragePopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class DistributionNetworkCoveragePopup extends BasePopup {
  constructor({ feature, lngLat, map }: DistributionNetworkCoveragePopupProps) {
    const titleName =
      feature.properties?.utility_name ??
      feature.properties?.owner_name ??
      feature.properties?.name;
    super({
      feature,
      lngLat,
      map,
      title: titleName ? String(titleName) : 'Distribution Network Coverage',
      processProperties: processDistributionNetworkCoverageProperties,
    });
  }
}
