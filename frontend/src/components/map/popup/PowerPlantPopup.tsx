import { BasePopup, GroupedProperties } from '../BasePopup';

export const processPowerPlantProperties = (properties: Record<string, any>): GroupedProperties => {
    const hasValue = (v: any) => v != null && v !== "" && v !== undefined;
    
    const result: GroupedProperties = {};
    
    // Plant Information
    const plantInfo: Record<string, string> = {};
    if (hasValue(properties.name)) {
      plantInfo['Plant Name'] = String(properties.name);
    }
    if (hasValue(properties.owner)) {
      plantInfo['Owner'] = String(properties.owner);
    }
    if (hasValue(properties.fuel)) {
      plantInfo['Technology'] = String(properties.fuel);
    }
    if (Object.keys(plantInfo).length > 0) {
      result['Plant Information'] = plantInfo;
    }
    
    // Capacity & Operations
    const capacityOps: Record<string, string> = {};
    if (hasValue(properties.capacity_mw)) {
      capacityOps['Capacity'] = `${properties.capacity_mw} MW`;
    }
    if (hasValue(properties.started_year)) {
      capacityOps['Started Year'] = String(properties.started_year);
    }
    if (hasValue(properties.retired_year)) {
      capacityOps['Retired Year'] = String(properties.retired_year);
    }
    if (Object.keys(capacityOps).length > 0) {
      result['Capacity & Operations'] = capacityOps;
    }
    
    // Location
    const location: Record<string, string> = {};
    if (hasValue(properties.State)) {
      location['State'] = String(properties.State);
    }
    if (Object.keys(location).length > 0) {
      result['Location'] = location;
    }
    
    return result;
};

interface PowerPlantPopupProps {
  feature: any;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class PowerPlantPopup extends BasePopup {
  constructor({ feature, lngLat, map }: PowerPlantPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: 'Power Plant',
      processProperties: processPowerPlantProperties
    });
  }
} 