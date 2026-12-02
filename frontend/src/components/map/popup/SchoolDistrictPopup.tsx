import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processSchoolDistrictProperties = (properties: Record<string, any>): GroupedProperties => {
    const groups: GroupedProperties = {
      'District Information': {},
      'School Information': {},
      'Address Information': {},
      'Data Provider': {}
    };
    
    // District Information Group
    if (properties['local_education_agency_name']) {
      groups['District Information']['Education Agency Name'] = properties['local_education_agency_name'];
    }
    if (properties['local_education_agency_type']) {
      groups['District Information']['Education Agency Type'] = properties['local_education_agency_type'];
    }
    if (properties['local_education_agency_id']) {
      groups['District Information']['Education Agency ID'] = properties['local_education_agency_id'];
    }
    if (properties['survey_year']) {
      groups['District Information']['Survey Year'] = properties['survey_year'];
    }    
    if (properties['survey_year']) {
      groups['District Information']['Survey Year'] = properties['survey_year'];
    }
   
    

    // School Information Group
    if (properties['school_id']) {
      groups['School Information']['School ID'] = properties['school_id'];
    }
    if (properties['grade_span_low']) {
      groups['School Information']['Grade Span Low'] = properties['grade_span_low'];
    }
    if (properties['grade_span_high']) {
      groups['School Information']['Grade Span High'] = properties['grade_span_high'];
    }
    if (properties['student_membership_count']) {
      groups['School Information']['Student Count'] = properties['student_membership_count'];
    }
    if (properties['teacher_count']) {
      groups['School Information']['Teacher Count'] = properties['teacher_count'];
    }
    if (properties['student_teacher_ratio']) {
      groups['School Information']['Student-Teacher Ratio'] = properties['student_teacher_ratio'];
    }
    if (properties['geographic_locale']) {
      groups['School Information']['Geographic Locale'] = properties['geographic_locale'];
    }

    // Address Information Group
    if (properties['city']) {
      groups['Address Information']['City'] = properties['city'];
    }
    if (properties['street_name']) {
      groups['Address Information']['Access'] = properties['street_name'];
    }
    if (properties['county']) {
      groups['Address Information']['County'] = properties['county'];
    }
    if (properties['state_code']) {
      groups['Address Information']['State'] = properties['state_code'];
    }
    if (properties['zip_code']) {
      groups['Address Information']['Zip Code'] = properties['zip_code'];
    }
    if (properties['phone']) {
      groups['Address Information']['Phone'] = properties['phone'];
    }
    return removeEmptyGroups(groups);
};

interface SchoolDistrictPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class SchoolDistrictPopup extends BasePopup {
  constructor({ feature, lngLat, map }: SchoolDistrictPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties.id || 'School District',
      processProperties: processSchoolDistrictProperties
    });
  }
} 