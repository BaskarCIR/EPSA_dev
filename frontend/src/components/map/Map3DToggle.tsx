import React, { useState, useEffect } from 'react';
import { Switch } from "@/components/ui/switch";

interface Map3DToggleProps {
  map: mapboxgl.Map | null;
}

export const Map3DToggle: React.FC<Map3DToggleProps> = ({ map }) => {
  const [is3D, setIs3D] = useState(false);

  const toggle3D = () => {
    if (!map) return;

    const newIs3D = !is3D;
    setIs3D(newIs3D);

    if (newIs3D) {
      // Enable 3D terrain
      map.setPitch(60);
      map.setBearing(0);
      
      // Wait for map to be loaded before adding terrain
      if (map.isStyleLoaded()) {
        addTerrainLayers();
      } else {
        map.once('style.load', addTerrainLayers);
      }
    } else {
      // Disable 3D terrain
      map.setPitch(0);
      map.setBearing(0);
      removeTerrainLayers();
    }
  };

  const addTerrainLayers = () => {
    if (!map) return;

    try {
      // Add terrain source if it doesn't exist
      if (!map.getSource('mapbox-terrain')) {
        map.addSource('mapbox-terrain', {
          type: 'raster-dem',
          url: 'mapbox://mapbox.terrain-rgb',
          tileSize: 256,
          maxzoom: 15
        });
      }

      // Add terrain layer for 3D effect
      if (!map.getLayer('terrain')) {
        map.addLayer({
          id: 'terrain',
          type: 'hillshade',
          source: 'mapbox-terrain',
          layout: {},
          paint: {
            'hillshade-shadow-color': '#000000',
            'hillshade-highlight-color': '#FFFFFF',
            'hillshade-accent-color': '#000000'
          }
        });
      }

      // Enable terrain on the map
      map.setTerrain({ source: 'mapbox-terrain', exaggeration: 1.5 });

      // Add sky layer for better 3D effect
      if (!map.getLayer('sky')) {
        map.addLayer({
          id: 'sky',
          type: 'sky',
          paint: {
            'sky-type': 'atmosphere',
            'sky-atmosphere-sun': [0.0, 0.0],
            'sky-atmosphere-sun-intensity': 15
          }
        });
      }
    } catch (error) {
      console.error('Error adding terrain layers:', error);
    }
  };

  const removeTerrainLayers = () => {
    if (!map) return;

    try {
      // Disable terrain first
      map.setTerrain(null);
      
      // Remove terrain and sky layers
      if (map.getLayer('terrain')) {
        map.removeLayer('terrain');
      }
      if (map.getLayer('sky')) {
        map.removeLayer('sky');
      }
      if (map.getSource('mapbox-terrain')) {
        map.removeSource('mapbox-terrain');
      }
    } catch (error) {
      console.error('Error removing terrain layers:', error);
    }
  };

  // Reset to 2D when map style changes
  useEffect(() => {
    if (map) {
      const handleStyleLoad = () => {
        if (is3D) {
          setIs3D(false);
          // Reset pitch and bearing
          map.setPitch(0);
          map.setBearing(0);
        }
      };

      map.on('style.load', handleStyleLoad);
      return () => {
        map.off('style.load', handleStyleLoad);
      };
    }
  }, [map, is3D]);

  return (
    <div className="flex items-center gap-2 bg-background/70 backdrop-blur-md border border-white/10 rounded-lg px-3 py-2 shadow-md">
      <span className="text-xs font-medium text-white">2D</span>
      <Switch
        checked={is3D}
        onCheckedChange={toggle3D}
        title={is3D ? 'Switch to 2D' : 'Switch to 3D'}
      />
      <span className="text-xs font-medium text-white">3D</span>
    </div>
  );
}; 