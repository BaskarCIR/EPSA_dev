import { 
  setCurrentProjectId, 
  getAOIFeatures, 
  createAOIMapLayers,
  getCurrentProjectId
} from './fileUploadHandler';

/**
 * Handles project switching for AOI features
 * This function should be called whenever the user switches projects
 */
export const switchAOIProject = async (
  projectId: string | null, 
  map?: mapboxgl.Map
): Promise<void> => {
  try {
    // Skip if we're already on this project
    if (getCurrentProjectId() === projectId) {
      // console.log('Already on project:', projectId);
      return;
    }

    // console.log('Switching AOI project to:', projectId);
    
    // Set the current project ID in AOI handler
    setCurrentProjectId(projectId);
    
    // Refresh map layers with new project data
    if (map) {
      await refreshAOIMapLayers(map);
    }
    
    // console.log('AOI project switch completed');
  } catch (error) {
    console.error('Error switching AOI project:', error);
  }
};

/**
 * Refreshes the AOI map layers with current project data
 * This should only be called from switchAOIProject to ensure proper state management
 */
export const refreshAOIMapLayers = async (map: mapboxgl.Map): Promise<void> => {
  try {
    const currentId = getCurrentProjectId();
    if (!currentId) {
      // console.log('No current project ID, skipping layer refresh');
      return;
    }

    // console.log('Refreshing AOI map layers');
    await createAOIMapLayers(map);
  } catch (error) {
    console.error('Error refreshing AOI map layers:', error);
    throw error; // Re-throw to allow proper error handling in switchAOIProject
  }
};

/**
 * Gets the current project's AOI features count
 */
export const getCurrentProjectAOICount = async (): Promise<number> => {
  try {
    const features = await getAOIFeatures();
    return features.length;
  } catch (error) {
    console.error('Error getting AOI count:', error);
    return 0;
  }
};

/**
 * Initializes AOI for a project (called when a project is loaded)
 */
export const initializeAOIForProject = async (
  projectId: string, 
  map?: mapboxgl.Map
): Promise<void> => {
  try {
    // console.log('Initializing AOI for project:', projectId);
    
    // Set the current project ID
    setCurrentProjectId(projectId);
    
    // Load and display AOI features for this project
    if (map) {
      await refreshAOIMapLayers(map);
    }
    
    // console.log('AOI initialization completed for project:', projectId);
  } catch (error) {
    console.error('Error initializing AOI for project:', error);
  }
};

/**
 * Clears the current project context (called when no project is selected)
 */
export const clearAOIProject = (): void => {
  // console.log('Clearing AOI project context');
  setCurrentProjectId(null);
}; 