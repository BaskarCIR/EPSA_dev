import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';

// Feature highlight shared by the map hook and the popups. Its own module so the popup classes do
// not import useLayerManager, which imports the popups (a cycle that breaks whichever loads first).

const HIGHLIGHT_SOURCE_ID = 'highlight-feature';
const HIGHLIGHT_FILL_ID = 'highlight-fill';
const HIGHLIGHT_OUTLINE_ID = 'highlight-outline';
const HIGHLIGHT_CIRCLE_ID = 'highlight-point';

const DEFAULT_FILL_COLOR = '#00FFFF'; // Cyan
const DEFAULT_OUTLINE_COLOR = '#00FFFF';
const DEFAULT_FILL_OPACITY = 0.5;
const DEFAULT_OUTLINE_WIDTH = 3;

interface HighlightOptions {
  fillColor?: string;       // fill interior color
  outlineColor?: string;    // border color
  fillOpacity?: number;     // 0–1
  outlineWidth?: number;    // line width
}

/**
 * Adds source + layers once style is ready. Safe to call multiple times.
 */
export const ensureHighlightLayer = (map: MapboxMap) => {
  if (map.getSource(HIGHLIGHT_SOURCE_ID)) return;

  if (!map.isStyleLoaded()) {
    // Defer adding highlight layers until the style is ready
    map.once('style.load', () => {
      try {
        if (!map.getSource(HIGHLIGHT_SOURCE_ID)) {
          ensureHighlightLayer(map);
        }
      } catch (e) {
        console.error('Failed to add highlight layer after style load:', e);
      }
    });
    return;
  }

  console.log('Adding highlight layer to map:', HIGHLIGHT_SOURCE_ID );

  map.addSource(HIGHLIGHT_SOURCE_ID, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });

  map.addLayer({
    id: HIGHLIGHT_FILL_ID,
    type: 'fill',
    source: HIGHLIGHT_SOURCE_ID,
    paint: {
      'fill-color': DEFAULT_FILL_COLOR,
      'fill-opacity': DEFAULT_FILL_OPACITY,
      'fill-outline-color': DEFAULT_OUTLINE_COLOR
    },
    filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]]
  });

  map.addLayer({
    id: HIGHLIGHT_OUTLINE_ID,
    type: 'line',
    source: HIGHLIGHT_SOURCE_ID,
    paint: { 'line-color': '#00FFFF', 'line-width': 3, 'line-opacity': 1 },
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'MultiLineString']]]
  });

  map.addLayer({
    id: HIGHLIGHT_CIRCLE_ID,
    type: 'circle',
    source: HIGHLIGHT_SOURCE_ID,
    paint: {
      'circle-color': DEFAULT_FILL_COLOR,
      'circle-radius': 6,
      'circle-stroke-color': DEFAULT_OUTLINE_COLOR,
      'circle-stroke-width': 2,
      'circle-opacity': 0.9
    },
    filter: ['in', ['geometry-type'], ['literal', ['Point', 'MultiPoint']]]
  });
};

/**
 * Highlight a single feature (or clear if feature is undefined), with optional custom colors.
 */
export const showHighlight = (
  map: MapboxMap,
  feature?: any,
  options: HighlightOptions = {}
) => {
  ensureHighlightLayer(map);

  const src = map.getSource(HIGHLIGHT_SOURCE_ID) as GeoJSONSource | undefined;
  if (!src) return;

  const fillColor = options.fillColor ?? DEFAULT_FILL_COLOR;
  const outlineColor = options.outlineColor ?? DEFAULT_OUTLINE_COLOR;
  const fillOpacity = options.fillOpacity ?? DEFAULT_FILL_OPACITY;
  const outlineWidth = options.outlineWidth ?? DEFAULT_OUTLINE_WIDTH;

  // Update paint properties to reflect desired color/opacity/width
  map.setPaintProperty(HIGHLIGHT_FILL_ID, 'fill-color', fillColor);
  map.setPaintProperty(HIGHLIGHT_FILL_ID, 'fill-opacity', fillOpacity);
  map.setPaintProperty(HIGHLIGHT_FILL_ID, 'fill-outline-color', outlineColor);
  map.setPaintProperty(HIGHLIGHT_OUTLINE_ID, 'line-color', outlineColor);
  map.setPaintProperty(HIGHLIGHT_OUTLINE_ID, 'line-width', outlineWidth);
  map.setPaintProperty(HIGHLIGHT_CIRCLE_ID, 'circle-color', fillColor);
  map.setPaintProperty(HIGHLIGHT_CIRCLE_ID, 'circle-stroke-color', outlineColor);

  // Normalize incoming feature for highlighting
  let featureForHighlight: GeoJSON.Feature | undefined = undefined;
  if (feature) {
    // If a FeatureCollection was passed, take the first feature
    if (feature.type === 'FeatureCollection' && Array.isArray(feature.features) && feature.features.length > 0) {
      featureForHighlight = feature.features[0] as GeoJSON.Feature;
    } else if (feature.type === 'Feature') {
      featureForHighlight = feature as GeoJSON.Feature;
    }

    // If detailed geometry exists on properties, prefer it
    if (featureForHighlight && (featureForHighlight.properties as any)?._detailedGeometry) {
      try {
        const detailed = (featureForHighlight.properties as any)._detailedGeometry;
        featureForHighlight = { ...featureForHighlight, geometry: detailed } as GeoJSON.Feature;
      } catch { /* keep the tile geometry */ }
    }
  }

  // Set the feature (or clear)
  src.setData(
    featureForHighlight
      ? { type: 'FeatureCollection', features: [featureForHighlight] }
      : { type: 'FeatureCollection', features: [] }
  );
  // Only try to move layers to top if the feature is present
  if (featureForHighlight) {
    // Use `map.getStyle().layers.length` to get the topmost position
    try {
      // Move fill layer to top
      if (map.getLayer(HIGHLIGHT_FILL_ID)) {
        map.moveLayer(HIGHLIGHT_FILL_ID);
      }
      // Move outline layer to top (should be above fill)
      if (map.getLayer(HIGHLIGHT_OUTLINE_ID)) {
        map.moveLayer(HIGHLIGHT_OUTLINE_ID);
      }
      if (map.getLayer(HIGHLIGHT_CIRCLE_ID)) {
        map.moveLayer(HIGHLIGHT_CIRCLE_ID);
      }
    } catch (e) {
      console.error('Failed to move highlight layer:', e);
    }
  };
};
