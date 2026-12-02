import { useEffect, useRef, useState } from 'react';
import { Map } from 'mapbox-gl';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import * as turf from '@turf/turf';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';

interface MeasureToolProps {
  map: Map;
  isActive: boolean;
  mode?: 'area' | 'length' | 'delete';
  unit?: 'feet' | 'miles' | 'km';
}

const MeasureTool = ({ map, isActive, mode = 'length', unit = 'feet' }: MeasureToolProps) => {
  const drawRef = useRef<MapboxDraw | null>(null);
  // Use a shared source with two symbol layers so we can place
  // text on lines (for lengths) and at points (for polygon areas)
  const measureSourceId = 'measure-labels-source';
  const measureLineLayerId = 'measure-label-line';
  const measurePointLayerId = 'measure-label-point';
  const [drawInitialized, setDrawInitialized] = useState(false);
  const [currentMode, setCurrentMode] = useState(mode);
  const unitRef = useRef(unit);
  const modeRef = useRef<typeof mode>(mode);
  
  // Format distance by selected unit. Input is meters.
  const formatDistance = (lengthMeters: number): string => {
    if (!isFinite(lengthMeters)) return '';
    const selectedUnit = unitRef.current;
    if (selectedUnit === 'feet') {
      const feet = Math.round(lengthMeters * 3.28084);
      return `${feet.toLocaleString('en-US')} ft`;
    }
    if (selectedUnit === 'miles') {
      const miles = lengthMeters / 1609.344;
      const formatted = miles >= 100 ? miles.toFixed(0) : miles >= 10 ? miles.toFixed(1) : miles.toFixed(2);
      return `${Number(formatted).toLocaleString('en-US')} mi`;
    }
    // kilometers
    const km = lengthMeters / 1000;
    const kFormatted = km >= 100 ? km.toFixed(0) : km >= 10 ? km.toFixed(1) : km.toFixed(2);
    return `${Number(kFormatted).toLocaleString('en-US')} km`;
  };
  
  // Basic guards to avoid passing invalid coordinates to turf while drawing
  const isValidCoord = (coord: any): coord is [number, number] => {
    return Array.isArray(coord) &&
      typeof coord[0] === 'number' && isFinite(coord[0]) &&
      typeof coord[1] === 'number' && isFinite(coord[1]);
  };
  
  const closeRingIfNeeded = (ring: [number, number][]): [number, number][] => {
    if (ring.length === 0) return ring;
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) return ring;
    return [...ring, first];
  };
  
  // Initialize MapboxDraw
  useEffect(() => {
    if (!map || !isActive) return;
    
    // If a previous instance exists (from strict mode or re-activation), remove it first
    if (drawRef.current) {
      try {
        map.removeControl(drawRef.current as unknown as mapboxgl.IControl);
      } catch (err) {
        // no-op: control may have already been removed
      }
      drawRef.current = null;
    }

    // Initialize the MapboxDraw instance
    const draw = new MapboxDraw({
      displayControlsDefault: false,
      controls: {},
      // Start with the appropriate mode based on props
      defaultMode: mode === 'area' ? 'draw_polygon' : 'draw_line_string'
    });
    
    map.addControl(draw as unknown as mapboxgl.IControl);
    drawRef.current = draw;
    
    // Create source and layers for measurement labels if they don't exist
    if (!map.getSource(measureSourceId)) {
      map.addSource(measureSourceId, {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: []
        }
      });
    }
    
    // Line-placed labels for lengths (text follows the line, centered)
    if (!map.getLayer(measureLineLayerId)) {
      map.addLayer({
        id: measureLineLayerId,
        type: 'symbol',
        source: measureSourceId,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: {
          'symbol-placement': 'line',
          'text-field': '{measurement}',
          'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'],
          'text-size': 12,
          'text-allow-overlap': true
        },
        paint: {
          'text-color': '#000',
          'text-halo-color': '#fff',
          'text-halo-width': 2
        }
      });
    }

    // Point-placed labels for polygon area readouts
    if (!map.getLayer(measurePointLayerId)) {
      map.addLayer({
        id: measurePointLayerId,
        type: 'symbol',
        source: measureSourceId,
        filter: ['==', ['geometry-type'], 'Point'],
        layout: {
          'text-field': '{measurement}',
          'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Regular'],
          'text-size': 12,
          'text-anchor': 'center',
          'text-justify': 'center',
          'text-allow-overlap': true
        },
        paint: {
          'text-color': '#000',
          'text-halo-color': '#fff',
          'text-halo-width': 2
        }
      });
    }
    
    // Add keyboard shortcut for deleting all measurements (Escape key)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawRef.current) {
        // Delete all drawings when Escape is pressed while tool is active
        drawRef.current.deleteAll();
      }
    };
    
    // Add the event listener
    document.addEventListener('keydown', handleKeyDown);
    
    // Event handlers for measurement
    const updateMeasurements = () => {
      const data = draw.getAll();
      
      // Clear existing labels
      (map.getSource(measureSourceId) as mapboxgl.GeoJSONSource)?.setData({
        type: 'FeatureCollection',
        features: []
      } as GeoJSON.FeatureCollection);
      
      if (data.features.length > 0) {
        const labelFeatures = data.features.flatMap((feature: any) => {
          let measurements: GeoJSON.Feature<GeoJSON.Geometry, { measurement: string }>[] = [];
          
          if (feature.geometry.type === 'Polygon') {
            // Sanitize polygon ring
            const ringRaw = feature?.geometry?.coordinates?.[0] ?? [];
            const ring = (Array.isArray(ringRaw) ? ringRaw.filter(isValidCoord) : []) as [number, number][];
            if (ring.length < 3) return measurements; // not enough points
            const closedRing = closeRingIfNeeded(ring);
            const poly = {
              type: 'Feature' as const,
              geometry: { type: 'Polygon', coordinates: [closedRing] } as GeoJSON.Polygon,
              properties: {}
            };
            // Calculate area for polygons
            let area = 0;
            try {
              area = turf.area(poly);
            } catch {
              return measurements;
            }
            const acres = (area * 0.000247105).toFixed(2);
            const sqFeet = (area * 10.7639).toFixed(0);
            const areaText = `${acres} acres\n(${sqFeet} ft²)`;
            const center = turf.centroid(poly);

            // Add area measurement
            measurements.push({
              type: 'Feature' as const,
              geometry: center.geometry,
              properties: {
                measurement: areaText
              }
            });

            // Add length measurements for each line segment
            const coordinates = closedRing; // sanitized outer ring coordinates
            for (let i = 0; i < coordinates.length - 1; i++) {
              const coord = coordinates[i];
              const nextCoord = coordinates[i + 1];
              if (!isValidCoord(coord) || !isValidCoord(nextCoord)) continue;
              const line = turf.lineString([coord, nextCoord]);
              const lengthMeters = turf.length(line, { units: 'meters' });
              const lengthText = formatDistance(lengthMeters);

              // Use the actual segment line so the text can be placed along it
              measurements.push({
                type: 'Feature' as const,
                geometry: {
                  type: 'LineString',
                  coordinates: [coord, nextCoord]
                } as GeoJSON.LineString,
                properties: {
                  measurement: lengthText
                }
              });
            }

            return measurements;
          } else if (feature.geometry.type === 'LineString') {
            // Sanitize line coordinates
            const coords = (feature?.geometry?.coordinates ?? []).filter(isValidCoord);
            if (coords.length < 2) return measurements;
            // Calculate length for lines in meters and format per unit
            const lengthMeters = turf.length(turf.lineString(coords), { units: 'meters' });
            const measurement = formatDistance(lengthMeters);
            
            // Use the full line geometry so text is placed on the line center
            return [{
              type: 'Feature' as const,
              geometry: {
                type: 'LineString',
                coordinates: coords
              } as GeoJSON.LineString,
              properties: {
                measurement
              }
            }];
          }
          
          return measurements;
        });
        
        // Update the label source with all measurements
        (map.getSource(measureSourceId) as mapboxgl.GeoJSONSource)?.setData({
          type: 'FeatureCollection',
          features: labelFeatures
        });
      }
    };
    
    const resumeActiveDrawing = () => {
      const desired = modeRef.current === 'area' ? 'draw_polygon' : 'draw_line_string';
      setTimeout(() => {
        try { drawRef.current?.changeMode(desired as any); } catch {}
      }, 0);
    };

    const handleCreate = () => {
      updateMeasurements();
      // Keep drawing the next shape automatically
      resumeActiveDrawing();
    };

    const handleModeChange = (e: any) => {
      // Ensure the drawing mode stays active while the tool is active
      if (!isActive || modeRef.current === 'delete') return;
      const desired = modeRef.current === 'area' ? 'draw_polygon' : 'draw_line_string';
      if (e?.mode !== desired) {
        resumeActiveDrawing();
      }
    };

    map.on('draw.create', handleCreate);
    map.on('draw.delete', updateMeasurements);
    map.on('draw.update', updateMeasurements);
    // Update continuously while drawing
    map.on('draw.render', updateMeasurements);
    map.on('draw.modechange', handleModeChange);
    // const handleMouseMove = () => updateMeasurements();
    // map.on('mousemove', handleMouseMove);
    
    // Mark as initialized after a short delay to ensure MapboxDraw is ready
    setTimeout(() => {
      setDrawInitialized(true);
      setCurrentMode(mode);
    }, 200);
    
    return () => {
      // Cleanup
      setDrawInitialized(false);
      
      try {
        if (draw) {
          map.removeControl(draw as unknown as mapboxgl.IControl);
        }
      } catch (err) {
        // no-op: control may have already been removed
      }
      
      if (map.getLayer(measureLineLayerId)) {
        map.removeLayer(measureLineLayerId);
      }
      
      if (map.getLayer(measurePointLayerId)) {
        map.removeLayer(measurePointLayerId);
      }
      
      if (map.getSource(measureSourceId)) {
        map.removeSource(measureSourceId);
      }
      
      map.off('draw.create', handleCreate);
      map.off('draw.delete', updateMeasurements);
      map.off('draw.update', updateMeasurements);
      map.off('draw.render', updateMeasurements);
      map.off('draw.modechange', handleModeChange);
      // map.off('mousemove', handleMouseMove);
      
      // Remove the event listener
      document.removeEventListener('keydown', handleKeyDown);
      
      drawRef.current = null;
    };
  }, [map, isActive]);
  
  // Handle mode changes
  useEffect(() => {
    // Skip if not initialized or mode hasn't changed
    if (!drawInitialized || !drawRef.current || mode === currentMode) return;
    
    const draw = drawRef.current;
    
    try {
      if (mode === 'area') {
        draw.changeMode('draw_polygon');
      } else if (mode === 'length') {
        draw.changeMode('draw_line_string');
      } else if (mode === 'delete') {
        // Delete all drawings when delete mode is selected
        draw.deleteAll();
        // Go back to previous mode after deletion
        if (currentMode) {
          setCurrentMode(currentMode);
          setTimeout(() => {
            if (drawRef.current) {
              drawRef.current.changeMode(
                currentMode === 'area' ? 'draw_polygon' : 'draw_line_string' as any
              );
            }
          }, 100);
        }
        return;
      }
      
      // Update the current mode
      setCurrentMode(mode);
      modeRef.current = mode;
    } catch (error) {
      console.error('Error changing draw mode:', error);
    }
  }, [mode, drawInitialized, currentMode]);
  
  // Keep a live ref of the unit so formatDistance uses the latest selection
  useEffect(() => {
    unitRef.current = unit;
  }, [unit]);

  // Recompute labels when unit changes (after drawing finished)
  useEffect(() => {
    if (!drawInitialized || !drawRef.current || !map) return;
    const draw = drawRef.current;
    const data = draw.getAll();
    if (!data?.features?.length) return;
    
    const labelFeatures = data.features.flatMap((feature: any) => {
      let measurements: GeoJSON.Feature<GeoJSON.Geometry, { measurement: string }>[] = [];
      
      if (feature.geometry.type === 'Polygon') {
        // Sanitize polygon ring
        const ringRaw = feature?.geometry?.coordinates?.[0] ?? [];
        const ring = (Array.isArray(ringRaw) ? ringRaw.filter(isValidCoord) : []) as [number, number][];
        if (ring.length < 3) return measurements;
        const closedRing = closeRingIfNeeded(ring);
        const poly = { type: 'Feature' as const, geometry: { type: 'Polygon', coordinates: [closedRing] } as GeoJSON.Polygon, properties: {} };
        // Area label stays the same; only edge lengths change unit
        let area = 0;
        try { area = turf.area(poly); } catch { return measurements; }
        const acres = (area * 0.000247105).toFixed(2);
        const sqFeet = (area * 10.7639).toFixed(0);
        const areaText = `${acres} acres\n(${sqFeet} ft²)`;
        const center = turf.centroid(poly);
        measurements.push({
          type: 'Feature' as const,
          geometry: center.geometry,
          properties: { measurement: areaText }
        });
        const coordinates = closedRing;
        for (let i = 0; i < coordinates.length - 1; i++) {
          const coord = coordinates[i];
          const nextCoord = coordinates[i + 1];
          if (!isValidCoord(coord) || !isValidCoord(nextCoord)) continue;
          const line = turf.lineString([coord, nextCoord]);
          const lengthMeters = turf.length(line, { units: 'meters' });
          const lengthText = formatDistance(lengthMeters);
          measurements.push({
            type: 'Feature' as const,
            geometry: {
              type: 'LineString',
              coordinates: [coord, nextCoord]
            } as GeoJSON.LineString,
            properties: { measurement: lengthText }
          });
        }
        return measurements;
      } else if (feature.geometry.type === 'LineString') {
        const coords = (feature?.geometry?.coordinates ?? []).filter(isValidCoord);
        if (coords.length < 2) return measurements;
        const lengthMeters = turf.length(turf.lineString(coords), { units: 'meters' });
        const measurement = formatDistance(lengthMeters);
        return [{
          type: 'Feature' as const,
          geometry: { type: 'LineString', coordinates: coords } as GeoJSON.LineString,
          properties: { measurement }
        }];
      }
      return measurements;
    });
    (map.getSource(measureSourceId) as mapboxgl.GeoJSONSource)?.setData({
      type: 'FeatureCollection',
      features: labelFeatures
    });
  }, [unit, drawInitialized]);
  
  return null;
};

export default MeasureTool;
