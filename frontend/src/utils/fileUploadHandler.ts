import { Feature, FeatureCollection } from 'geojson';
import * as tj from '@tmcw/togeojson';
import JSZip from 'jszip';
import mapboxgl from 'mapbox-gl';
import { db, auth } from '@/lib/firebase';
import { 
  doc, 
  getDoc, 
  updateDoc, 
  serverTimestamp,
  arrayUnion,
  arrayRemove,
  addDoc,
  collection,
  increment 
} from 'firebase/firestore';
import { notifyFeaturesUpdated } from './mapEvents';
import { initializeAOIForProject } from './aoiProjectSync';
import { areaInAcres } from './areaUtils';
import { toast } from 'sonner';
import { analyticsService } from '@/services/analytics';

// Interface for stored AOI features
interface AOIFeature extends Feature {
  id: string;
  properties: {
    name: string;
    source: 'upload' | 'draw' | 'parcel';
    uploadedAt?: string;
    drawnAt?: string;
    fileName?: string;
    visible: boolean;
    fillColor: string;
    fillOpacity: number;
    strokeColor: string;
    strokeWidth: number;
    projectId?: string;
    userId?: string;
    epsaFeatureType?: 'aoi' | 'exclusion';
    [key: string]: any;
  };
}

// Current project ID management
let currentProjectId: string | null = null;

export const getCurrentProjectId = (): string | null => {
  return currentProjectId;
};

export const setCurrentProjectId = (projectId: string | null): void => {
  currentProjectId = projectId;
};

// Helper function to get current user
const getCurrentUser = () => {
  return auth.currentUser;
};

// Firebase AOI Storage Functions
export const getAOIFeatures = async (projectId?: string): Promise<AOIFeature[]> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    const effectiveProjectId = projectId || currentProjectId;
    if (!effectiveProjectId) {
      return [];
    }
    
    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      console.error('Project not found in Firebase');
      return [];
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      console.error('User not authorized to access this project');
      return [];
    }

    const storedFeatures = projectData.aoiFeatures || [];
    
    // Deserialize geometry from JSON strings back to objects
    const features: AOIFeature[] = storedFeatures.map((feature: any) => ({
      ...feature,
      geometry: typeof feature.geometry === 'string' ? JSON.parse(feature.geometry) : feature.geometry
    }));
    
    return features;
  } catch (error) {
    console.error('Error fetching AOI features:', error);
    return [];
  }
};

// Event for notifying project creation
const notifyProjectCreated = (projectId: string, projectName: string, projectType: string) => {
  const event = new CustomEvent('project-created', {
    detail: {
      id: projectId,
      projectName,
      projectType
    }
  });
  window.dispatchEvent(event);
};

export const addAOIFeature = async (feature: AOIFeature, projectId?: string): Promise<string | null> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    let effectiveProjectId = projectId || currentProjectId;

    // If no project ID is provided, check URL and create new project if needed
    if (!effectiveProjectId) {
      // Check URL for project ID
      const urlParams = new URLSearchParams(window.location.search);
      const urlProjectId = urlParams.get('projectId');

      if (urlProjectId) {
        // Verify the project exists and user has access
        const projectRef = doc(db, 'projects', urlProjectId);
        const projectDoc = await getDoc(projectRef);
        
        if (projectDoc.exists() && projectDoc.data().userId === user.uid) {
          effectiveProjectId = urlProjectId;
          setCurrentProjectId(effectiveProjectId);
        }
      }

      // If still no valid project ID, create a new project
      if (!effectiveProjectId) {
        const projectData = {
          projectName: 'Untitled Project',
          projectType: 'solar',
          userId: user.uid,
          totalAreaAcres: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        const docRef = await addDoc(collection(db, 'projects'), projectData);
        
        // Add the document ID as projectId field
        await updateDoc(docRef, {
          projectId: docRef.id
        });
        effectiveProjectId = docRef.id;
        setCurrentProjectId(effectiveProjectId);

        // Get current map position from the global map instance
        const map = (window as any).mapInstance;
        const center = map?.getCenter();
        const zoom = map?.getZoom();

        // Update URL with ordered parameters
        const orderedParams = new URLSearchParams();
        orderedParams.append('projectId', effectiveProjectId);
        
        if (center) {
          orderedParams.append('lat', center.lat.toFixed(6));
          orderedParams.append('lng', center.lng.toFixed(6));
        }
        if (zoom) {
          orderedParams.append('zoom', zoom.toFixed(2));
        }

        // Update URL without navigation
        window.history.replaceState({}, '', `?${orderedParams.toString()}`);

        // Initialize AOI for the new project
        if (map) {
          await initializeAOIForProject(effectiveProjectId, map);
        }

        // Notify about project creation to update UI state
        notifyProjectCreated(effectiveProjectId, projectData.projectName, projectData.projectType);
        
        // Track project creation funnel (when project is auto-created)
        try {
          const userEmail = user?.email;
          if (userEmail) {
            console.log('[Analytics] ✅ Tracking project creation (auto-created via drawing):', {
              projectId: effectiveProjectId,
              projectType: projectData.projectType,
              email: userEmail,
              projectName: projectData.projectName
            });
            analyticsService.trackProjectCreatedFunnel(
              effectiveProjectId,
              projectData.projectType,
              userEmail,
              projectData.projectName
            );
          } else {
            console.warn('[Analytics] ⚠️ Cannot track project creation - user email not available', {
              userId: user?.uid,
              hasUser: !!user,
              userObject: user
            });
          }
        } catch (trackingError) {
          console.error('[Analytics] ❌ Error tracking project creation:', trackingError);
        }
      }
    }

    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      throw new Error('Project not found in Firebase');
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      throw new Error('User not authorized to modify this project');
    }

    // Backfill totalAreaAcres if missing
    let usedAcres = projectData.totalAreaAcres;
    if (usedAcres == null) {
      const existing: any[] = projectData.aoiFeatures || [];
      usedAcres = existing.reduce((sum, af) => {
        const geom = JSON.parse(af.geometry);
        return sum + areaInAcres({ type: 'Feature', geometry: geom, properties: af.properties });
      }, 0);
      // Persist the backfilled total
      await updateDoc(projectRef, { totalAreaAcres: usedAcres });
    }

    // Cumulative area check
    const newAcres = areaInAcres(feature);
    if (usedAcres + newAcres > 5000) {
      toast.error('Project AOI is exceeding 5000 acres.');
      return null;
    }

    // Add projectId and userId to feature properties and serialize geometry
    const featureWithProjectData = {
      ...feature,
      geometry: JSON.stringify(feature.geometry), // Serialize geometry to avoid nested arrays
      properties: {
        ...feature.properties,
        projectId: effectiveProjectId,
        userId: user.uid
      }
    };

    await updateDoc(projectRef, {
      aoiFeatures: arrayUnion(featureWithProjectData),
      totalAreaAcres: increment(newAcres),
      updatedAt: serverTimestamp()
    });
    
    // Track AOI addition funnel
    const finalTotalAcres = (usedAcres + newAcres);
    const projectType = projectData.projectType || 'solar';
    if (user?.email) {
      analyticsService.trackAOIAddedFunnel(
        effectiveProjectId,
        { projectType, projectComponents: projectData.projectComponents },
        user.email,
        finalTotalAcres,
        1 // Single feature added
      );
    }
    
    notifyFeaturesUpdated();
    return feature.id;
  } catch (error) {
    console.error('Error saving AOI feature:', error);
    return null;
  }
};

// prevent spamming the “over 5 000 acres” toast
let updateAOINotified = false;

export const updateAOIFeature = async (id: string, updates: Partial<AOIFeature>, projectId?: string): Promise<boolean> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    const effectiveProjectId = projectId || currentProjectId;
    if (!effectiveProjectId) {
      throw new Error('No project ID provided');
    }

    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      throw new Error('Project not found in Firebase');
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      throw new Error('User not authorized to modify this project');
    }

    const storedFeatures = projectData.aoiFeatures || [];
    
    // Normalize id to string so we match stored ids (e.g. after reload from Mapbox queryRenderedFeatures)
    const normalizedId = String(id);
    
    // Deserialize stored features
    const currentFeatures: AOIFeature[] = storedFeatures.map((feature: any) => ({
      ...feature,
      geometry: typeof feature.geometry === 'string' ? JSON.parse(feature.geometry) : feature.geometry
    }));
    
    const featureIndex = currentFeatures.findIndex(f => f.id === normalizedId);
    
    if (featureIndex === -1) {
      throw new Error('AOI feature not found in project');
    }

    // Update the feature
    const updatedFeature: AOIFeature = {
      ...currentFeatures[featureIndex],
      ...updates,
      properties: {
        ...currentFeatures[featureIndex].properties,
        ...updates.properties,
        projectId: effectiveProjectId,
        userId: user.uid
      }
    };

    // ── AREA DIFF & CUMULATIVE CHECK ────────────────────────
    // 1) Compute old vs. new area
    const oldAcres = areaInAcres(currentFeatures[featureIndex]);
    const newAcres = areaInAcres(updatedFeature);
    const deltaAcres = newAcres - oldAcres;

    // 2) Prevent going over 5000 acres
    const usedAcres = projectData.totalAreaAcres ?? 0;
    if (usedAcres + deltaAcres > 5000) {
      if (!updateAOINotified) {
        toast.error('Project AOI exceeds 5,000 acres.');
        updateAOINotified = true;
        setTimeout(() => { updateAOINotified = false }, 2000);
      }
      return false;
    }

    // Serialize features for storage
    const updatedFeaturesForStorage = [...currentFeatures];
    updatedFeaturesForStorage[featureIndex] = updatedFeature;
    
    const serializedFeatures = updatedFeaturesForStorage.map(feature => ({
      ...feature,
      geometry: JSON.stringify(feature.geometry)
    }));

    await updateDoc(projectRef, {
      aoiFeatures: serializedFeatures,
      totalAreaAcres: increment(deltaAcres),
      updatedAt: serverTimestamp()
    });

    notifyFeaturesUpdated();
    return true;
  } catch (error) {
    console.error('Error updating AOI feature:', error);
    return false;
  }
};

export const removeAOIFeature = async (id: string, projectId?: string): Promise<boolean> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    const effectiveProjectId = projectId || currentProjectId;
    if (!effectiveProjectId) {
      throw new Error('No project ID provided');
    }

    const normalizedId = String(id);

    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      throw new Error('Project not found in Firebase');
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      throw new Error('User not authorized to modify this project');
    }

    const storedFeatures = projectData.aoiFeatures || [];
    
    // Find the stored feature (with serialized geometry) to remove
    const featureToRemove = storedFeatures.find((f: any) => String(f.id) === normalizedId);
    
    if (!featureToRemove) {
      throw new Error('AOI feature not found in project');
    }

    // Calculate how many acres to subtract from the running total
    const geom = JSON.parse(featureToRemove.geometry);
    const removedAcres = areaInAcres({
      type: 'Feature',
      geometry: geom,
      properties: featureToRemove.properties
    });

    await updateDoc(projectRef, {
      aoiFeatures: arrayRemove(featureToRemove),
      totalAreaAcres: increment(-removedAcres),
      updatedAt: serverTimestamp()
    });

    notifyFeaturesUpdated();
    return true;
  } catch (error) {
    console.error('Error removing AOI feature:', error);
    return false;
  }
};

export const removeAOIFeaturesByDrawIds = async (drawIds: string[], projectId?: string): Promise<boolean> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    const effectiveProjectId = projectId || currentProjectId;
    if (!effectiveProjectId) {
      throw new Error('No project ID provided');
    }

    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      throw new Error('Project not found in Firebase');
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      throw new Error('User not authorized to modify this project');
    }

    const storedFeatures = projectData.aoiFeatures || [];
    const originalCount = storedFeatures.length;
    
    // Filter out features that match any of the draw IDs
    const filteredFeatures = storedFeatures.filter((f: any) => {
      const featureId = f.id?.toString() || '';
      const shouldRemove = drawIds.some(drawId => 
        drawId === featureId || 
        drawId === f.id ||
        String(drawId) === String(f.id)
      );
      return !shouldRemove;
    });

    if (filteredFeatures.length !== originalCount) {
      await updateDoc(projectRef, {
        aoiFeatures: filteredFeatures,
        updatedAt: serverTimestamp()
      });
      notifyFeaturesUpdated();
    }
    
    return true;
  } catch (error) {
    console.error('Error removing AOI features by draw IDs:', error);
    return false;
  }
};

export const clearAllAOIFeatures = async (projectId?: string): Promise<boolean> => {
  try {
    const user = getCurrentUser();
    if (!user) {
      throw new Error('No authenticated user');
    }

    const effectiveProjectId = projectId || currentProjectId;
    if (!effectiveProjectId) {
      throw new Error('No project ID provided');
    }

    const projectRef = doc(db, 'projects', effectiveProjectId);
    const projectDoc = await getDoc(projectRef);
    
    if (!projectDoc.exists()) {
      throw new Error('Project not found in Firebase');
    }

    const projectData = projectDoc.data();
    
    // Verify access: owner or sharedWith contains user
    const isOwner = projectData.userId === user.uid;
    const isSharedUser = Array.isArray(projectData.sharedWith) && projectData.sharedWith.includes(user.uid);
    if (!isOwner && !isSharedUser) {
      throw new Error('User not authorized to modify this project');
    }

    await updateDoc(projectRef, {
      aoiFeatures: [],
      updatedAt: serverTimestamp()
    });

    notifyFeaturesUpdated();
    return true;
  } catch (error) {
    console.error('Error clearing AOI features:', error);
    return false;
  }
};

// Function to update feature by Draw ID (since Mapbox Draw assigns its own IDs)
export const updateAOIFeatureByGeometry = async (updatedFeature: Feature, projectId?: string): Promise<boolean> => {
  const effectiveProjectId = projectId || currentProjectId || undefined;
  const features = await getAOIFeatures(effectiveProjectId);
  
  // Try to find matching feature by comparing geometry or properties
  const index = features.findIndex(f => {
    // First try to match by draw ID if it exists
    if (updatedFeature.id && f.id === updatedFeature.id) {
      return true;
    }
    
    // Fallback: match by approximate geometry comparison
    if (f.geometry.type === updatedFeature.geometry.type) {
      // For polygons, compare first few coordinates
      if (f.geometry.type === 'Polygon' && updatedFeature.geometry.type === 'Polygon') {
        const existingCoords = f.geometry.coordinates[0];
        const updatedCoords = updatedFeature.geometry.coordinates[0];
        
        if (existingCoords.length === updatedCoords.length) {
          // Check if first 3 coordinates are close (within small tolerance)
          const tolerance = 0.00001;
          for (let i = 0; i < Math.min(3, existingCoords.length - 1); i++) {
            const existingPoint = existingCoords[i];
            const updatedPoint = updatedCoords[i];
            
            if (Math.abs(existingPoint[0] - updatedPoint[0]) > tolerance ||
                Math.abs(existingPoint[1] - updatedPoint[1]) > tolerance) {
              return false;
            }
          }
          return true;
        }
      }
    }
    
    return false;
  });
  
  if (index !== -1) {
    const existingFeature = features[index];
    // Update the feature while preserving AOI-specific properties
    const updatedAOIFeature: AOIFeature = {
      ...updatedFeature,
      id: existingFeature.id, // Keep original AOI ID
      properties: {
        ...existingFeature.properties, // Preserve AOI properties
        ...updatedFeature.properties, // Apply any new properties
        source: existingFeature.properties.source, // Ensure source doesn't change
        updatedAt: new Date().toISOString()
      }
    };
    
    await updateAOIFeature(existingFeature.id, updatedAOIFeature, effectiveProjectId);
    notifyFeaturesUpdated();
    return true;
  }
  
  return false;
};

// Helper to read file as text
const readFileAsText = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
};

// Helper to read file as array buffer
const readFileAsArrayBuffer = (file: File): Promise<ArrayBuffer> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
};

// Helper to parse KML string to GeoJSON
const parseKMLToGeoJSON = (kmlString: string): FeatureCollection => {
  const parser = new DOMParser();
  const kml = parser.parseFromString(kmlString, 'text/xml');
  return tj.kml(kml) as FeatureCollection;
};

// Helper to repair invalid geometries using Turf.js
const repairGeometry = async (feature: Feature): Promise<Feature> => {
  try {
    // Import turf functions dynamically to avoid bundle size issues
    const turf = await import('@turf/turf');
    
    // Check if geometry is valid
    if (turf.booleanValid(feature)) {
      return feature;
    }
    
    console.log('Repairing invalid geometry:', feature.id || 'unknown');
    
    // Try to repair the geometry
    let repairedFeature = feature;
    
    // Method 1: Try to clean the geometry
    try {
      const cleaned = turf.cleanCoords(feature);
      if (cleaned && cleaned.type === 'Feature') {
        repairedFeature = cleaned;
      }
    } catch (e) {
      console.warn('Clean coords failed, trying other methods');
    }
    
    // Method 2: Try to simplify and then clean
    if (!turf.booleanValid(repairedFeature)) {
      try {
        const simplified = turf.simplify(repairedFeature, { tolerance: 0.0001, highQuality: true });
        const cleaned = turf.cleanCoords(simplified);
        if (cleaned && cleaned.type === 'Feature') {
          repairedFeature = cleaned;
        }
      } catch (e) {
        console.warn('Simplify and clean failed');
      }
    }
    
    // Method 3: Try to buffer with 0 distance (common fix for topology issues)
    if (!turf.booleanValid(repairedFeature)) {
      try {
        const buffered = turf.buffer(repairedFeature, 0, { units: 'meters' });
        if (buffered && buffered.type === 'Feature') {
          repairedFeature = buffered;
        }
      } catch (e) {
        console.warn('Buffer repair failed');
      }
    }
    
    // Method 4: Try to rewind (fixes orientation issues)
    if (!turf.booleanValid(repairedFeature)) {
      try {
        const rewound = turf.rewind(repairedFeature);
        if (rewound && rewound.type === 'Feature') {
          repairedFeature = rewound;
        }
      } catch (e) {
        console.warn('Rewind repair failed');
      }
    }
    
    // Final validation
    if (turf.booleanValid(repairedFeature)) {
      console.log('Geometry successfully repaired');
      return repairedFeature;
    } else {
      console.warn('Could not repair geometry, returning original');
      return feature;
    }
    
  } catch (error) {
    console.error('Error repairing geometry:', error);
    return feature;
  }
};

// Helper to validate and filter geometry types (only Polygon and MultiPolygon for EPSA)
const validateGeometry = async (feature: Feature): Promise<{ isValid: boolean; error?: string; repairedFeature?: Feature }> => {
  const geom = feature.geometry;
  
  if (!geom || !geom.type) {
    return { isValid: false, error: 'Missing geometry or geometry type' };
  }
  
  // Only allow Polygon and MultiPolygon for AOI processing
  if (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') {
    return { 
      isValid: false, 
      error: `Unsupported geometry type: ${geom.type}. Only Polygon and MultiPolygon are supported for AOI processing.` 
    };
  }
  
  // Additional validation for polygons
  if (!geom.coordinates || !Array.isArray(geom.coordinates)) {
    return { isValid: false, error: 'Invalid polygon coordinates' };
  }
  
  // Check if polygon has at least 4 points (closed polygon)
  if (geom.type === 'Polygon') {
    const rings = geom.coordinates;
    for (const ring of rings) {
      if (!Array.isArray(ring) || ring.length < 4) {
        return { isValid: false, error: 'Polygon ring must have at least 4 points' };
      }
    }
  }
  
  // Try to repair the geometry if it's invalid
  try {
    const turf = await import('@turf/turf');
    if (!turf.booleanValid(feature)) {
      console.log('Invalid geometry detected, attempting repair...');
      const repairedFeature = await repairGeometry(feature);
      
      if (turf.booleanValid(repairedFeature)) {
        return { isValid: true, repairedFeature };
      } else {
        return { isValid: false, error: 'Geometry is invalid and could not be repaired' };
      }
    }
  } catch (error) {
    console.warn('Could not validate geometry with Turf:', error);
  }
  
  return { isValid: true };
};

// Helper to process features and add required properties (only Polygon/MultiPolygon)
const processFeatures = async (features: Feature[], fileName: string): Promise<{ validFeatures: AOIFeature[]; errors: string[] }> => {
  const validFeatures: AOIFeature[] = [];
  const errors: string[] = [];
  
  for (let index = 0; index < features.length; index++) {
    const feature = features[index];
    
    try {
      // Validate geometry - only allow Polygon and MultiPolygon
      const validation = await validateGeometry(feature);
      
      if (!validation.isValid) {
        errors.push(`Feature ${index + 1}: ${validation.error}`);
        continue;
      }
      
      // Use repaired geometry if available, otherwise use original
      const finalFeature = validation.repairedFeature || feature;
      
      // Check for existing style properties in the uploaded feature
      const existingProps = feature.properties || {};
      
      // Determine stroke color based on epsaFeatureType
      const epsaFeatureType = existingProps.epsaFeatureType || 'aoi';
      const strokeColor = epsaFeatureType === 'exclusion' ? '#FF0000' : '#FF8C00';
      
      const styleProps = {
        fillColor: 'transparent',
        fillOpacity: 0,
        strokeColor: strokeColor,
        strokeWidth: 3
      };

      validFeatures.push({
        ...finalFeature,
        id: crypto.randomUUID(),
        properties: {
          ...existingProps,
          name: existingProps.name || `${finalFeature.geometry.type} from ${fileName}`,
          source: 'upload' as const,
          uploadedAt: new Date().toISOString(),
          fileName,
          visible: true,
          epsaFeatureType: epsaFeatureType,
          geometryRepaired: validation.repairedFeature ? true : false,
          ...styleProps
        }
      });
    } catch (error) {
      console.error(`Error processing feature ${index + 1}:`, error);
      errors.push(`Feature ${index + 1}: Error processing geometry`);
    }
  }
  
  return { validFeatures, errors };
};

// Create map layers for AOI features
export const createAOIMapLayers = async (map: mapboxgl.Map) => {
  const features = await getAOIFeatures();
  
  // Ensure features have proper IDs for map rendering
  const mapFeatures = features.map((feature: AOIFeature) => ({
    ...feature,
    id: feature.id,
    properties: {
      ...feature.properties,
      aoiId: feature.id
    }
  }));
  
  // Remove existing layers and source if they exist
  if (map.getLayer('aoi-stroke')) {
    map.removeLayer('aoi-stroke');
  }
  if (map.getLayer('aoi-stroke-casing')) {
    map.removeLayer('aoi-stroke-casing');
  }
  if (map.getLayer('aoi-fill')) {
    map.removeLayer('aoi-fill');
  }
  if (map.getSource('aoi-data')) {
    map.removeSource('aoi-data');
  }
  
  // Create new source
  map.addSource('aoi-data', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: mapFeatures
    }
  });

  // Get all existing layer IDs
  
  // Create fill layer at the very top
  map.addLayer({
    id: 'aoi-fill',
    type: 'fill',
    source: 'aoi-data',
    paint: {
      'fill-color': ['get', 'fillColor'],
      'fill-opacity': ['get', 'fillOpacity']
    }
  });

// White outer rim (drawn first)
map.addLayer({
  id: 'aoi-stroke-casing',
  type: 'line',
  source: 'aoi-data',
  paint: {
    'line-color': '#FFFFFF',   // white
    'line-width': 6            // wider
  }
});

// Stroke (drawn on top) - color based on epsaFeatureType
map.addLayer({
  id: 'aoi-stroke',
  type: 'line',
  source: 'aoi-data',
  paint: {
    'line-color': [
      'case',
      ['==', ['get', 'epsaFeatureType'], 'exclusion'],
      '#FF0000',  // red for exclusion
      '#2563EB'   // blue for others
    ],
    'line-width': 4            // thinner so casing shows outside
  }
});
};

type ParsedUpload = Awaited<ReturnType<typeof processFeatures>>;

/**
 * Read and validate an uploaded KML/KMZ/GeoJSON file without touching any
 * project. Throws (with a user-facing message) when the file can't be used,
 * so callers can decide whether to create a project only after this succeeds.
 */
export const parseUploadFile = async (file: File): Promise<ParsedUpload> => {
    let geojson: FeatureCollection;

    // Handle different file types
    if (file.name.toLowerCase().endsWith('.kmz')) {
      const buffer = await readFileAsArrayBuffer(file);
      const zip = new JSZip();
      const zipContents = await zip.loadAsync(buffer);
      const kmlFile = Object.values(zipContents.files).find(f => f.name.toLowerCase().endsWith('.kml'));
      
      if (!kmlFile) {
        throw new Error('No KML file found in KMZ archive');
      }

      const kmlString = await kmlFile.async('text');
      geojson = parseKMLToGeoJSON(kmlString);
    } else if (file.name.toLowerCase().endsWith('.kml')) {
      const kmlString = await readFileAsText(file);
      geojson = parseKMLToGeoJSON(kmlString);
    } else if (file.name.toLowerCase().endsWith('.geojson') || file.name.toLowerCase().endsWith('.json')) {
      const jsonString = await readFileAsText(file);
      geojson = JSON.parse(jsonString);
    } else {
      throw new Error('Unsupported file type. Please upload a KML, KMZ, or GeoJSON file.');
    }

    // Process features (only Polygon/MultiPolygon)
    const parsed = await processFeatures(geojson.features, file.name);
    const { validFeatures, errors } = parsed;

    // Mixed-content handling: proceed with valid polygons; block only if none valid
    if (validFeatures.length === 0) {
      const preview = (errors && errors.length > 0) ? errors.slice(0, 5).join(' | ') : 'No Polygon/MultiPolygon features found.';
      throw new Error(`No valid polygon features found. ${errors.length > 0 ? `${errors.length} issue(s): ${preview}` : ''}`);
    }
    return parsed;
};

/**
 * Add already-parsed features to the current AOI project, draw them and fit
 * the map. Warns about skipped/repaired features.
 */
export const applyUploadedFeatures = async ({ validFeatures, errors }: ParsedUpload) => {
    if (errors.length > 0) {
      console.warn('Some features were skipped due to validation errors:', errors);
      const preview = errors.slice(0, 5).join(' | ');
      toast.warning(`${errors.length} feature(s) skipped. ${preview}`);
    }
    
    // Show repair information
    const repairedCount = validFeatures.filter(f => f.properties.geometryRepaired).length;
    if (repairedCount > 0) {
      console.log(`${repairedCount} geometries were automatically repaired`);
      toast.info(`${repairedCount} geometries were automatically repaired to fix topology issues.`);
    }
    
    // Add each valid feature to AOI storage
    for (const feature of validFeatures) {
      await addAOIFeature(feature);
    }
    
    // validFeatures guaranteed > 0 at this point

    // Update map layers
    const map = (window as any).mapInstance;
    if (map) {
      await createAOIMapLayers(map);
      
      // Calculate bounds and fit map (only valid polygon features)
      const bounds = new mapboxgl.LngLatBounds();
      validFeatures.forEach(feature => {
        // All validFeatures are guaranteed to be Polygon or MultiPolygon
        if (feature.geometry.type === 'Polygon') {
          const polygon = feature.geometry as { type: 'Polygon'; coordinates: number[][][] };
          polygon.coordinates.forEach(ring => {
            ring.forEach((coord: number[]) => {
              bounds.extend([coord[0], coord[1]] as [number, number]);
            });
          });
        } else if (feature.geometry.type === 'MultiPolygon') {
          const multiPolygon = feature.geometry as { type: 'MultiPolygon'; coordinates: number[][][][] };
          multiPolygon.coordinates.forEach(polygon => {
            polygon.forEach(ring => {
              ring.forEach((coord: number[]) => {
                bounds.extend([coord[0], coord[1]] as [number, number]);
              });
            });
          });
        }
      });

      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 50, bottom: 50, left: 50, right: 50 },
          maxZoom: 16
        });
      }
    }
};

export const handleFileUpload = async (file: File, _projectId?: string) => {
  const loadingToast = toast.loading('Processing file...');
  try {
    await applyUploadedFeatures(await parseUploadFile(file));

    toast.dismiss(loadingToast);
    toast.success('File processed successfully');

  } catch (error) {
    console.error('Error processing file:', error);
    if (error instanceof Error) {
      console.error('Error message:', error.message);
      toast.dismiss(loadingToast);
      toast.error(error.message || 'Failed to process file');
    }
    throw error;
  }
};

// Helper function to generate sequential name for drawn features
const getNextSequentialName = async (featureType: 'aoi' | 'exclusion'): Promise<string> => {
  const features = await getAOIFeatures();
  const baseName = featureType === 'aoi' ? 'Project Area' : 'Exclusion Zone';
  
  // Find all existing drawn features of the same type and extract their numbers
  const existingNumbers: number[] = [];
  const pattern = new RegExp(`^${baseName}\\s*(\\d+)?$`);
  
  features.forEach(f => {
    if (f.properties.source === 'draw' && f.properties.epsaFeatureType === featureType) {
      const match = f.properties.name?.match(pattern);
      if (match) {
        // If no number, treat as 1; otherwise parse the number
        existingNumbers.push(match[1] ? parseInt(match[1], 10) : 1);
      }
    }
  });
  
  // Find the next available number
  let nextNumber = 1;
  while (existingNumbers.includes(nextNumber)) {
    nextNumber++;
  }
  
  return `${baseName} ${nextNumber}`;
};

// Helper function to save drawn features to AOI storage
export const saveDrawnFeature = async (feature: Feature, properties?: { color: string, epsaFeatureType: 'aoi' | 'exclusion' }): Promise<AOIFeature> => {
  // Determine color based on feature type
  let featureColor: string;
  if (properties?.color) {
    featureColor = properties.color;
  } else {
    featureColor = properties?.epsaFeatureType === 'aoi' ? '#FF8C00' : '#FF0000';
  }
  
  // Generate sequential name if no custom name provided
  const featureType = properties?.epsaFeatureType || 'aoi';
  const name = feature.properties?.name || await getNextSequentialName(featureType);
  
  const aoiFeature: AOIFeature = {
    ...feature,
    id: crypto.randomUUID(),
    properties: {
      ...feature.properties,
      name,
      source: 'draw' as const,
      drawnAt: new Date().toISOString(),
      visible: true,
      fillColor: 'transparent',
      fillOpacity: 0.2,
      strokeColor: featureColor,
      strokeWidth: 3,
      epsaFeatureType: featureType
    }
  };
  
  await addAOIFeature(aoiFeature);
  return aoiFeature;
};

/**
 * Calculate bounds for AOI features and fit map to those bounds
 * This function can be called when a project is loaded to show the AOI
 */
export const fitMapToAOI = async (map: mapboxgl.Map): Promise<boolean> => {
  try {
    const features = await getAOIFeatures();
    
    if (features.length === 0) {
      console.log('No AOI features found to fit map to');
      return false;
    }

    // Calculate bounds from all AOI features (only Polygon/MultiPolygon)
    const bounds = new mapboxgl.LngLatBounds();
    
    features.forEach(feature => {
      // Only process Polygon and MultiPolygon features
      if (feature.geometry.type === 'Polygon') {
        const polygon = feature.geometry as { type: 'Polygon'; coordinates: number[][][] };
        polygon.coordinates.forEach(ring => {
          ring.forEach((coord: number[]) => {
            bounds.extend([coord[0], coord[1]] as [number, number]);
          });
        });
      } else if (feature.geometry.type === 'MultiPolygon') {
        const multiPolygon = feature.geometry as { type: 'MultiPolygon'; coordinates: number[][][][] };
        multiPolygon.coordinates.forEach(polygon => {
          polygon.forEach(ring => {
            ring.forEach((coord: number[]) => {
              bounds.extend([coord[0], coord[1]] as [number, number]);
            });
          });
        });
      }
    });

    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, {
        padding: { top: 50, bottom: 50, left: 50, right: 50 },
        maxZoom: 16
      });
      // console.log('Map fitted to AOI bounds');
      return true;
    }
    
    return false;
  } catch (error) {
    console.error('Error fitting map to AOI:', error);
    return false;
  }
};





