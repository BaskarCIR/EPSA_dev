import mapboxgl, { LngLatLike, Map } from "mapbox-gl";
import { LayerGroup } from "./sectionConfigs";




  // Function to fit map to AOI with buffer (for T&E species and archaeological tabs)
  export const fitMapToAOIWithBuffer = ((map: any, aoiFeatures: any, bufferMiles: number = 25) => {
    if (!map || !aoiFeatures.length) return;

    const mapInstance = map.current || map;
    if (!mapInstance) return;

    // Calculate the center of AOI
    const bounds = new mapboxgl.LngLatBounds();
    aoiFeatures.forEach((feature: any) => {
      if (feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon') {
        const coords = feature.geometry.type === 'Polygon'
          ? [feature.geometry.coordinates]
          : feature.geometry.coordinates;
        
        coords.forEach((polygon: number[][][]) => {
          polygon[0].forEach((coord: number[]) => {
            bounds.extend([coord[0], coord[1]] as LngLatLike);
          });
        });
      }
    });

    // Validate bounds before using them
    if (bounds.isEmpty()) {
      console.warn('AOI bounds are empty, cannot fit map to AOI with buffer');
      return;
    }

    const center = bounds.getCenter();
    
    // Convert miles to degrees (rough approximation)
    // 1 degree latitude ≈ 69 miles
    // 1 degree longitude varies by latitude, but we'll use a rough approximation
    const bufferDegrees = bufferMiles / 69;
    
    // Create buffered bounds
    const bufferedBounds = new mapboxgl.LngLatBounds();
    bufferedBounds.extend([center.lng - bufferDegrees, center.lat - bufferDegrees]);
    bufferedBounds.extend([center.lng + bufferDegrees, center.lat + bufferDegrees]);

    mapInstance.fitBounds(bufferedBounds, {
      padding: {
        top: 50,
        bottom: 50,
        left: 50,
        right: 50
      }
    });
  });

    // Function to fit map to AOI bounds
  export const fitMapToAOI = ((map: Map | { current: Map | null }, aoiFeatures: any[]) => {
        if (!map || !aoiFeatures.length) return;
    
        const mapInstance = (map as any).current || map;
        if (!mapInstance) return;

        const bounds = new mapboxgl.LngLatBounds();
        aoiFeatures.forEach((feature: any) => {
          if (feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon') {
            const coords = feature.geometry.type === 'Polygon'
              ? [feature.geometry.coordinates]
              : feature.geometry.coordinates;
            
            coords.forEach((polygon: number[][][]) => {
              polygon[0].forEach((coord: number[]) => {
                bounds.extend([coord[0], coord[1]] as LngLatLike);
              });
            });
          }
        });
        
        // Validate bounds before using them
        if (bounds.isEmpty()) {
          console.warn('AOI bounds are empty, cannot fit map to AOI');
          return;
        }
    
        // Calculate panel width consistently
    
        mapInstance.fitBounds(bounds, {
          padding: {
            top: 200,
            bottom: 200,
            left: 100,
            right: 100
          },
          animate: false
        });
        
      });




export const mapLayerManager = {
  clearLayers: (mapInstance: any, layerGroups: LayerGroup[] | undefined) => {
    if (!layerGroups?.length) return;
    
    layerGroups.forEach(group => {
      group.layers.forEach(layer => {
        if (mapInstance.getLayer(layer.id)) {
          mapInstance.removeLayer(layer.id);
        }
      });
      if (mapInstance.getSource(group.sourceId)) {
        mapInstance.removeSource(group.sourceId);
      }
    });
  },

  addLayers: (
    mapInstance: any,
    layerGroups: LayerGroup[] | undefined,
    featureCollections: { type: "FeatureCollection"; features: any[] }[]
  ) => {
    if (!layerGroups?.length) return;

    layerGroups.forEach((group, index) => {
      if (!mapInstance.getSource(group.sourceId)) {
        mapInstance.addSource(group.sourceId, {
          type: "geojson",
          data: featureCollections[index] || { type: "FeatureCollection", features: [] }
        });
      }

      group.layers.forEach(layer => {
        if (!mapInstance.getLayer(layer.id)) {
          mapInstance.addLayer({
            id: layer.id,
            type: layer.type,
            source: group.sourceId,
            paint: layer.paint || {},
            layout: layer.layout || {} // Provide default empty object if layout is undefined
          });
        }
      });
    });
  }
};