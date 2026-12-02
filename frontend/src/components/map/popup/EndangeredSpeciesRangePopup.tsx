// EndangeredSpeciesRangePopup.tsx
import { GISFeature } from '../GISLayerManager';
import { BasePopupMultiple, GroupedProperties } from '../BasePopupMultiple';
import { removeEmptyGroups } from '../popupUtils';

export const processEndangeredSpeciesRangeProperties = (properties: Record<string, any>): GroupedProperties => {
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
      'Species Information': {},
      'Conservation Status': {},
      'Geographic Information': {},
    };

    // Species Information
    if (properties.scientific_name) {
      groups['Species Information']['Scientific Name'] = formatValue(properties.scientific_name);
    }
    if (properties.comman_name) {
      groups['Species Information']['Common Name'] = formatValue(properties.comman_name);
    }
    if (properties.species_group) {
      groups['Species Information']['Species Group'] = formatValue(properties.species_group);
    }

    // Conservation Status
    if (properties.esa_listing_status) {
      groups['Conservation Status']['ESA Listing Status'] = formatValue(properties.esa_listing_status);
    }
    if (properties.status_category) {
      groups['Conservation Status']['Status Category'] = formatValue(properties.status_category);
    }
    if (properties.phase) {
      groups['Conservation Status']['Phase'] = formatValue(properties.phase);
    }

    // Geographic Information
    if (properties.address_city) {
      groups['Geographic Information']['City'] = formatValue(properties.address_city);
    }

    return removeEmptyGroups(groups);
};

interface EndangeredSpeciesRangePopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
  onSlideChange?: (index: number, feature: any) => void;
}

export class EndangeredSpeciesRangePopup extends BasePopupMultiple {
  constructor({ feature, lngLat, map, onSlideChange }: EndangeredSpeciesRangePopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: feature.properties?.comman_name || feature.properties?.scientific_name || 'Endangered Species Range',
      processProperties: processEndangeredSpeciesRangeProperties,
      onSlideChange,
    });
  }
}

