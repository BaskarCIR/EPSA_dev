// RetailTerritoriesPopup.ts
import { GISFeature } from '../GISLayerManager';
import { BasePopupMultiple, GroupedProperties } from '../BasePopupMultiple';
import { removeEmptyGroups } from '../popupUtils';

export const processRetailTerritoriesProperties = (properties: Record<string, any>): GroupedProperties => {
    const formatValue = (value: any): string => {
      if (value === null || value === undefined || value === -999999 || value === 'NOT AVAILABLE') {
        return 'N/A';
      }
      if (typeof value === 'number' && value > 1000000000000) {
        const date = new Date(value);
        return isNaN(date.getTime()) ? 'N/A' : date.toLocaleDateString();
      }
      return String(value);
    };

    const groups: GroupedProperties = {
      'Contact Information': {},
      'Organization Details': {},
      'Industry Information': {},
      'Power Statistics': {},
      'Source Information': {},
    };

     // Organization Details
    if (properties.service_territory_name) {
      groups['Organization Details']['Service Provider'] = formatValue(properties.service_territory_name);
    }
    if (properties.utility_name) {
      groups['Organization Details']['Utility Name'] = formatValue(properties.utility_name);
    }
    if (properties.type) {
      groups['Organization Details']['Type'] = formatValue(properties.type);
    }
    if (properties.holding_company) {
      groups['Organization Details']['Holding Company'] = formatValue(properties.holding_company);
    }
    if (properties.control_area) {
      groups['Organization Details']['Control Area'] = formatValue(properties.control_area);
    }
    if (properties.planning_area) {
      groups['Organization Details']['Planning Area'] = formatValue(properties.planning_area);
    }
    if (properties.regulated) {
      groups['Organization Details']['Regulated'] = formatValue(properties.regulated);
    }

    // Industry Information
    if (properties.customers) {
      groups['Industry Information']['Number of Customers'] = formatValue(properties.customers);
    }


    // // Contact Information
    // if (properties.address) {
    //   groups['Contact Information']['Address'] = formatValue(properties.address);
    // }
    // if (properties.city) {
    //   groups['Contact Information']['City'] = formatValue(properties.city);
    // }
    // if (properties.state) {
    //   groups['Contact Information']['State'] = formatValue(properties.state);
    // }
    // if (properties.zip) {
    //   groups['Contact Information']['ZIP'] = formatValue(properties.zip);
    // }
    // if (properties.telephone) {
    //   groups['Contact Information']['Phone'] = formatValue(properties.telephone);
    // }
    // if (properties.website) {
    //   groups['Contact Information']['Website'] = formatValue(properties.website);
    // }

   
    // Power Statistics
    if (properties.net_generation) {
      groups['Power Statistics']['Net Generation (MWh)'] = formatValue(properties.net_generation);
    }
    if (properties.purchased_power) {
      groups['Power Statistics']['Purchased Power (MWh)'] = formatValue(properties.purchased_power);
    }
    if (properties.net_exchange) {
      groups['Power Statistics']['Net Exchange (MWh)'] = formatValue(properties.net_exchange);
    }
    if (properties.retail_sales_mwh) {
      groups['Power Statistics']['Retail Sales (MWh)'] = formatValue(properties.retail_sales_mwh);
    }
    if (properties.wholesale_sales_mwh) {
      groups['Power Statistics']['Wholesale Sales (MWh)'] = formatValue(properties.wholesale_sales_mwh);
    }
    if (properties.total_sales_mwh) {
      groups['Power Statistics']['Total Sales (MWh)'] = formatValue(properties.total_sales_mwh);
    }
    if (properties.transmission_mwh) {
      groups['Power Statistics']['Transmission (MWh)'] = formatValue(properties.transmission_mwh);
    }
    if (properties.summer_capacity) {
      groups['Power Statistics']['Summer Capacity (MW)'] = formatValue(properties.summer_capacity);
    }
    if (properties.winter_capacity) {
      groups['Power Statistics']['Winter Capacity (MW)'] = formatValue(properties.winter_capacity);
    }
    if (properties.summer_peak) {
      groups['Power Statistics']['Summer Peak (MW)'] = formatValue(properties.summer_peak);
    }
    if (properties.winter_peak) {
      groups['Power Statistics']['Winter Peak (MW)'] = formatValue(properties.winter_peak);
    }

    // Source Information
    if (properties.SOURCE) {
      groups['Source Information']['Source'] = formatValue(properties.SOURCE);
    }
    if (properties.SOURCEDATE) {
      const date = new Date(properties.SOURCEDATE);
      if (!isNaN(date.getTime())) {
        groups['Source Information']['Source Date'] = date.toLocaleDateString();
      }
    }
    if (properties.VAL_METHOD) {
      groups['Source Information']['Validation Method'] = formatValue(properties.VAL_METHOD);
    }
    if (properties.VAL_DATE) {
      const date = new Date(properties.VAL_DATE);
      if (!isNaN(date.getTime())) {
        groups['Source Information']['Validation Date'] = date.toLocaleDateString();
      }
    }
    if (properties.year) {
      groups['Source Information']['Data Year'] = formatValue(properties.year);
    }

    return removeEmptyGroups(groups);
};

interface RetailTerritoriesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
  onSlideChange?: (index: number, feature: any) => void;
}

export class RetailTerritoriesPopup extends BasePopupMultiple {
  constructor({ feature, lngLat, map, onSlideChange }: RetailTerritoriesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties?.service_territory_name || 'Retail Service Territory',
      processProperties: processRetailTerritoriesProperties,
      onSlideChange,
    });
  }
}