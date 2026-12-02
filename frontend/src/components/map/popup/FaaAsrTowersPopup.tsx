import { BasePopup, GroupedProperties } from '../BasePopup';
import { GISFeature } from '../GISLayerManager';
import { removeEmptyGroups } from '../popupUtils';

export const processFaaAsrTowersProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'Tower Information': {},
      'FAA Information': {},
      'Structure Information': {},
      'Location Information': {},
      'Owner Information': {},
      'Contact Information': {},
      'Additional Details': {}
    };

    // Tower Information Group
    if (properties['asr_id']) {
      groups['Tower Information']['ASR ID'] = properties['asr_id'];
    }
    if (properties['registration_number']) {
      groups['Tower Information']['Registration Number'] = properties['registration_number'];
    }
    if (properties['file_number']) {
      groups['Tower Information']['File Number'] = properties['file_number'];
    }
    if (properties['status']) {
      groups['Tower Information']['Status'] = properties['status'];
    }
    if (properties['structure_type']) {
      groups['Tower Information']['Structure Type'] = properties['structure_type'];
    }

    // FAA Information Group
    if (properties['faa_study']) {
      groups['FAA Information']['FAA Study'] = properties['faa_study'];
    }
    if (properties['faa_issue_date']) {
      groups['FAA Information']['FAA Issue Date'] = properties['faa_issue_date'];
    }
    if (properties['faa_circular']) {
      groups['FAA Information']['FAA Circular'] = properties['faa_circular'];
    }
    if (properties['faa_chapters']) {
      groups['FAA Information']['FAA Chapters'] = properties['faa_chapters'];
    }

    // Structure Information Group
    if (properties['site_elevation_m'] !== undefined && properties['site_elevation_m'] !== null) {
      groups['Structure Information']['Site Elevation'] = `${properties['site_elevation_m']} m`;
    }
    if (properties['height_of_structure_m'] !== undefined && properties['height_of_structure_m'] !== null) {
      groups['Structure Information']['Height of Structure'] = `${properties['height_of_structure_m']} m`;
    }
    if (properties['overall_height_agl_m'] !== undefined && properties['overall_height_agl_m'] !== null) {
      groups['Structure Information']['Overall Height AGL'] = `${properties['overall_height_agl_m']} m`;
    }
    if (properties['overall_height_amsl_m'] !== undefined && properties['overall_height_amsl_m'] !== null) {
      groups['Structure Information']['Overall Height AMSL'] = `${properties['overall_height_amsl_m']} m`;
    }

    // Location Information Group
    if (properties['structure_address']) {
      groups['Location Information']['Address'] = properties['structure_address'];
    }
    if (properties['structure_city']) {
      groups['Location Information']['City'] = properties['structure_city'];
    }
    if (properties['structure_county']) {
      groups['Location Information']['County'] = properties['structure_county'];
    }
    if (properties['structure_coordinates_raw']) {
      groups['Location Information']['Coordinates (Raw)'] = properties['structure_coordinates_raw'];
    }

    // Owner Information Group
    if (properties['owner_name']) {
      groups['Owner Information']['Name'] = properties['owner_name'];
    }
    if (properties['owner_address']) {
      groups['Owner Information']['Address'] = properties['owner_address'];
    }
    if (properties['owner_phone']) {
      groups['Owner Information']['Phone'] = properties['owner_phone'];
    }
    if (properties['owner_email']) {
      groups['Owner Information']['Email'] = properties['owner_email'];
    }

    // Contact Information Group
    if (properties['contact_name']) {
      groups['Contact Information']['Name'] = properties['contact_name'];
    }
    if (properties['contact_address']) {
      groups['Contact Information']['Address'] = properties['contact_address'];
    }
    if (properties['contact_phone']) {
      groups['Contact Information']['Phone'] = properties['contact_phone'];
    }
    if (properties['contact_email']) {
      groups['Contact Information']['Email'] = properties['contact_email'];
    }
    if (properties['remarks']) {
      groups['Additional Details']['Remarks'] = properties['remarks'];
    }

    return removeEmptyGroups(groups);
};

interface FaaAsrTowersPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class FaaAsrTowersPopup extends BasePopup {
  constructor({ feature, lngLat, map }: FaaAsrTowersPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: (feature.properties.asr_id || feature.properties.registration_number || 'ASR Tower') as string,
      processProperties: processFaaAsrTowersProperties
    });
  }
}

