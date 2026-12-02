import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processArchaeologicalProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Basic Information': {},
      'Location Details': {},
      'Historic Status': {},
      'Building Counts': {},
      'Boundary Information': {},
      'Source & Metadata': {},
      'Technical Details': {}
    };
    
    // Basic Information
    if (properties.resource_name) {
      groups['Basic Information']['Name'] = properties.resource_name;
    }
    if (properties.resource_type) {
      groups['Basic Information']['Type'] = properties.resource_type;
    }
    if (properties.vicinity) {
      groups['Basic Information']['In Vicinity'] = properties.vicinity;
    }

    // Location Details
    if (properties.address) {
      groups['Location Details']['Street Address'] = properties.address;
    }
    if (properties.city) {
      groups['Location Details']['City'] = properties.city;
    }
    if (properties.county) {
      groups['Location Details']['County'] = properties.county;
    }
    if (properties.state) {
      groups['Location Details']['State'] = properties.state;
    }

    // Historic Status
    if (properties.status) {
      groups['Historic Status']['Registration Status'] = properties.status;
    }
    if (properties['certification_date']) {
      groups['Historic Status']['Listed Date'] = properties.certification_date
    }
    if ('is_nhl' in properties) {
    // Property exists
      if (properties.is_nhl === 'X') {
        groups['Historic Status']['National Historic Landmark'] = 'Yes';
      } else {
        // Property exists but value is not 'X' (e.g., null, 'Null', '')
        groups['Historic Status']['National Historic Landmark'] = 'No';
      }
    } else {
      // Property is missing entirely from the properties object
      groups['Historic Status']['National Historic Landmark'] = 'No'; // Or 'Unknown' or omit?
    }
    // Building Counts
    if (properties.num_of_contri_bldg) {
      groups['Building Counts']['Buildings'] = properties.num_of_contri_bldg;
    }
    if (properties.num_of_contri_obj
) {
      groups['Building Counts']['Objects'] = properties.num_of_contri_obj
;
    }
    if (properties.num_of_contri_sites) {
      groups['Building Counts']['Sites'] = properties.num_of_contri_sites;
    }
    if (properties.num_of_contri_struct) {
      groups['Building Counts']['Structures'] = properties.num_of_contri_struct;
    }


    // Technical Details
    if (properties.property_id) {
      groups['Technical Details']['Property ID'] = properties.property_id;
    }

    return removeEmptyGroups(groups);
};

interface ArchaeologicalPlacesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class ArchaeologicalPlacesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: ArchaeologicalPlacesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.resources_name || 'Archaeological Place',
      processProperties: processArchaeologicalProperties
    });
  }
} 