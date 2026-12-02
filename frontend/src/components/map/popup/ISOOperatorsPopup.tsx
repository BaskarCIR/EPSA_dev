import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processISOOperatorsProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Site Information': {},
      'Capacity Details': {},
      'Owner and Access Info': {},
      'Data Provider': {}
    };
    
    // Site Information Group
    if (properties['name']) {
      groups['Site Information']['Operator Name'] = properties['name'];
    }
    if (properties['address']) {
      groups['Site Information']['Address'] = properties['address'];
    }
    if (properties['phone']) {
      groups['Site Information']['Phone'] = properties['phone'];
    }
    if (properties['city']) {
      groups['Site Information']['City'] = properties['city'];
    }
    if (properties['county']) {
      groups['Site Information']['County'] = properties['county'];
    }
    if (properties['state']) {
      groups['Site Information']['State'] = properties['state'];
    }
    if (properties['zip']) {
      groups['Site Information']['Zip'] = properties['zip'];
    }


    // Capacity Details Group
    if (properties['peak_load(mw)']) {
      groups['Capacity Details']['Peak Load (MW)'] = properties['peak_load(mw)'];
    }
    if (properties['average_load(mw)']) {
      groups['Capacity Details']['Average Load (MW)'] = properties['average_load(mw)'];
    }
    if (properties['total_capacity_gw']) {
      groups['Capacity Details']['Total Capacity (GW)'] = properties['total_capacity_gw'];
    }
    if (properties['project_count']) {
      groups['Capacity Details']['Projects'] = properties['project_count'];
    }
    if (properties['year']) {
      groups['Capacity Details']['Year'] = properties['year'];
    }
   
    // Owner and Access Info Group
    if (properties['own_type']) {
      groups['Owner and Access Info']['Owner Type'] = properties['own_type'];
    }
    if (properties['public_access']) {
      groups['Owner and Access Info']['Access'] = properties['public_access'];
    }

    // Data Provider Group
    if (properties['data_provider']) {
      groups['Data Provider']['Data Source'] = properties['data_provider'];
    }
    if (properties['data_agg']) {
      groups['Data Provider']['Data Aggregator'] = properties['data_agg'];
    }

    return removeEmptyGroups(groups);
};

interface ISOOperatorsPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class ISOOperatorsPopup extends BasePopup {
  constructor({ feature, lngLat, map }: ISOOperatorsPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.name || 'ISO Operators Feature',
      processProperties: processISOOperatorsProperties
    });
  }
} 