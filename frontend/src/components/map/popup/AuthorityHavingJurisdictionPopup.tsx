import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processAHJProperties = (properties: Record<string, any>): GroupedProperties => {
  const groups: GroupedProperties = {
    'Description': {},
    'Details': {},
    'Area': {}
  };

  // Description based on CDP indication in namelsad
  const namelsad: string | undefined = (properties.namelsad || properties.name || '').toString();
  if (namelsad && namelsad.toUpperCase().includes('CDP')) {
    groups['Description']['Place Type'] = 'This is a Census Designated Place (CDP) and does not belong to a City, Township, or Borough.';
  } else {
    groups['Description']['About this area'] = 'Shows areas where the local authority has jurisdiction to review and approve projects.';
  }

  // Add commonly useful fields if present without assuming schema
  if (properties.name || properties.jurisdiction_name) {
    groups['Details']['Jurisdiction'] = String(properties.name || properties.jurisdiction_name);
  }
  if (namelsad) {
    groups['Details']['Legal Area Description'] = namelsad;
  }
  if (properties.type) {
    groups['Details']['Type'] = String(properties.type);
  }
  if (properties.state || properties.state_code) {
    groups['Details']['State'] = String(properties.state || properties.state_code);
  }
  if (properties.county) {
    groups['Details']['County'] = String(properties.county);
  }
  if (properties.municipality || properties.city) {
    groups['Details']['Municipality'] = String(properties.municipality || properties.city);
  }
  if (properties.website) {
    groups['Details']['Website'] = String(properties.website);
  }

  // Areas (aland/awater) in square meters typically; present as acres if numeric
  const toAcres = (v: any) => {
    const n = Number(v);
    if (!isFinite(n)) return undefined;
    const acres = n * 0.000247105; // m^2 to acres
    return `${acres.toFixed(2)} acres`;
  };
  const landAcres = toAcres(properties.aland);
  const waterAcres = toAcres(properties.awater);
  if (landAcres) groups['Area']['Area of Land'] = landAcres;
  if (waterAcres) groups['Area']['Area of Water'] = waterAcres;

  return removeEmptyGroups(groups);
};

interface AuthorityHavingJurisdictionPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class AuthorityHavingJurisdictionPopup extends BasePopup {
  constructor({ feature, lngLat, map }: AuthorityHavingJurisdictionPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties?.name || feature.properties?.jurisdiction_name || 'Authority Having Jurisdiction',
      processProperties: processAHJProperties
    });
  }
}


