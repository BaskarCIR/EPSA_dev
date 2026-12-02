import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processBrownfieldsProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Site Information': {},
      'Easement Details': {},
      'Owner and Access Info': {},
      'Data Provider': {}
    };

    // Site Information Group
    if (properties['primary_name']) {
      groups['Site Information']['Name'] = properties['primary_name'];
    }
    if (properties['registry_id']) {
      groups['Site Information'][' EPA Registry Service ID'] = properties['registry_id'];
    }
    if (properties['active_status']) {
      groups['Site Information']['Status'] = properties['active_status'];
    }
    if (properties['huc8_code']) {
      groups['Site Information']['Hydrologic Unit Code'] = properties['huc8_code'];
    }
    if (properties['interest_type']) {
      groups['Site Information']['Interest Type'] = properties['interest_type'];
    }
    if (properties['epa_region_code']) {
      groups['Site Information']['EPA Region Code'] = properties['epa_region_code'];
    }
    if (properties['fac_url']) {
      groups['Site Information']['EPA Facility Registry Profile'] =
        `<a href="${properties['fac_url']}" target="_blank" rel="noopener noreferrer">
          View Facility Report
        </a>`;
    }
    

    // // Easement Details Group
    // if (properties['esmt_holder_name']) {
    //   groups['Easement Details']['Easement Holder Name'] = properties['esmt_holder_name'];
    // }
    // if (properties['esmt_holder_type']) {
    //   groups['Easement Details']['Easement Holder Type'] = properties['esmt_holder_type'];
    // }
    // if (properties['esmt_purpose']) {
    //   groups['Easement Details']['Easement Purpose'] = properties['esmt_purpose'];
    // }
    // if (properties['gap_code']) {
    //   groups['Easement Details']['GAP Status'] = properties['gap_code'];
    // }

    // // Owner and Access Info Group
    // if (properties['own_type']) {
    //   groups['Owner and Access Info']['Owner Type'] = properties['own_type'];
    // }
    // if (properties['public_access']) {
    //   groups['Owner and Access Info']['Access'] = properties['public_access'];
    // }

    // // Data Provider Group
    // if (properties['data_provider']) {
    //   groups['Data Provider']['Data Source'] = properties['data_provider'];
    // }
    // if (properties['data_agg']) {
    //   groups['Data Provider']['Data Aggregator'] = properties['data_agg'];
    // }

    return removeEmptyGroups(groups);
};

interface BrownfieldsPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class BrownfieldsPopup extends BasePopup {
  constructor({ feature, lngLat, map }: BrownfieldsPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'Broadband Feature',
      processProperties: processBrownfieldsProperties
    });
  }
}