/** Shared hurricane map helpers for report map layers and screenshot capture. */

import type {
  ExpressionSpecification,
  FilterSpecification,
  LinePaint,
  Map as MapboxMap,
} from 'mapbox-gl';

export const HURRICANE_LINE_WIDTH = 4;

export const HURRICANE_CATEGORY_COLORS: Record<string, string> = {
  H1: '#ffc309',
  H2: '#ff7209',
  H3: '#e83b0c',
  H4: '#e80cae',
  H5: '#bd00ff',
  TS: '#6cc343',
  TD: '#1c54ff',
  ET: '#ffffff',
  NR: '#ffffff',
};

/** Per-segment fallback when a storm row has no table category. */
const SEGMENT_SCALE_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['upcase', ['coalesce', ['to-string', ['get', 'ss_scale']], '']],
  'H1', '#ffc309',
  'H2', '#ff7209',
  'H3', '#e83b0c',
  'H4', '#e80cae',
  'H5', '#bd00ff',
  'TS', '#6cc343',
  'TD', '#1c54ff',
  'ET', '#ffffff',
  'NR', '#ffffff',
  '#ffffff',
];

export function getHurricaneTileUrl(): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
  return `${base}/hurricane/tiles/{z}/{x}/{y}.pbf`;
}

function getStormRecordId(storm: Record<string, unknown>): string | null {
  const raw =
    storm.stormID ??
    storm.storm_id ??
    storm.stormId ??
    storm.stormid ??
    storm.id;
  if (raw == null) return null;
  const sid = String(raw).trim();
  return sid || null;
}

export function getHurricaneStormIds(storms: unknown): string[] {
  if (!Array.isArray(storms)) return [];

  const ids: string[] = [];
  for (const storm of storms) {
    if (!storm || typeof storm !== 'object') continue;
    const sid = getStormRecordId(storm as Record<string, unknown>);
    if (sid) ids.push(sid);
  }

  return [...new Set(ids)];
}

function normalizeStormCategory(raw: unknown): string | null {
  if (raw == null) return null;
  const category = String(raw).trim().toUpperCase();
  if (!category) return null;
  if (category in HURRICANE_CATEGORY_COLORS) return category;
  if (/^H[1-5]$/.test(category)) return category;
  return null;
}

function getStormTableCategory(storm: Record<string, unknown>): string | null {
  return (
    normalizeStormCategory(storm.category) ??
    normalizeStormCategory(storm.ss_scale) ??
    normalizeStormCategory(storm.max_category)
  );
}

/**
 * Color whole tracks by the storm table category (matches report table/legend).
 * Segment ss_scale is only used when a row has no category.
 */
export function buildHurricaneLineColorExpression(storms: unknown): ExpressionSpecification {
  const stormList = Array.isArray(storms) ? storms : [];
  const matchExpr: ExpressionSpecification = ['match', ['get', 'stormid']];

  for (const storm of stormList) {
    if (!storm || typeof storm !== 'object') continue;
    const record = storm as Record<string, unknown>;
    const sid = getStormRecordId(record);
    const category = getStormTableCategory(record);
    if (!sid || !category) continue;
    matchExpr.push(sid, HURRICANE_CATEGORY_COLORS[category]);
  }

  matchExpr.push(SEGMENT_SCALE_COLOR_EXPR);

  return matchExpr;
}

export function buildHurricaneTrackPaint(storms: unknown): LinePaint {
  return {
    'line-width': HURRICANE_LINE_WIDTH,
    'line-color': buildHurricaneLineColorExpression(storms),
  };
}

export function ensureHurricaneTracksLayer(mapInstance: MapboxMap, storms: unknown): void {
  const stormIds = getHurricaneStormIds(storms);
  if (!stormIds.length) return;

  const lineColor = buildHurricaneLineColorExpression(storms);
  const trackPaint: LinePaint = {
    'line-width': HURRICANE_LINE_WIDTH,
    'line-color': lineColor,
  };

  if (!mapInstance.getSource('noaa-hurricanes')) {
    mapInstance.addSource('noaa-hurricanes', {
      type: 'vector',
      tiles: [getHurricaneTileUrl()],
      scheme: 'xyz',
    });
  }

  const filter: FilterSpecification = [
    'in',
    ['get', 'stormid'],
    ['literal', stormIds],
  ];

  if (!mapInstance.getLayer('hurricane-tracks')) {
    mapInstance.addLayer({
      id: 'hurricane-tracks',
      type: 'line',
      source: 'noaa-hurricanes',
      'source-layer': 'spatial.segments',
      filter,
      paint: trackPaint,
    });
    return;
  }

  mapInstance.setFilter('hurricane-tracks', filter);
  mapInstance.setPaintProperty('hurricane-tracks', 'line-color', lineColor);
  mapInstance.setPaintProperty('hurricane-tracks', 'line-width', HURRICANE_LINE_WIDTH);
}
