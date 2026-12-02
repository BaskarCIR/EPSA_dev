import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processBroadbandProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Service Information': {},
      'Data Provider': {}
    };

    // Data Provider Group
    if (properties['brand_name']) {
      groups['Data Provider']['Brand Name'] = properties['brand_name'];
    }
	if (properties['location_id']) {
		groups['Data Provider']['Location ID'] = properties['location_id'];
	}
	if (properties['state']) {
		groups['Data Provider']['State'] = properties['state'];
	}
   
    // Service Information Group
    if (properties['technology']) {
		const code = properties['technology'];
		// FCC technology codes; the layer is fiber (50), the older broadband layer was cable (40).
		const technologies: Record<string, string> = {
			'10': 'Copper Wire',
			'40': 'Hybrid Fiber-Coaxial (HFC)',
			'50': 'Fiber to the Premises',
			'60': 'Satellite',
			'70': 'Licensed Fixed Wireless',
		};
		const label = technologies[String(code)];
		if (label) groups['Service Information']['Technology'] = label;
    }
	if (properties['business_residential_code']) {
		const code = properties['business_residential_code'];
		switch (code) {
			case 'B':
				groups['Service Information']['Service Type'] = 'Business';
				break;
			case 'R':
				groups['Service Information']['Service Type'] = 'Residential';
				break;
			case 'X':
				groups['Service Information']['Service Type'] = 'Business and Residential';
				break;
		}
    }
    if (properties['max_advertised_download_speed']) {
      groups['Service Information']['Max Download Speed (Mbps)'] = properties['max_advertised_download_speed'];
    }
    if (properties['max_advertised_upload_speed']) {
      groups['Service Information']['Max Upload Speed (Mbps)'] = properties['max_advertised_upload_speed'];
    }
    if (properties['low_latency']) {
      const code = properties['low_latency'];
      switch (code) {
        case '1':
          groups['Service Information']['Latency'] = 'Low Latency';
          break;
        case '0':
          groups['Service Information']['Latency'] = 'High Latency';
          break;
      }
	}
    return removeEmptyGroups(groups);
};

interface BroadbandPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class BroadbandPopup extends BasePopup {
  constructor({ feature, lngLat, map }: BroadbandPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'Broadband Feature',
      processProperties: processBroadbandProperties
    });
  }
} 