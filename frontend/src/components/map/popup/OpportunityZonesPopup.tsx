import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processOpportunityZonesProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Site Information': {},
      'Easement Details': {},
      'Owner and Access Info': {},
      'Data Provider': {}
    };

    // Site Information Group
    if (properties['name']) {
      groups['Site Information']['Name'] = properties['name'];
    }
    if (properties['ia_qualified']) {
      groups['Site Information']['IA Qualified Status'] = properties['ia_qualified'];
    }
    if (properties['state']) {
      groups['Site Information']['State'] = properties['state'];
    }
    if (properties['county']) {
      groups['Site Information']['County'] = properties['county'];
    }
    if (properties['land_area']) {
      groups['Site Information']['Land Area'] = properties['land_area'];
    }
    if (properties['water_area']) {
      groups['Site Information']['Water Area'] = properties['water_area'];
    }
    if (properties['total_population']) {
      groups['Site Information']['Total Population'] = properties['total_population'];
    }
    if (properties['poverty_rate']) {
      groups['Site Information']['Poverty Rate'] = properties['poverty_rate'];
    }
    if (properties['poverty_rate_qualified']) {
      groups['Site Information']['Poverty Rate Qualified'] = properties['poverty_rate_qualified'];
    }
    

    // Easement Details Group
    if (properties['esmt_holder_name']) {
      groups['Easement Details']['Easement Holder Name'] = properties['esmt_holder_name'];
    }
    if (properties['esmt_holder_type']) {
      groups['Easement Details']['Easement Holder Type'] = properties['esmt_holder_type'];
    }
    if (properties['esmt_purpose']) {
      groups['Easement Details']['Easement Purpose'] = properties['esmt_purpose'];
    }
    if (properties['gap_code']) {
      groups['Easement Details']['GAP Status'] = properties['gap_code'];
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

interface OpportunityZonesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class OpportunityZonesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: OpportunityZonesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'Broadband Feature',
      processProperties: processOpportunityZonesProperties
    });
  }
}