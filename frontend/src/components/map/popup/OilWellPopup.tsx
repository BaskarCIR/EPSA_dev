import { BasePopup, GroupedProperties } from '../BasePopup';

export const processOilWellProperties = (properties: Record<string, any>): GroupedProperties => {
		const safe = (v: any) => (v == null || v === '' ? 'N/A' : String(v));
		return {
			'': {
				'Name': safe(properties.name),
				'Status': safe(properties.status),
				'Operator': safe(properties.operator),
				'Well ID': safe(properties.wellidno),
			},
		};
};

interface OilWellPopupProps {
	feature: any;
	lngLat: mapboxgl.LngLat;
	map: mapboxgl.Map;
}

export class OilWellPopup extends BasePopup {
	constructor({ feature, lngLat, map }: OilWellPopupProps) {
		super({
			feature,
			lngLat,
			map,
			title: 'Oil & Gas Well',
			processProperties: processOilWellProperties
		});
	}
}
