import { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import mapboxgl from 'mapbox-gl';
import { Loader2 } from 'lucide-react';
import 'mapbox-gl/dist/mapbox-gl.css';
import { getAOIFeatures } from '@/utils/fileUploadHandler';
import { useReportStore } from '@/stores/reportStore';
import { Map3DToggle } from '@/components/map/Map3DToggle';
import { mapTransformRequest } from '@/lib/geoserver';
import { ensureWindTurbineIcon } from '@/components/map/config/mapIcons';
import { PENDING_EVENT } from '../utils/mapLoading';

// Note: In a production environment, this should be loaded from environment variables
const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;

// Set the access token globally for Mapbox GL
mapboxgl.accessToken = MAPBOX_TOKEN;

/** Basemap sources: their tiles load on every pan and are not a section's layers. */
const BASEMAP_SOURCES = new Set(['composite', 'mapbox', 'mapbox-dem', 'satellite']);

interface MapComponentProps {
  mapStyle?: string;
  projectId: string;
}

export interface MapComponentRef {
  getMapInstance: () => mapboxgl.Map | null;
}

export const MapComponent = forwardRef<MapComponentRef, MapComponentProps>(({
  mapStyle = 'mapbox://styles/mapbox/satellite-streets-v12',
  projectId
}, ref) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const [isStyleLoaded, setIsStyleLoaded] = useState(false);
  const [isLayerLoading, setIsLayerLoading] = useState(false);
  
  // Use the Zustand store instead of local state
  const { reportData, setAOIFeatures } = useReportStore();
  const { aoiFeatures } = reportData;

  // Expose map instance to parent component
  useImperativeHandle(ref, () => ({
    getMapInstance: () => map.current
  }), []);

  // Calculate center and bounds from AOI features
  const getAOIBounds = (features: any[]): mapboxgl.LngLatBounds | null => {
    if (!features.length) return null;
    
    const bounds = new mapboxgl.LngLatBounds();
    features.forEach(feature => {
      if (feature.geometry.type === 'Polygon' || feature.geometry.type === 'MultiPolygon') {
        const coords = feature.geometry.type === 'Polygon'
          ? [feature.geometry.coordinates]
          : feature.geometry.coordinates;
       
        coords.forEach((polygon: number[][][]) => {
          polygon[0].forEach((coord: number[]) => {
            bounds.extend([coord[0], coord[1]] as [number, number]);
          });
        });
      }
    });
    
    // Validate bounds before returning
    if (bounds.isEmpty()) {
      console.warn('AOI bounds are empty');
      return null;
    }
    
    return bounds;
  };

  const createAOIMapLayers = (mapInstance: mapboxgl.Map) => {
    // Remove existing layers if they exist
    if (mapInstance.getLayer('mylayer-outline')) {
      mapInstance.removeLayer('mylayer-outline');
    }
    if (mapInstance.getSource('mylayer-source')) {
      mapInstance.removeSource('mylayer-source');
    }

    try {
      // Add the source
      mapInstance.addSource('mylayer-source', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: aoiFeatures
        }
      });

      // Add outline layer
      mapInstance.addLayer({
        id: 'mylayer-outline',
        type: 'line',
        source: 'mylayer-source',
        paint: {
          'line-color': '#ff8c00',
          'line-width': 4
        }
      });

      // Add parcel icon to indicate AOI
      // addParcelIcon(mapInstance, aoiFeatures);

    } catch (error) {
      console.error('Error adding AOI layers:', error);
    }
  };

  // Effect to fetch AOI features and initialize map
  useEffect(() => {
    const fetchAOIFeatures = async () => {
      try {
        const features = await getAOIFeatures(projectId);
        setAOIFeatures(features);
        
        // Initialize map after getting AOI features
        if (features.length > 0 && !map.current && mapContainer.current) {
          const bounds = getAOIBounds(features);
          if (bounds) {
            const center = [
              (bounds.getWest() + bounds.getEast()) / 2,
              (bounds.getNorth() + bounds.getSouth()) / 2
            ];
            
            // Initialize map centered on AOI
            const mapInstance = new mapboxgl.Map({
              container: mapContainer.current,
              style: mapStyle,
              center: center as [number, number],
              zoom: 10,
              pitch: 0,
              bearing: 0,
              fadeDuration: 0,   
              attributionControl: false,
              preserveDrawingBuffer: true,
              transformRequest: mapTransformRequest,
            });

            // Add navigation controls
            mapInstance.addControl(new mapboxgl.NavigationControl({
              showCompass: true,
              showZoom: true,
              visualizePitch: true
            }), 'top-right');

            // Save map instance to ref
            map.current = mapInstance;

            // Spinner while a section's layers load: overlay sources fetching tiles or data
            // (not the basemap), plus requests a section makes before it adds its layers.
            let pendingRequests = 0;
            const sync = () => setIsLayerLoading(pendingRequests > 0 || !mapInstance.areTilesLoaded());
            mapInstance.on('sourcedataloading', (e: any) => {
              if (e.sourceId && !BASEMAP_SOURCES.has(e.sourceId)) setIsLayerLoading(true);
            });
            mapInstance.on('idle', sync);
            mapInstance.on(PENDING_EVENT, (e: any) => {
              pendingRequests = Math.max(0, pendingRequests + (e.delta ?? 0));
              sync();
            });

            // Wait for style to load before adding layers
            mapInstance.on('style.load', () => {
              setIsStyleLoaded(true);
              ensureWindTurbineIcon(mapInstance);
              if (features.length > 0) {
                createAOIMapLayers(mapInstance);
                // Fit to bounds with padding only if bounds are valid
                if (bounds && !bounds.isEmpty()) {
                  mapInstance.fitBounds(bounds, {
                    padding: {
                      top: 200,
                      bottom: 200,
                      left: 100,
                      right: 100
                    },
                    animate: false
                  });
                }
              }
            });
          }
        }
      } catch (error) {
        console.error('Error fetching AOI features:', error);
      } 
    };

    fetchAOIFeatures();

    // Cleanup on unmount
    return () => {
      if (map.current) {
        map.current.remove();
        map.current = null;
      }
    };
  }, [projectId, mapStyle, setAOIFeatures]);

  // Effect to handle adding layers when both map style is loaded and features are available
  useEffect(() => {
    if (map.current && isStyleLoaded && aoiFeatures.length > 0) {
      createAOIMapLayers(map.current);
    }
  }, [isStyleLoaded, aoiFeatures]);

  return (
    <div className="h-full w-full relative">
      {MAPBOX_TOKEN ? (
        <>
          <div ref={mapContainer} className="h-full w-full" />
          {isLayerLoading && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full bg-background/90 px-3 py-1.5 text-xs shadow pointer-events-none">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading layers…
            </div>
          )}
          {/* 3D Toggle Button - Bottom Right */}
          <div className="absolute bottom-4 right-4 pointer-events-auto z-10">
            <Map3DToggle map={map.current} />
          </div>
        </>
      ) : (
        <div className="h-full w-full flex items-center justify-center bg-gray-100">
          <div className="text-center p-4">
            <p className="text-red-600 font-semibold mb-2">Mapbox token not configured</p>
            <p className="text-gray-600 text-sm">Please provide a valid Mapbox access token</p>
          </div>
        </div>
      )}
    </div>
  );
});

MapComponent.displayName = 'MapComponent';