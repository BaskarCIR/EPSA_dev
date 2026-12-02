import { useEffect, useRef } from 'react';
import { Map } from 'mapbox-gl';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import * as turf from '@turf/turf';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';
import { Feature } from 'geojson';
import { 
  getAOIFeatures, 
  saveDrawnFeature, 
  createAOIMapLayers, 
  updateAOIFeatureByGeometry,
  removeAOIFeaturesByDrawIds
} from '../../utils/fileUploadHandler';

interface DrawToolProps {
  map: Map;
  isActive: boolean;
  drawMode?: 'aoi' | 'exclusion';
  drawProperties?: {
    color: string;
    epsaFeatureType: 'aoi' | 'exclusion';
  };
}

const DrawTool = ({ map, isActive, drawMode = 'aoi', drawProperties }: DrawToolProps) => {
  const drawRef = useRef<MapboxDraw | null>(null);
  const drawLayerId = 'draw-measure-label';

  // Initialize MapboxDraw
  useEffect(() => {
    if (!map || !isActive) return;
    
    // Initialize the MapboxDraw instance for drawing new polygons
    const draw = new MapboxDraw({
      displayControlsDefault: false,
      controls: {},
      defaultMode: 'draw_polygon'
    });
    
    map.addControl(draw as unknown as mapboxgl.IControl);
    drawRef.current = draw;
    
    // Load existing AOI features into draw tool for reference (non-editable)
    const loadExistingFeatures = async () => {
      try {
        const existingFeatures = await getAOIFeatures();
        existingFeatures.forEach(feature => {
          draw.add(feature);
        });
      } catch (error) {
        console.error('Error loading existing AOI features:', error);
      }
    };
    
    loadExistingFeatures();
    
    // Create source and layer for measurement labels if they don't exist
    if (!map.getSource(drawLayerId)) {
      map.addSource(drawLayerId, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: []
        }
      });
    }
    
    if (!map.getLayer(drawLayerId)) {
      map.addLayer({
        id: drawLayerId,
        type: 'symbol',
        source: drawLayerId,
        layout: {
          'text-field': '{measurement}',
          'text-font': ['Open Sans Regular'],
          'text-size': 12,
          'text-anchor': 'center',
          'text-justify': 'center'
        },
        paint: {
          'text-color': '#000',
          'text-halo-color': '#fff',
          'text-halo-width': 2
        }
      });
    }
    
    // Add keyboard shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!drawRef.current) return;
      
      if (e.key === 'Escape') {
        // Exit current drawing mode and go back to draw polygon mode
        drawRef.current.changeMode('draw_polygon');
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    
    // Event handlers for measurement and drawing
    const updateMeasurements = () => {
      const data = draw.getAll();
      
      // Clear existing labels
      (map.getSource(drawLayerId) as mapboxgl.GeoJSONSource)?.setData({
        type: 'FeatureCollection',
        features: []
      } as GeoJSON.FeatureCollection);
      
      if (data.features.length > 0) {
        const labelFeatures = data.features
          .map((feature: any) => {
            // Only calculate area for polygons
            if (feature.geometry.type === 'Polygon') {
              const area = turf.area(feature);
              const acres = (area * 0.000247105).toFixed(2);
              const areaText = `${acres} acres`;
              const center = turf.centroid(feature);

              return {
                type: 'Feature' as const,
                geometry: center.geometry,
                properties: {
                  measurement: areaText
                }
              };
            }
            return null;
          })
          .filter((feature): feature is GeoJSON.Feature<GeoJSON.Point, { measurement: string }> => feature !== null);
        
        // Update the label layer with measurements
        (map.getSource(drawLayerId) as mapboxgl.GeoJSONSource)?.setData({
          type: 'FeatureCollection',
          features: labelFeatures
        });
      }
    };
    
    // Handle new polygon creation
    // User-drawn polygons are saved directly as AOI boundaries.
    // Parcel information within the boundary is fetched by the backend
    // when the user generates a report (View Report button).
    const handleDrawCreate = async (e: { features: Feature[] }) => {
      const features = e.features;
      for (const feature of features) {
        try {
          // Save the drawn polygon directly as AOI
          // The backend will find parcels within this boundary during report generation
          await saveDrawnFeature(feature, drawProperties);
        } catch (error) {
          console.error('Error saving drawn feature:', error);
        }
      }
      
      // Update the main AOI map layers
      await createAOIMapLayers(map);
    };
    
    // Handle feature updates (editing existing features)
    const handleDrawUpdate = async (e: { features: Feature[] }) => {
      // Save updates to AOI storage
      for (const feature of e.features) {
        try {
          await updateAOIFeatureByGeometry(feature);
        } catch (error) {
          console.error('Error updating feature:', error);
        }
      }
      
      // Update measurements and main map layers
      updateMeasurements();
      await createAOIMapLayers(map);
    };
    
    // Handle feature deletion
    const handleDrawDelete = async (e: { features: Feature[] }) => {
      // Remove from AOI storage
      const deletedIds = e.features.map(f => f.id?.toString()).filter(Boolean) as string[];
      if (deletedIds.length > 0) {
        try {
          await removeAOIFeaturesByDrawIds(deletedIds);
        } catch (error) {
          console.error('Error removing features:', error);
        }
      }
      
      updateMeasurements();
      await createAOIMapLayers(map);
    };
    
    // Attach event listeners
    map.on('draw.create', updateMeasurements);
    map.on('draw.delete', updateMeasurements);
    map.on('draw.update', updateMeasurements);
    map.on('draw.create', handleDrawCreate);
    map.on('draw.update', handleDrawUpdate);
    map.on('draw.delete', handleDrawDelete);
    
    return () => {
      // Cleanup MapboxDraw control safely
      if (draw && drawRef.current) {
        try {
          // First remove event listeners to prevent any callbacks during cleanup
          map.off('draw.create', updateMeasurements);
          map.off('draw.delete', updateMeasurements);
          map.off('draw.update', updateMeasurements);
          map.off('draw.create', handleDrawCreate);
          map.off('draw.update', handleDrawUpdate);
          map.off('draw.delete', handleDrawDelete);
          
          // Clear all drawn features before removing control
          draw.deleteAll();
          
          // Check if the control is still attached to the map before removing
          const controls = (map as any)._controls || [];
          const isControlAttached = controls.some((control: any) => control === draw);
          
          if (isControlAttached) {
            map.removeControl(draw as unknown as mapboxgl.IControl);
          }
        } catch (error) {
          console.error('Error removing DrawTool control:', error);
        }
      }
      
      // Cleanup layers and sources safely
      try {
        if (map.getLayer(drawLayerId)) {
          map.removeLayer(drawLayerId);
        }
        
        if (map.getSource(drawLayerId)) {
          map.removeSource(drawLayerId);
        }
      } catch (error) {
        console.error('Error removing DrawTool layers/sources:', error);
      }
      
      // Remove keyboard event listener
      document.removeEventListener('keydown', handleKeyDown);
      
      drawRef.current = null;
    };
  }, [map, isActive, drawMode, drawProperties]);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      if (drawRef.current && map) {
        try {
          // Check if the control is still attached before removing
          const controls = (map as any)._controls || [];
          const isControlAttached = controls.some((control: any) => control === drawRef.current);
          
          if (isControlAttached) {
            drawRef.current.deleteAll();
            map.removeControl(drawRef.current as unknown as mapboxgl.IControl);
          }
        } catch (error) {
          console.error('Error cleaning up DrawTool on unmount:', error);
        }
        drawRef.current = null;
      }
    };
  }, []);
  
  return null;
};

export default DrawTool;
