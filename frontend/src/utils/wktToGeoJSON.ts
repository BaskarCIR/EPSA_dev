/**
 * Converts Well-Known Text (WKT) to GeoJSON
 * This is particularly useful for handling parcel geometries from the ReportAll USA API
 */

import { Feature, Geometry, GeoJsonProperties } from 'geojson';
import wellknown from 'wellknown';

/**
 * Converts a Well-Known Text (WKT) string to a GeoJSON Feature
 * @param wkt The WKT string to convert
 * @returns A GeoJSON Feature object
 */
export function wktToGeoJSON(wkt: string): Feature<Geometry, GeoJsonProperties> {
  try {
    const geometry = wellknown.parse(wkt) as Geometry;
    
    return {
      type: 'Feature',
      geometry,
      properties: {}
    };
  } catch (error) {
    throw new Error(`Failed to parse WKT: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
} 