import { getLegendData } from "../components/Legend";
import { drawLegend } from "../components/Legend";
import { fitMapToAOIWithBuffer, fitMapToAOI } from "./mapLayerManager";
import * as turf from "@turf/turf";

// Result type for zone screenshot fetches
export type ZoneScreenshotResult = {
  success: boolean;
  data?: string;        // The data URL if successful
  message?: string;     // User-friendly message when no data available
};

const MAX_RETRIES = 1500; // 5 minutes at 200ms per retry
const RETRY_DELAY = 200;
const DEFAULT_MAX_WAIT_MS = MAX_RETRIES * RETRY_DELAY;

// Function to add environmental feature labels to the map
const addEnvironmentalLabels = (map: any, tabId: string, environmentalData: any, retryCount: number = 0, onComplete?: () => void) => {
  if (!map || !environmentalData) {
    if (onComplete) onComplete();
    return;
  }

  // Check if map is ready using the existing isMapReady function
  if (!isMapReady({ current: map })) {
    if (retryCount >= 5) {
      if (onComplete) onComplete();
      return;
    }
    
    setTimeout(() => {
      addEnvironmentalLabels(map, tabId, environmentalData, retryCount + 1, onComplete);
    }, 200);
    return;
  }

  try {
    // Remove existing labels if they exist
    removeEnvironmentalLabels(map);

    let features: any[] = [];
    let labelProperty = '';

    // Determine which environmental features to label based on the tab
    if (tabId === 'environmental-due-diligence-federal-wetlands' && environmentalData.federal_wetlands_analysis?.features) {
      features = environmentalData.federal_wetlands_analysis.features;
      labelProperty = 'wetland_code';
    } else if (tabId === 'environmental-due-diligence-state-wetlands' && environmentalData.state_wetlands_analysis?.features) {
      features = environmentalData.state_wetlands_analysis.features;
      labelProperty = 'wetland_code';
    } else if (tabId === 'environmental-due-diligence-fema' && environmentalData.fema_analysis?.features) {
      features = environmentalData.fema_analysis.features;
      labelProperty = 'fld_zone';
    }

    if (features.length === 0 || !labelProperty) {
      if (onComplete) onComplete();
      return;
    }
    
    const validFeatures = features.filter((feature) => {
      const p = feature.properties;
      let hasLabel = false;
      
      if (labelProperty === 'wetland_code') {
        // Try multiple possible property names for wetland codes
        hasLabel = !!(p?.wetland_code || p?.wetlands_code || p?.code || p?.WETLAND_CODE || p?.WETLANDS_CODE || p?.CODE || 
                     p?.attribute || p?.ATTRIBUTE || p?.wetland_id || p?.WETLAND_ID);
      } else {
        hasLabel = !!(p && p[labelProperty]);
      }
      
      return hasLabel;
    });
    
    // Calculate optimal label positions for all features (biology drawing style)
    // Strategy: Place labels at polygon boundaries/edges, positioned outside features
    const labelFeatures = validFeatures
      .map((feature) => {
        // Calculate the centroid for reference
        let centroid;
        try {
          centroid = turf.centroid(feature);
        } catch (error) {
          console.warn('🏷️ Failed to calculate centroid for feature:', error);
          return null;
        }

        // Find the best point on the polygon boundary for label placement
        // This mimics biology drawings where labels point to edges
        let labelPoint = centroid.geometry;
        try {
          // Get polygon boundary/outline
          const bbox = turf.bbox(feature);
          const [minLng, minLat, maxLng, maxLat] = bbox;
          const bboxCenter = [(minLng + maxLng) / 2, (minLat + maxLat) / 2];
          const centroidCoords = centroid.geometry.coordinates;
          
          // Calculate direction from centroid to bbox center (usually points outward)
          const dx = bboxCenter[0] - centroidCoords[0];
          const dy = bboxCenter[1] - centroidCoords[1];
          const distance = Math.sqrt(dx * dx + dy * dy);
          
          // If polygon is very small, use centroid
          // Otherwise, try to find a point on the boundary
          if (distance > 0.0001) { // ~11 meters
            // Get the polygon coordinates
            let coords: number[][] = [];
            if (feature.geometry.type === 'Polygon') {
              coords = feature.geometry.coordinates[0]; // Outer ring
            } else if (feature.geometry.type === 'MultiPolygon') {
              // Use the largest polygon
              const polygons = feature.geometry.coordinates;
              let maxArea = 0;
              let largestPolygon = polygons[0];
              for (const poly of polygons) {
                const polyArea = turf.area(turf.polygon(poly));
                if (polyArea > maxArea) {
                  maxArea = polyArea;
                  largestPolygon = poly;
                }
              }
              coords = largestPolygon[0];
            }
            
            // Find the point on the boundary closest to the outward direction
            if (coords.length > 0) {
              let bestPoint = coords[0];
              let bestScore = -Infinity;
              
              // Sample points along the boundary
              const sampleStep = Math.max(1, Math.floor(coords.length / 20)); // Sample ~20 points
              for (let i = 0; i < coords.length; i += sampleStep) {
                const point = coords[i];
                const pointDx = point[0] - centroidCoords[0];
                const pointDy = point[1] - centroidCoords[1];
                
                // Score based on alignment with outward direction and distance from centroid
                const alignment = (pointDx * dx + pointDy * dy) / (distance * Math.sqrt(pointDx * pointDx + pointDy * pointDy) + 0.000001);
                const distFromCentroid = Math.sqrt(pointDx * pointDx + pointDy * pointDy);
                const score = alignment * distFromCentroid;
                
                if (score > bestScore) {
                  bestScore = score;
                  bestPoint = point;
                }
              }
              
              labelPoint = {
                type: 'Point',
                coordinates: bestPoint
              };
            }
          }
        } catch (error) {
          console.warn('🏷️ Failed to calculate boundary point, using centroid:', error);
          // Fallback to centroid
        }

        const p = feature.properties;
        let rawLabelText;
        
        if (labelProperty === 'wetland_code') {
          // Try multiple possible property names for wetland codes
          rawLabelText = p.wetland_code || p.wetlands_code || p.code || p.WETLAND_CODE || p.WETLANDS_CODE || p.CODE || 
                        p.attribute || p.ATTRIBUTE || p.wetland_id || p.WETLAND_ID;
        } else {
          rawLabelText = p[labelProperty];
        }
        
        // Format label text based on the type
        let labelText = rawLabelText;
        if (labelProperty === 'fld_zone') {
          // For flood zones, prefix with "Zone "
          labelText = `Zone ${rawLabelText}`;
        } else if (labelProperty === 'wetland_code') {
          // For wetland codes, use as-is
          labelText = rawLabelText;
        }
        
        // Calculate offset direction for label placement (outward from feature)
        let offsetX = 0;
        let offsetY = 0;
        try {
          const labelCoords = labelPoint.coordinates;
          const centroidCoords = centroid.geometry.coordinates;
          
          // Calculate direction vector from centroid to label point
          const dx = labelCoords[0] - centroidCoords[0];
          const dy = labelCoords[1] - centroidCoords[1];
          const dist = Math.sqrt(dx * dx + dy * dy);
          
          if (dist > 0.000001) {
            // Normalize and scale for offset (labels should be positioned outward)
            // Offset is in em units (relative to text size)
            const scale = 0.8; // Base offset scale
            offsetX = (dx / dist) * scale;
            offsetY = -(dy / dist) * scale; // Negative Y because screen Y is inverted
          }
        } catch (error) {
          // Default offset if calculation fails
          offsetX = 0;
          offsetY = -0.8; // Default: above the point
        }
        
        return {
          type: 'Feature',
          geometry: labelPoint,
          properties: {
            labelText: labelText,
            originalFeature: feature.properties,
            centroid: centroid.geometry.coordinates,
            offsetX: offsetX,
            offsetY: offsetY
          }
        };
      })
      .filter(Boolean); // Remove any null entries

    if (labelFeatures.length === 0) {
      if (onComplete) onComplete();
      return;
    }

    // Add source for environmental labels
    map.addSource('environmental-labels-source', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: labelFeatures
      }
    });

    // Preserve original casing for wetland codes; keep uppercase for others (e.g., FEMA zones)
    const textTransformValue = labelProperty === 'wetland_code' ? 'none' : 'uppercase';

    // Add text layer for labels with biology drawing style placement
    // Labels are positioned at polygon boundaries and offset outward
    map.addLayer({
      id: 'environmental-labels',
      type: 'symbol',
      source: 'environmental-labels-source',
      layout: {
        'text-field': ['get', 'labelText'],
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          8, 8,    // Base size
          12, 10,  // Medium zoom
          16, 12   // High zoom
        ],
        // Use variable anchor to allow Mapbox to find best non-overlapping position
        // This mimics biology drawings where labels are positioned around features
        'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
        // Use radial offset to position labels outward from feature edges (biology drawing style)
        'text-radial-offset': [
          'interpolate', ['linear'], ['zoom'],
          8, 0.6,   // Offset labels outward from feature edge
          12, 0.8,
          16, 1.0
        ],
        'text-allow-overlap': false,  // Prevent overlapping but allow repositioning
        'text-ignore-placement': false, // Let Mapbox optimize placement to avoid overlaps
        'text-optional': false,  // Show all labels (user wants to see all)
        'text-padding': 4,  // Add padding to prevent labels from touching features
        'text-max-angle': 45,  // Allow labels to rotate slightly for better placement
        'text-transform': textTransformValue,
        'text-letter-spacing': 0.1
      },
      paint: {
        'text-color': tabId === 'environmental-due-diligence-federal-wetlands' ? '#2563EB' : 
                     tabId === 'environmental-due-diligence-state-wetlands' ? '#16A34A' : '#DC2626', // Blue, Green, Red
        'text-halo-color': '#FFFFFF',
        'text-halo-width': 2,  // Good contrast halo for readability
        'text-opacity': 1  // Full opacity for readability
      }
    });

    // Call completion callback
    if (onComplete) onComplete();

  } catch (error) {
    console.error('🏷️ Error adding environmental labels:', error);
    // Call completion callback even on error
    if (onComplete) onComplete();
  }
};

// Function to remove environmental labels
const removeEnvironmentalLabels = (map: any) => {
  if (!map) return;

  try {
    // Remove environmental labels layer and source
    if (map.getLayer('environmental-labels')) {
      map.removeLayer('environmental-labels');
    }
    if (map.getSource('environmental-labels-source')) {
      map.removeSource('environmental-labels-source');
    }
  } catch (error) {
    console.error('Error removing environmental labels:', error);
  }
};

// Function to add parcel icon indicating AOI
const addParcelIcon = (map: any, aoiFeatures: any[]) => {
  if (!map || !aoiFeatures?.length) return;

  try {
    // Handle both single and multi-geometry features
    let combinedGeometry;
    
    if (aoiFeatures.length === 1) {
      combinedGeometry = aoiFeatures[0];
    } else {
      // Multiple features - handle them as a complete AOI
      const featureCollection = turf.featureCollection(aoiFeatures);
      try {
        // Try to union all polygons to get the true combined area
        let union = aoiFeatures[0];
        for (let i = 1; i < aoiFeatures.length; i++) {
          union = turf.union(union, aoiFeatures[i]);
        }
        combinedGeometry = union;
      } catch {
        // If union fails (e.g., non-overlapping polygons), use the feature collection
        // The centroid will represent the geometric center of all polygons
        combinedGeometry = featureCollection;
      }
    }

    // Get the bounding box to calculate strategic positioning
    const bbox = turf.bbox(combinedGeometry);
    const [minLng, minLat, maxLng, maxLat] = bbox;
    
    // For multi-polygon AOIs, position marker at the geographic center of the bounding box
    // This ensures it appears equidistant from all polygons, not biased toward any one
    const bboxCenter = [
      (minLng + maxLng) / 2,  // Longitude center of entire AOI
      (minLat + maxLat) / 2   // Latitude center of entire AOI
    ];
    
    // Calculate appropriate offset based on AOI size and separation
    const aoiHeight = maxLat - minLat;
    const aoiWidth = maxLng - minLng;
    
    // For widely separated polygons, use a more conservative offset
    // to keep the marker within reasonable screenshot bounds
    let offsetDistance;
    if (aoiHeight > 0.01 || aoiWidth > 0.01) {
      // Large or widely separated AOI - use smaller relative offset
      offsetDistance = Math.min(aoiHeight * 0.25, 0.005); // Max 25% of height or 0.005 degrees
    } else {
      // Compact AOI - use larger relative offset
      offsetDistance = aoiHeight * 0.4;
    }
    
    // Position marker above the geographic center (not the edge)
    const markerPosition = [
      bboxCenter[0], 
      bboxCenter[1] + offsetDistance  // Above the center of the entire AOI
    ];
    
    // Create arrow line from marker to the visual center of the AOI
    // Use bounding box center for the arrow target to make it clear it represents the entire area
    const arrowLine = turf.lineString([
      markerPosition,
      bboxCenter  // Points to the geographic center of the entire AOI
    ]);
    
    // Remove existing parcel icon and arrow if they exist
    if (map.getLayer('aoi-parcel-icon')) {
      map.removeLayer('aoi-parcel-icon');
    }
    if (map.getLayer('aoi-parcel-arrow')) {
      map.removeLayer('aoi-parcel-arrow');
    }
    if (map.getSource('aoi-parcel-icon-source')) {
      map.removeSource('aoi-parcel-icon-source');
    }
    if (map.getSource('aoi-parcel-arrow-source')) {
      map.removeSource('aoi-parcel-arrow-source');
    }

    // Load parcel icon if not already loaded
    if (!map.hasImage('parcel-icon')) {
      try {
        // Create a professional parcel/property icon using canvas
        const size = 32; // Reduced size for better compatibility
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        
        if (ctx) {
          // Clear canvas with transparent background
          ctx.clearRect(0, 0, size, size);

          // Draw AOI map pin (teardrop) with target rings
          const cx = size / 2;
          const cy = size * 0.40;
          const r = size * 0.28;
          const tipY = size * 0.92;

          // Teardrop pin shape
          ctx.beginPath();
          ctx.moveTo(cx, tipY);
          ctx.quadraticCurveTo(cx + r, cy + r, cx + r, cy);
          ctx.arc(cx, cy, r, 0, Math.PI, true);
          ctx.quadraticCurveTo(cx - r, cy + r, cx, tipY);
          ctx.closePath();
          ctx.fillStyle = '#2563EB';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();

          // Inner target ring
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.55, 0, 2 * Math.PI);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#2563EB';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();

          // Inner dot
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.22, 0, 2 * Math.PI);
          ctx.fillStyle = '#2563EB';
          ctx.fill();

          // Convert canvas to ImageData for Mapbox compatibility
          const imageData = ctx.getImageData(0, 0, size, size);

          // Add image to map using ImageData
          map.addImage('parcel-icon', {
            width: size,
            height: size,
            data: imageData.data
          });
        }
      } catch (error) {
        console.error('Error creating parcel icon:', error);
        // Fallback: create a simple circle icon
        const size = 32;
        const data = new Uint8Array(size * size * 4);
        
        // Create a simple blue circle
        for (let x = 0; x < size; x++) {
          for (let y = 0; y < size; y++) {
            const index = (y * size + x) * 4;
            const centerX = size / 2;
            const centerY = size / 2;
            const distance = Math.sqrt((x - centerX) ** 2 + (y - centerY) ** 2);
            
            if (distance <= size / 2 - 2) {
              // Blue circle
              data[index] = 37;     // R
              data[index + 1] = 99; // G
              data[index + 2] = 235; // B
              data[index + 3] = 255; // A
            } else if (distance <= size / 2) {
              // White border
              data[index] = 255;     // R
              data[index + 1] = 255; // G
              data[index + 2] = 255; // B
              data[index + 3] = 255; // A
            } else {
              // Transparent
              data[index + 3] = 0;
            }
          }
        }
        
        map.addImage('parcel-icon', {
          width: size,
          height: size,
          data: data
        });
      }
    }

    // Add source for the arrow line
    map.addSource('aoi-parcel-arrow-source', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [arrowLine]
      }
    });

    // Add source for the parcel icon (positioned above the parcel)
    map.addSource('aoi-parcel-icon-source', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: markerPosition
          },
          properties: {
            title: 'Project Area',
            description: 'Project area marker used for screenshots'
          }
        }]
      }
    });

    // Add arrow line layer (render first, behind the icon)
    map.addLayer({
      id: 'aoi-parcel-arrow',
      type: 'line',
      source: 'aoi-parcel-arrow-source',
      paint: {
        'line-color': '#1D4ED8', // Darker blue for better contrast
        'line-width': [
          'interpolate', ['linear'], ['zoom'],
          8, 3,   // At zoom 8, width 3px
          12, 4,  // At zoom 12, width 4px
          16, 5   // At zoom 16, width 5px
        ],
        'line-opacity': 0.9,
        'line-dasharray': [3, 2] // More prominent dashed pattern
      }
    });

    // Add symbol layer for the parcel icon (render on top of arrow)
    map.addLayer({
      id: 'aoi-parcel-icon',
      type: 'symbol',
      source: 'aoi-parcel-icon-source',
      layout: {
        'icon-image': 'parcel-icon',
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          8, 1.0,   // At zoom 8, size 1.0
          12, 1.2,  // At zoom 12, size 1.2
          16, 1.5   // At zoom 16, size 1.5
        ],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': 'Project Location',
        'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          8, 10,   // At zoom 8, size 10
          12, 12,  // At zoom 12, size 12
          16, 14   // At zoom 16, size 14
        ],
        'text-offset': [0, 2.5],
        'text-anchor': 'top',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.1
      },
      paint: {
        'text-color': '#FFFFFF',
        'text-halo-color': '#2563EB',
        'text-halo-width': 2,
        'text-opacity': 1,
        'icon-opacity': 1
      }
    });

  } catch (error) {
    console.error('Error adding parcel icon:', error);
  }
};

// Function to remove parcel icon
const removeParcelIcon = (map: any) => {
  if (!map) return;

  try {
    // Remove parcel icon layer and source
    if (map.getLayer('aoi-parcel-icon')) {
      map.removeLayer('aoi-parcel-icon');
    }
    if (map.getSource('aoi-parcel-icon-source')) {
      map.removeSource('aoi-parcel-icon-source');
    }
    
    // Remove arrow layer and source
    if (map.getLayer('aoi-parcel-arrow')) {
      map.removeLayer('aoi-parcel-arrow');
    }
    if (map.getSource('aoi-parcel-arrow-source')) {
      map.removeSource('aoi-parcel-arrow-source');
    }
  } catch (error) {
    console.error('Error removing parcel icon:', error);
  }
};

// Function to check if map is ready for screenshot
const isMapReady = (map: any) => {
  if (!map || !map.current) return false;
  
  // Check if style is loaded
  if (!map.current.isStyleLoaded()) return false;
  
  // Check if map is idle (no animations or transitions)
  if (map.current.isMoving() || map.current.isZooming()) return false;
  
  // Check if all sources are loaded
  const style = map.current.getStyle();
  if (!style || !style.sources) return false;
  
  // Check if any sources are still loading
  const sourceEntries = Object.entries(style.sources);
  const isLoading = sourceEntries.some(([sourceId, source]: [string, any]) => {
    if (!source) return false;
    // For vector and raster sources, check loaded status
    if (source.type === 'vector' || source.type === 'raster') {
      return !map.current.isSourceLoaded(sourceId);
    }
    return false;
  });
  
  if (isLoading) return false;
  
  return true;
};

// Function to fetch zoneScreenshot PNG from Zoneomics API via backend proxy
// Returns a result object with success status, data, and optional message
const fetchZoneScreenshot = async (lat: number, lng: number, mapZoomLevel: number = 15): Promise<ZoneScreenshotResult> => {
  try {
    const baseUrl = import.meta.env.VITE_API_BASE_URL;
    const { auth } = await import('@/lib/firebase');
    const token = await auth.currentUser?.getIdToken();
    
    const url = `${baseUrl}/zoning/zone-screenshot?lat=${lat}&lng=${lng}&map_zoom_level=${mapZoomLevel}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
      },
    });
    
    if (!response.ok) {
      console.warn(`Zone screenshot: HTTP ${response.status} for (${lat}, ${lng})`);
      return {
        success: false,
        message: `Unable to fetch zoning data (HTTP ${response.status})`
      };
    }
    
    // Check content-type to handle JSON "no data" response vs PNG image
    const contentType = response.headers.get('content-type') || '';
    
    if (contentType.includes('application/json')) {
      // Backend returned JSON indicating no data available
      const data = await response.json();
      if (data.noData || !data.screenshot) {
        console.log(`Zone screenshot: no data available - ${data.message || 'No data found at this place'}`);
        return {
          success: false,
          message: data.message || 'Zoning data is not available for this location'
        };
      }
      // If JSON contains base64 screenshot, return it
      if (data.screenshot) {
        return {
          success: true,
          data: data.screenshot
        };
      }
    }
    
    // Validate that we're receiving an image
    if (!contentType.includes('image/')) {
      console.warn(`Zone screenshot: unexpected content-type ${contentType}`);
      return {
        success: false,
        message: 'Unexpected response format from zoning service'
      };
    }
    
    // Convert blob to data URL (for PNG images)
    const blob = await response.blob();
    
    // Check if blob is empty or too small to be a valid image
    if (blob.size < 100) {
      return {
        success: false,
        message: 'Zoning data is not available for this location'
      };
    }
    
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        if (dataUrl && dataUrl.length > 100) {
          resolve({
            success: true,
            data: dataUrl
          });
        } else {
          resolve({
            success: false,
            message: 'Zoning data is not available for this location'
          });
        }
      };
      reader.onerror = () => {
        resolve({
          success: false,
          message: 'Failed to process zoning image data'
        });
      };
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error(`Error fetching zoneScreenshot for (${lat}, ${lng}):`, error);
    return {
      success: false,
      message: 'Unable to fetch zoning data. Please try again later.'
    };
  }
};

// Function to detect separate/disconnected AOIs from a list of features
const detectSeparateAOIs = (features: any[]): any[][] => {
  if (!features || features.length === 0) {
    return [];
  }
  
  if (features.length === 1) {
    return [[features[0]]];
  }
  
  // Use union-find approach to group connected features
  // Initialize: each feature is its own group
  const groups: number[][] = features.map((_, i) => [i]);
  
  // Check all pairs of features
  for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
      try {
        const featureI = features[i];
        const featureJ = features[j];
        
        // Check if features intersect or touch (not disjoint)
        const isDisjoint = turf.booleanDisjoint(featureI, featureJ);
        
        if (!isDisjoint) {
          // They are connected, merge their groups
          let groupIIdx: number | null = null;
          let groupJIdx: number | null = null;
          
          for (let idx = 0; idx < groups.length; idx++) {
            if (groups[idx].includes(i)) {
              groupIIdx = idx;
            }
            if (groups[idx].includes(j)) {
              groupJIdx = idx;
            }
          }
          
          // Merge groups if they're different
          if (groupIIdx !== null && groupJIdx !== null && groupIIdx !== groupJIdx) {
            // Merge groupJ into groupI
            groups[groupIIdx].push(...groups[groupJIdx]);
            groups.splice(groupJIdx, 1);
          }
        }
      } catch (error) {
        console.warn(`Error checking connection between features ${i} and ${j}:`, error);
        // If check fails, treat as separate
        continue;
      }
    }
  }
  
  // Convert group indices to actual features
  const separateAOIs: any[][] = [];
  for (const group of groups) {
    const aoiFeatures = group.map(idx => features[idx]);
    separateAOIs.push(aoiFeatures);
  }
  
  return separateAOIs;
};

// Function to capture map screenshot for specific tab with optional map fitting
export const captureMapScreenshot = ((map: any, aoiFeatures: any, tabId: string, shouldFitMap: boolean = false, bufferMiles?: number, onSuccess?: (dataUrl: string | string[] | ZoneScreenshotResult) => void, environmentalData?: any, showParcelOverlay: boolean = true, maxWaitMs?: number, speciesData?: any[]) => {
  // Special handling for zoning tab - use zoneScreenshot API instead of map capture
  if (tabId === 'zoning' && aoiFeatures?.length > 0) {
    try {
      // Detect separate AOIs
      const separateAOIs = detectSeparateAOIs(aoiFeatures);
      console.log(`Detected ${separateAOIs.length} separate AOI(s) for zone screenshots`);
      
      // Create all fetch promises immediately - they will all execute in parallel
      // Using Promise.allSettled to ensure all requests complete even if some fail
      const screenshotPromises = separateAOIs.map(async (aoiGroup, index) => {
        // Calculate centroid for this AOI group
        const aoiCollection = turf.featureCollection(aoiGroup);
        const centroid = turf.centroid(aoiCollection);
        const [lng, lat] = centroid.geometry.coordinates;
        
        console.log(`[Async] Starting zone screenshot fetch ${index + 1}/${separateAOIs.length} at (${lat}, ${lng})`);
        
        // Fetch zoneScreenshot PNG from API - this is async and non-blocking
        const result = await fetchZoneScreenshot(lat, lng, 15);
        console.log(`[Async] Completed zone screenshot fetch ${index + 1}/${separateAOIs.length}: ${result.success ? 'success' : result.message}`);
        return { index, result };
      });
      
      // All promises are created and executing in parallel now
      // Wait for all screenshots to complete (using allSettled to handle partial failures gracefully)
      Promise.allSettled(screenshotPromises)
        .then((settledResults) => {
          // Extract results, maintaining order
          const orderedResults = settledResults
            .filter((r): r is PromiseFulfilledResult<{ index: number; result: ZoneScreenshotResult }> => 
              r.status === 'fulfilled'
            )
            .sort((a, b) => a.value.index - b.value.index)
            .map(r => r.value.result);
          
          // Separate successful screenshots and messages
          const successfulScreenshots = orderedResults
            .filter(r => r.success && r.data)
            .map(r => r.data as string);
          
          // Collect unique messages from failed fetches
          const failureMessages = orderedResults
            .filter(r => !r.success && r.message)
            .map(r => r.message as string);
          const uniqueMessages = [...new Set(failureMessages)];
          
          console.log(`[Async] Completed all zone screenshot fetches: ${successfulScreenshots.length}/${separateAOIs.length} successful`);
          
          if (onSuccess) {
            if (successfulScreenshots.length > 0) {
              // Return array of screenshots (or single string for backward compatibility if only one)
              if (successfulScreenshots.length === 1) {
                onSuccess(successfulScreenshots[0]);
              } else {
                onSuccess(successfulScreenshots);
              }
            } else {
              // All screenshots failed - return the message
              const message = uniqueMessages.length > 0 
                ? uniqueMessages[0] 
                : 'Zoning data is not available for this location';
              console.warn(`[Async] All zone screenshot fetches failed: ${message}`);
              // Return a result object with the message
              onSuccess({ success: false, message } as any);
            }
          }
        })
        .catch((error) => {
          console.error('[Async] Error in Promise.allSettled for zone screenshots:', error);
          if (onSuccess) {
            onSuccess({ success: false, message: 'Failed to fetch zoning data' } as any);
          }
        });
      return;
    } catch (error) {
      console.error('Error detecting separate AOIs for zoneScreenshot:', error);
      // Fallback to single screenshot if detection fails
      try {
        const aoiCollection = turf.featureCollection(aoiFeatures);
        const centroid = turf.centroid(aoiCollection);
        const [lng, lat] = centroid.geometry.coordinates;
        
        fetchZoneScreenshot(lat, lng, 15)
          .then((result) => {
            if (onSuccess) {
              if (result.success && result.data) {
                onSuccess(result.data);
              } else {
                // Return the result object with the message
                onSuccess({ success: false, message: result.message || 'Zoning data is not available for this location' } as any);
              }
            }
          });
      } catch (fallbackError) {
        console.error('Error calculating centroid for zoneScreenshot:', fallbackError);
        if (onSuccess) {
          onSuccess({ success: false, message: 'Unable to process location for zoning data' } as any);
        }
      }
      return;
    }
  }
  
  // Regular map capture for non-zoning tabs
  if (!map.current) return;
  
  let retryCount = 0;
  let parcelIconAdded = false;
  let environmentalLabelsAdded = false;
  const effectiveMaxRetries = Math.max(1, Math.ceil(((maxWaitMs ?? DEFAULT_MAX_WAIT_MS) / RETRY_DELAY)));
  let visibilityListenerAttached = false;
  
  const doCapture = () => {
    try {
      // If tab is not visible, pause capture until it becomes visible.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (!visibilityListenerAttached) {
          visibilityListenerAttached = true;
          const onVisible = () => {
            visibilityListenerAttached = false;
            try { document.removeEventListener('visibilitychange', onVisible as any); } catch {}
            setTimeout(() => doCapture(), 50);
          };
          try {
            document.addEventListener('visibilitychange', onVisible as any, { once: true } as any);
          } catch {
            // Fallback if options not supported
            document.addEventListener('visibilitychange', onVisible as any);
          }
          try { console.info('Page hidden - pausing screenshot capture until visible'); } catch {}
        }
        return;
      }

      // Check if map is ready
      if (!isMapReady(map)) {
        if (retryCount >= effectiveMaxRetries) {
          console.error('Max retries reached waiting for map to be ready');
          return;
        }
        retryCount++;
        console.warn(`Map not ready for screenshot capture, retry ${retryCount}/${effectiveMaxRetries}...`);
        setTimeout(() => doCapture(), RETRY_DELAY);
        return;
      }

      if (!showParcelOverlay) {
        try {
          removeParcelIcon(map.current); // safe even if nothing exists
        } catch (e) {
          console.warn('Tried to remove stale parcel overlay:', e);
        }
      }

      // Add parcel icon before capturing (only once)
      if (showParcelOverlay && !parcelIconAdded && aoiFeatures?.length > 0) {
        addParcelIcon(map.current, aoiFeatures);
        parcelIconAdded = true;
        
        // Use requestAnimationFrame for faster, more reliable render detection
        // Two frames ensures the icon is fully rendered
        requestAnimationFrame(() => {
          requestAnimationFrame(() => doCapture());
        });
        return;
      }

      // Add environmental labels for environmental due diligence tabs (only once)
      if (!environmentalLabelsAdded && environmentalData && 
          ['environmental-due-diligence-federal-wetlands', 'environmental-due-diligence-state-wetlands', 'environmental-due-diligence-fema'].includes(tabId)) {
        
        addEnvironmentalLabels(map.current, tabId, environmentalData, 0, () => {
          environmentalLabelsAdded = true;
          
          // Use requestAnimationFrame for faster, more reliable render detection
          requestAnimationFrame(() => {
            requestAnimationFrame(() => doCapture());
          });
        });
        
        return;
      }

      // Force a repaint to ensure the canvas is up to date
      map.current.triggerRepaint();
      
      // Use requestAnimationFrame for precise timing after repaint
      requestAnimationFrame(() => {
        try {
          // Define fixed dimensions for the screenshot (16:9 aspect ratio)
          const targetWidth = 1280;
          const targetHeight = 720;

          // Get the current map canvas
          const mapCanvas = map.current!.getCanvas();
          
          // Validate canvas dimensions
          if (mapCanvas.width === 0 || mapCanvas.height === 0) {
            if (retryCount >= effectiveMaxRetries) {
              console.error('Max retries reached waiting for valid canvas dimensions');
              return;
            }
            retryCount++;
            console.warn(`Map canvas has invalid dimensions, retry ${retryCount}/${effectiveMaxRetries}...`);
            setTimeout(() => doCapture(), RETRY_DELAY);
            return;
          }
          
          // Create a temporary canvas with our target dimensions
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = targetWidth;
          tempCanvas.height = targetHeight;
          const ctx = tempCanvas.getContext('2d');
          
          if (ctx) {
            // Set background color
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, targetWidth, targetHeight);
            
            // Calculate scaling to maintain aspect ratio while fitting the map
            const mapAspect = mapCanvas.width / mapCanvas.height;
            const targetAspect = targetWidth / targetHeight;
            
            let drawWidth = targetWidth;
            let drawHeight = targetHeight;
            let offsetX = 0;
            let offsetY = 0;
            
            if (mapAspect > targetAspect) {
              // Map is wider than target - scale to height
              drawWidth = targetHeight * mapAspect;
              offsetX = -(drawWidth - targetWidth) / 2;
            } else {
              // Map is taller than target - scale to width
              drawHeight = targetWidth / mapAspect;
              offsetY = -(drawHeight - targetHeight) / 2;
            }

            // Draw the map centered in our fixed-size canvas
            ctx.drawImage(
              mapCanvas,
              offsetX,
              offsetY,
              drawWidth,
              drawHeight
            );

            // Check if the canvas actually has content (not just white)
            const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
            const hasContent = imageData.data.some((pixel, index) => {
              // Check for non-white, non-transparent pixels
              if (index % 4 === 3) return false; // Skip alpha channel
              return pixel < 250; // Consider near-white as content
            });

            if (!hasContent) {
              if (retryCount >= effectiveMaxRetries) {
                console.error('Max retries reached waiting for canvas content');
                return;
              }
              retryCount++;
              console.warn(`Canvas appears to be blank/white, retry ${retryCount}/${effectiveMaxRetries}...`);
              setTimeout(() => doCapture(), RETRY_DELAY);
              return;
            }
            
            // Draw legend unless explicitly suppressed for a tab
            // Suppress for farmland classification to save space
            if (tabId !== 'soil-survey-farmland_classification') {
              // Pass species data for protected species analysis
              const legendData = getLegendData(tabId, tabId === 'protected-species-analysis' ? speciesData : undefined);
              if (legendData) {
                drawLegend(ctx, legendData, targetWidth, targetHeight, tabId);
              }
            }

            // Add a border
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 2;
            ctx.strokeRect(0, 0, targetWidth, targetHeight);
            
            // Convert to data URL
            const dataUrl = tempCanvas.toDataURL('image/jpeg', 0.9);
            
            // Remove parcel icon and environmental labels after capturing
            // (safe to call even if they weren't added this run)
            try { removeParcelIcon(map.current); } catch {}
            try { if (environmentalLabelsAdded) removeEnvironmentalLabels(map.current); } catch {}
            
            // Call success callback if provided
            if (onSuccess) {
              onSuccess(dataUrl);
            }
            
            return dataUrl;
          }
        } catch (error) {
          console.error('Error in delayed capture:', error);
          // Remove parcel icon and environmental labels on error (always try)
          try { removeParcelIcon(map.current); } catch {}
          try { if (environmentalLabelsAdded) removeEnvironmentalLabels(map.current); } catch {}
         if (retryCount >= effectiveMaxRetries) {
            console.error('Max retries reached after error');
            return;
          }
          retryCount++;
          setTimeout(() => doCapture(), RETRY_DELAY);
        }
      }); // requestAnimationFrame callback
      
    } catch (error) {
      console.error('Error capturing map screenshot:', error);
      // Remove parcel icon and environmental labels on error (always try)
      try { removeParcelIcon(map.current); } catch {}
      try { if (environmentalLabelsAdded) removeEnvironmentalLabels(map.current); } catch {}
      if (retryCount >= effectiveMaxRetries) {
        console.error('Max retries reached after error');
        return;
      }
      retryCount++;
      setTimeout(() => doCapture(), RETRY_DELAY);
    }
  };

  if (shouldFitMap) {
    // Fit map first, then capture after map finishes moving
    if (bufferMiles !== undefined) {
      // Use buffer for T&E species and archaeological tabs
      fitMapToAOIWithBuffer(map, aoiFeatures, bufferMiles);
    } else {
      // Use regular AOI fit for wetlands
      fitMapToAOI(map, aoiFeatures);
    }
    
    // Wait for map to finish moving before capturing
    map.current.once('moveend', () => {
      // Reset retry count for the actual capture
      retryCount = 0;
      // Wait one more frame to ensure everything is rendered
      requestAnimationFrame(() => {
        doCapture();
      });
    });
  } else {
    // Capture immediately without fitting
    doCapture();
  }
});

// Export parcel icon and environmental labeling functions for use in other components
export { addParcelIcon, removeParcelIcon, addEnvironmentalLabels, removeEnvironmentalLabels };
