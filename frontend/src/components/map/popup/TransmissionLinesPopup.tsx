import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processTransmissionProperties = (properties: Record<string, any>): GroupedProperties => {

    const groups: GroupedProperties = {
      'Basic Information': {},
      'Technical Details': {},
      'Connection Details': {},
      'Industry Classification': {},
      'Source Information': {},
      'System IDs': {}
    };

    // Basic Information Group
    if (properties.id) {
      groups['Basic Information']['ID'] = properties.id;
    }
    if (properties.type) {
      groups['Basic Information']['Type'] = properties.type;
    }
    if (properties.status) {
      groups['Basic Information']['Status'] = properties.status;
    }
    if (properties.owner) {
      groups['Basic Information']['Owner'] = properties.owner;
    }

    // Technical Details Group
    if (properties.voltage) {
      groups['Technical Details']['Voltage'] = `${properties.voltage} kV`;
    }
    if (properties.volt_class) {
      groups['Technical Details']['Voltage Class'] = properties.volt_class;
    }
    if (properties.shape_length) {
      groups['Technical Details']['Length'] = `${Math.round(properties.shape_length)} m`;
    }
    if (properties.inferred) {
      groups['Technical Details']['Inferred'] = properties.inferred;
    }

    // Connection Details Group
    if (properties.sub_1) {
      groups['Connection Details']['Substation 1'] = properties.sub_1;
    }
    if (properties.sub_2) {
      groups['Connection Details']['Substation 2'] = properties.sub_2;
    }

    // // Industry Classification Group
    // if (properties.NAICS_CODE) {
    //   groups['Industry Classification']['NAICS Code'] = properties.NAICS_CODE;
    // }
    // if (properties.NAICS_DESC) {
    //   groups['Industry Classification']['NAICS Description'] = properties.NAICS_DESC;
    // }

    // // Source Information Group
    // if (properties.SOURCE) {
    //   groups['Source Information']['Source'] = properties.SOURCE;
    // }
    // if (properties.SOURCEDATE) {
    //   groups['Source Information']['Source Date'] = formatDate(properties.SOURCEDATE);
    // }
    // if (properties.VAL_METHOD) {
    //   groups['Source Information']['Validation Method'] = properties.VAL_METHOD;
    // }
    // if (properties.VAL_DATE) {
    //   groups['Source Information']['Validation Date'] = formatDate(properties.VAL_DATE);
    // }

    // System IDs Group
    // if (properties.GlobalID) {
    //   groups['System IDs']['Global ID'] = properties.GlobalID;
    // }
    // if (properties.objectid) {
    //   groups['System IDs']['Object ID'] = properties.objectid;
    // }

    return removeEmptyGroups(groups);
};

interface TransmissionLinesPopupProps {
  feature: GISFeature;
  lngLat: mapboxgl.LngLat;
  map: mapboxgl.Map;
}

export class TransmissionLinesPopup extends BasePopup {
  constructor({ feature, lngLat, map }: TransmissionLinesPopupProps) {
    super({
      feature,
      lngLat,
      map,
      title: `Transmission Line ${feature.properties.ID || ''}`,
      processProperties: processTransmissionProperties
    });
  }
} 