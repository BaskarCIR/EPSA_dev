import  { useEffect, useRef, useState } from 'react';
import { areInteractionsSuppressed } from '@/components/map/utils/interactionSuppression';
import { Feature} from 'geojson';
import { analyticsService } from '@/services/analytics';

// Define types for our GIS objects
export interface GISFeature extends Feature {
  id: string;
  properties: Record<string, any>;
  layer: {
    'source-layer': string;
  };
  style?: GISFeatureStyle;
}

// Add interface for popup configuration
export interface PopupConfig {
  showPopup: boolean;
  propertiesToShow: string[];
  customProcessors?: {
    [key: string]: (properties: Record<string, any>) => string;
  };
}

export interface GISFeatureStyle {
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  selected?: boolean;
}

export interface GISLayerManagerProps {
  map: mapboxgl.Map;
  layerId: string;
  sourceId: string;
  features?: GISFeature[];
  onFeatureClick?: (feature: GISFeature) => void;
  onFeatureSelect?: (feature: GISFeature | null) => void;
  popupConfig?: PopupConfig;
}

// Helper function to process feature properties
// const processFeatureProperties = (properties: Record<string, any>, config: PopupConfig) => {
//   const processedProperties: Record<string, string> = {};
  
//   // Process each property based on configuration
//   config.propertiesToShow.forEach(prop => {
//     if (config.customProcessors?.[prop]) {
//       // Use custom processor if defined
//       processedProperties[prop] = config.customProcessors[prop](properties);
//     } else {
//       // Use direct property value
//       processedProperties[prop] = properties[prop]?.toString() || '';
//     }
//   });
  
//   return processedProperties;
// };

/**
 * A universal layer manager for handling GIS objects like parcels and drawn features
 * Supports selection and styling
 */
export function GISLayerManager({
  map,
  layerId,
  sourceId,
  features = [],
  onFeatureClick,
  onFeatureSelect,
}: GISLayerManagerProps) {
  const [selectedFeature, setSelectedFeature] = useState<GISFeature | null>(null);
  const sourceRef = useRef<mapboxgl.GeoJSONSource | null>(null);
  const layerRef = useRef<string | null>(null);

  // Initialize the source and layer
  useEffect(() => {
    if (!map) return;

    // Check if source already exists
    if (map.getSource(sourceId)) {
      sourceRef.current = map.getSource(sourceId) as mapboxgl.GeoJSONSource;
    } else {
      // Add the source if it doesn't exist
      try {
        map.addSource(sourceId, {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [],
          },
        });
        sourceRef.current = map.getSource(sourceId) as mapboxgl.GeoJSONSource;
      } catch (error: any) {
        analyticsService.trackError('map_source_add_failed', error.message || 'Failed to add map source', {
          source_id: sourceId,
          layer_id: layerId
        });
      }
    }

    // Check if layer already exists
    if (map.getLayer(layerId)) {
      layerRef.current = layerId;
    } else {
      // Add the layer if it doesn't exist
      try {
        map.addLayer({
          id: layerId,
          type: 'fill',
          source: sourceId,
          paint: {
            'fill-color': ['get', 'fillColor'],
            'fill-opacity': ['get', 'fillOpacity'],
            'fill-outline-color': ['get', 'strokeColor'],
          },
        });

        // Add outline layer
        map.addLayer({
          id: `${layerId}-outline`,
          type: 'line',
          source: sourceId,
          paint: {
            'line-color': ['get', 'strokeColor'],
            'line-width': ['get', 'strokeWidth'],
            'line-opacity': ['get', 'strokeOpacity'],
          },
        });
      } catch (error: any) {
        analyticsService.trackError('map_layer_add_failed', error.message || 'Failed to add map layer', {
          layer_id: layerId,
          source_id: sourceId
        });
      }

      layerRef.current = layerId;
    }
    

    // Add click event listener
    const handleClick = (e: mapboxgl.MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: [layerId],
      });

      if (features.length > 0) {
        const feature = features[0] as unknown as GISFeature;
        
        // Track feature interaction
        analyticsService.trackMapInteraction('feature_click', layerId, {
          feature_id: feature.id,
          feature_type: feature.properties?.type || 'unknown',
          layer_id: layerId
        });
        
        // Update selected feature
        setSelectedFeature(feature);
        if (onFeatureSelect) {
          onFeatureSelect(feature);
        }
        
        // Call click handler if provided
        if (onFeatureClick) {
          onFeatureClick(feature);
        }
      } else {
        // Clear selection if clicking outside
        setSelectedFeature(null);
        if (onFeatureSelect) {
          onFeatureSelect(null);
        }
        
        // Track deselection
        analyticsService.trackMapInteraction('feature_deselect', layerId);
      }
    };

    map.on('click', layerId, (e: any) => {
      if (areInteractionsSuppressed()) return;
      handleClick(e);
    });

    // Cleanup
    return () => {
      map.off('click', layerId, handleClick);
     
    };
  }, [map, layerId, sourceId, onFeatureClick, onFeatureSelect]);

  // Update features when they change
  useEffect(() => {
    if (!sourceRef.current) return;

    // Update the source data
    try {
      sourceRef.current.setData({
        type: 'FeatureCollection',
        features: features.map(feature => ({
          ...feature,
          properties: {
            ...feature.properties,
            fillColor: feature.style?.fillColor || '#3b82f6',
            fillOpacity: feature.style?.fillOpacity || 0.3,
            strokeColor: feature.style?.strokeColor || '#2563eb',
            strokeWidth: feature.style?.strokeWidth || 2,
            strokeOpacity: feature.style?.strokeOpacity || 1,
            selected: feature.id === selectedFeature?.id,
          },
        })),
      });
    } catch (error: any) {
      analyticsService.trackError('map_feature_update_failed', error.message || 'Failed to update map features', {
        layer_id: layerId,
        source_id: sourceId,
        feature_count: features.length
      });
    }
  }, [features, selectedFeature]);

  return null;
} 