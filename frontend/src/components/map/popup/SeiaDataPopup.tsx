import { GISFeature } from '../GISLayerManager';
import { BasePopup, GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

export const processSeiaDataProperties = (properties: Record<string, any>): GroupedProperties => {
    // Helper: show '-' for null/undefined/empty string, but keep 0
    const val = (v: any) => (v === null || v === undefined || v === '' ? '-' : String(v));

    // Group properties into logical sections
    const groups: GroupedProperties = {
        'Basic Information': {
            'ID': val(properties['id']),
            'Name': val(properties['name']),
            'Plant Name': val(properties['plant_name']),
            'Status': val(properties['status_simple']),
            'Status Detail': val(properties['status_detail']),
            'Entity Type': val(properties['entity_type']),
            'Sector Name': val(properties['sector_name'])
        },
        'Location': {
            'Street Address': val(properties['street_address']),
            'City': val(properties['city']),
            'State': val(properties['state']),
            'County': val(properties['county']),
            'Zip': val(properties['zip']),
            'Latitude': val(properties['latitude']),
            'Longitude': val(properties['longitude'])
        },
        'Technology Details': {
            'Technology': val(properties['technology']),
            'Module Technology': val(properties['module_technology']),
            'CSP Technology': val(properties['csp_technology']),
            'Tracker Type': val(properties['tracker_type']),
            'Bifacial': val(properties['bifacial']),
            'Tilt Angle': val(properties['tilt_angle']),
            'Azimuth Angle': val(properties['azimuth_angle'])
        },
        'Capacity': {
            'DC Nameplate Capacity (MW)': val(properties['dc_nameplate_capacity_mw']),
            'AC Nameplate Capacity (MW)': val(properties['ac_nameplate_capacity_mw']),
            'Storage Energy Capacity (MWh)': val(properties['storage_energy_capacity_mwh']),
            'Has Direct Storage': val(properties['has_direct_storage'])
        },
        'Grid Connection': {
            'Grid Voltage (kV)': val(properties['grid_voltage_k_v']),
            'Grid 2 Voltage (kV)': val(properties['grid_2_voltage_k_v']),
            'Grid 3 Voltage (kV)': val(properties['grid_3_voltage_k_v']),
            'Transmission or Distribution System Owner': val(properties['transmission_or_distribution_system_owner']),
            'Balancing Authority Code': val(properties['balancing_authority_code'])
        },
        'Ownership & Utility': {
            'Owner Name': val(properties['owner_name']),
            'Utility Name': val(properties['utility_name']),
            'Net Metering Agreement': val(properties['net_metering_agreement']),
            'Virtual Net Metering Agreement': val(properties['virtual_net_metering_agreement']),
            'FERC QF': val(properties['ferc_qf'])
        },
        'Political Districts': {
            'Congressional District': val(properties['congressional_district']),
            'Upper District': val(properties['upper_district']),
            'Lower District': val(properties['lower_district']),
            'Upper Description': val(properties['upper_description']),
            'Lower Description': val(properties['lower_description'])
        },
        'Timeline': {
            'First Reported Year': val(properties['first_reportedear']),
            'First Reported Month': val(properties['first_reported_month']),
            'Operating Year': val(properties['operatingear']),
            'Operating Month': val(properties['operating_month']),
            'Expected Online Year (Original)': val(properties['expected_onlineear_original']),
            'Expected Online Year (Current)': val(properties['expected_onlineear_current']),
            'Expected Online Month (Original)': val(properties['expected_online_month_original']),
            'Expected Online Month (Current)': val(properties['expected_online_month_current'])
        }
    };

    return removeEmptyGroups(groups);
};

interface SeiaDataPopupProps {
    feature: GISFeature;
    lngLat: mapboxgl.LngLat;
    map: mapboxgl.Map;
}

export class SeiaDataPopup extends BasePopup {
    constructor({ feature, lngLat, map }: SeiaDataPopupProps) {
        super({
            feature,
            lngLat,
            map,
            title: feature.properties.name || feature.properties.plant_name || feature.properties.id || 'SEIA Data Feature',
            processProperties: processSeiaDataProperties
        });
    }
}

