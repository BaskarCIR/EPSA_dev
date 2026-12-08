import * as turf from '@turf/turf';
import type { Feature, FeatureCollection } from 'geojson';

/** 1-mile outward buffer from the project AOI (matches backend PostGIS clip). */
export function oneMileAoiBufferFeature(aoiFeatures: Feature[]): Feature | null {
  if (!aoiFeatures?.length) return null;
  const fc: FeatureCollection = { type: 'FeatureCollection', features: aoiFeatures };
  const buffered = turf.buffer(fc, 1, { units: 'miles', steps: 64 });
  if (buffered?.type === 'FeatureCollection' && buffered.features.length > 0) {
    return buffered.features[0];
  }
  return null;
}

export function oneMileAoiBufferCollection(aoiFeatures: Feature[]): FeatureCollection {
  const feature = oneMileAoiBufferFeature(aoiFeatures);
  return {
    type: 'FeatureCollection',
    features: feature ? [feature] : [],
  };
}