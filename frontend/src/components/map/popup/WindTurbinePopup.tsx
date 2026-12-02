import { BasePopup, GroupedProperties } from '../BasePopup';

export const processWindTurbineProperties = (properties: Record<string, any>): GroupedProperties => {
    const hasValue = (v: any) => v != null && v !== "" && v !== undefined;
    
    const result: GroupedProperties = {};
    
    // Turbine Information
    const turbineInfo: Record<string, string> = {};
    if (hasValue(properties.project_name)) {
      turbineInfo['Project Name'] = String(properties.project_name);
    }
    if (hasValue(properties.turbine_manufacturer)) {
      turbineInfo['Manufacturer'] = String(properties.turbine_manufacturer);
    }
    if (hasValue(properties.turbine_model)) {
      turbineInfo['Model'] = String(properties.turbine_model);
    }
    if (Object.keys(turbineInfo).length > 0) {
      result['Turbine Information'] = turbineInfo;
    }
    
    // Specifications
    const specifications: Record<string, string> = {};
    
    // Convert capacity from kW to MW
    const capacityKw = properties.turbine_capacity;
    if (capacityKw != null && !isNaN(Number(capacityKw))) {
      const capacityMw = (Number(capacityKw) / 1000).toFixed(2);
      specifications['Capacity'] = `${capacityMw} MW`;
    }
    
    if (hasValue(properties.hub_height_m)) {
      specifications['Hub Height'] = `${properties.hub_height_m} m`;
    }
    if (hasValue(properties.rotor_diameter)) {
      specifications['Rotor Diameter'] = `${properties.rotor_diameter} m`;
    }
    if (hasValue(properties.rotor_swept_area)) {
      specifications['Rotor Swept Area'] = `${properties.rotor_swept_area} m²`;
    }
    if (hasValue(properties.total_height)) {
      specifications['Total Height'] = `${properties.total_height} m`;
    }
    if (hasValue(properties.project_year)) {
      specifications['Year Installed'] = String(properties.project_year);
    }
    if (Object.keys(specifications).length > 0) {
      result['Specifications'] = specifications;
    }
    
    // Location
    const location: Record<string, string> = {};
    if (hasValue(properties.state)) {
      location['State'] = String(properties.state);
    }
    if (Object.keys(location).length > 0) {
      result['Location'] = location;
    }
    
    return result;
};

interface WindTurbinePopupProps {
  feature: any;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class WindTurbinePopup extends BasePopup {
  constructor({ feature, lngLat, map }: WindTurbinePopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: 'Wind Turbine',
      processProperties: processWindTurbineProperties
    });
  }
}

