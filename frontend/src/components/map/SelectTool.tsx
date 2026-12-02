import { useEffect, useRef, useState } from 'react';
import { areInteractionsSuppressed } from '@/components/map/utils/interactionSuppression';
import { Map } from 'mapbox-gl';
import { BasePopup, GroupedProperties } from './BasePopup';
import { GISFeature } from './GISLayerManager';
import { removeAOIFeaturesByDrawIds, createAOIMapLayers, getAOIFeatures, updateAOIFeature } from '../../utils/fileUploadHandler';
import * as turf from '@turf/turf';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface SelectToolProps {
  map: Map;
  isActive: boolean;
}


// Add custom popup class
class AOIPopup extends BasePopup {
  protected createPopupContent(title: string, groupedProperties: GroupedProperties): string {
    // Build the main content (title + scrollable properties)
    const scrollContent = `
      <div class="popup-scroll-container">
        <div class="popup-content">
          <table class="popup-table">
            ${Object.entries(groupedProperties)
              .map(([groupName, properties]) => `
                <tbody>
                  <tr class="group-header">
                    <td colspan="2" class="popup-group-header">${groupName}</td>
                  </tr>
                  ${Object.entries(properties)
                    .map(([key, value]) => `
                      <tr>
                        <td class="popup-label"><strong>${key}</strong></td>
                        <td class="popup-value">${String(value).startsWith('<a') ? value : value}</td>
                      </tr>
                    `)
                    .join('')}
                </tbody>
              `)
              .join('')}
          </table>
        </div>
      </div>
    `;

    // Action buttons in a footer
    const actionButtons = `
      <div class="popup-footer popup-actions" style="display:flex;gap:8px;padding:12px 8px 8px 8px;border-top:1px solid #E6E6E6;background:rgba(0,0,0,0.05);">
        <button class="popup-action-btn edit-btn" type="button" aria-label="Edit" style="background:#2DA9DE;color:#fff;padding:6px 16px;border:none;border-radius:6px;font-weight:500;cursor:pointer;display:flex;align-items:center;justify-content:center;">
          <svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M16.862 3.487a2.1 2.1 0 0 1 2.97 2.97l-11.1 11.1-4.243 1.273 1.273-4.243 11.1-11.1Z"/><path d="M15.5 6.5 17.5 8.5"/></svg>
        </button>
        <button class="popup-action-btn delete-btn" type="button" aria-label="Delete" style="background:#FF4D4D;color:#fff;padding:6px 16px;border:none;border-radius:6px;font-weight:500;cursor:pointer;display:flex;align-items:center;justify-content:center;">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path><line x1="10" x2="10" y1="11" y2="17"></line><line x1="14" x2="14" y1="11" y2="17"></line></svg>
        </button>
      </div>
    `;

    // Compose the popup
    return `
      <div class="custom-popup popup-container">
        <div class="popup-title">${title}</div>
        ${scrollContent}
        ${actionButtons}
      </div>
    `;
  }
}

const SelectTool = ({ map, isActive }: SelectToolProps) => {
  const currentPopupRef = useRef<BasePopup | null>(null);
  const editDrawRef = useRef<MapboxDraw | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editingFeatureId, setEditingFeatureId] = useState<string | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [featureToDelete, setFeatureToDelete] = useState<{ id: string; name: string } | null>(null);

  // Cleanup edit mode when tool is deactivated
  useEffect(() => {
    if (!isActive && isEditing) {
      console.log('SelectTool deactivated while editing, cleaning up...');
      cancelEdit();
    }
  }, [isActive, isEditing]);

  // Immediate cleanup when tool becomes inactive
  useEffect(() => {
    if (!isActive) {
      console.log('SelectTool deactivated, isEditing:', isEditing, 'editDrawRef exists:', !!editDrawRef.current);
      
      // Force cleanup regardless of isEditing state
      if (editDrawRef.current) {
        console.log('Force removing MapboxDraw control...');
        try {
          // First try to clear all features and change mode
          editDrawRef.current.deleteAll();
          editDrawRef.current.changeMode('simple_select');
          
          // Remove event listeners
          const handleEditUpdate = (editDrawRef.current as any)._handleEditUpdate;
          const handleKeyDown = (editDrawRef.current as any)._handleKeyDown;
          
          if (handleEditUpdate) {
            map.off('draw.update', handleEditUpdate);
          }
          if (handleKeyDown) {
            document.removeEventListener('keydown', handleKeyDown);
          }
          
          // Remove the control from map
          map.removeControl(editDrawRef.current as unknown as mapboxgl.IControl);
          editDrawRef.current = null;
          
          console.log('MapboxDraw control removed successfully');
        } catch (error) {
          console.error('Error force removing MapboxDraw:', error);
          editDrawRef.current = null;
        }
      }
      
      // Reset editing state
      if (isEditing) {
        setIsEditing(false);
        setEditingFeatureId(null);
      }
      
      // Restore AOI layers
      const restoreAOI = async () => {
        try {
          await createAOIMapLayers(map);
          console.log('AOI layers restored');
        } catch (error) {
          console.error('Error restoring AOI layers:', error);
        }
      };
      restoreAOI();
      
      // Reset cursor
      if (map && map.getCanvas()) {
        map.getCanvas().style.cursor = '';
      }
      
      // Also cleanup popup
      if (currentPopupRef.current) {
        currentPopupRef.current.remove();
        currentPopupRef.current = null;
      }
    }
  }, [isActive]);

  // Function to update AOI layers excluding the feature being edited
  const updateAOILayersForEdit = async (excludeFeatureId: string) => {
    const allFeatures = await getAOIFeatures();
    const visibleFeatures = allFeatures.filter(f => f.id !== excludeFeatureId);
    
    // Create map features with proper formatting
    const mapFeatures = visibleFeatures.map(feature => ({
      ...feature,
      id: feature.id,
      properties: {
        ...feature.properties,
        aoiId: feature.id
      }
    }));
    
    // Update the AOI source with filtered features
    const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
    if (source) {
      source.setData({
        type: 'FeatureCollection',
        features: mapFeatures
      });
    }
  };

  const startEdit = async (aoiId: string) => {
    console.log('Starting edit for polygon:', aoiId);
    
    // Use full AOI from Firestore so we edit stored geometry, not simplified geometry from queryRenderedFeatures
    const allFeatures = await getAOIFeatures();
    const fullFeature = allFeatures.find(f => f.id === aoiId);
    if (!fullFeature?.geometry?.type) {
      console.error('AOI feature not found or invalid geometry:', aoiId, fullFeature);
      toast.error('Cannot edit this feature: not found or invalid geometry.');
      return;
    }
    
    // Create a new MapboxDraw instance for editing
    const editDraw = new MapboxDraw({
      displayControlsDefault: false,
      controls: {},
      defaultMode: 'simple_select'
    });

    map.addControl(editDraw as unknown as mapboxgl.IControl);
    editDrawRef.current = editDraw;

    // Use stored geometry so re-edit after reload doesn't change/degrade the AOI
    const geom = fullFeature.geometry as { type: string; coordinates: number[] | number[][] | number[][][] };
    const editableFeature = {
      type: 'Feature' as const,
      id: aoiId,
      geometry: { type: geom.type, coordinates: geom.coordinates },
      properties: fullFeature.properties || {}
    };
    
    console.log('Adding feature to draw (from stored AOI):', editableFeature);
    
    try {
      editDraw.add(editableFeature as GeoJSON.Feature<GeoJSON.Geometry>);
      editDraw.changeMode('direct_select', { featureId: aoiId });
    } catch (error) {
      console.error('Error adding feature to draw:', error);
      console.log('Feature structure:', editableFeature);
      
      // Cleanup and return if we can't add the feature
      map.removeControl(editDraw as unknown as mapboxgl.IControl);
      editDrawRef.current = null;
      toast.error('Cannot edit this feature: unable to initialize edit mode.');
      return;
    }

    setIsEditing(true);
    setEditingFeatureId(aoiId);

    // Instead of hiding entire layers, update AOI layers to exclude the feature being edited
    updateAOILayersForEdit(aoiId);

    // Add event listeners for edit completion
    const handleEditUpdate = async (e: any) => {
      console.log('Feature updated during edit:', e.features);
      if (e.features.length > 0) {
        const updatedFeature = e.features[0];
        await saveEditedFeature(aoiId, updatedFeature);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelEdit();
      } else if (e.key === 'Enter') {
        finishEdit();
      }
    };

    // Attach event listeners
    map.on('draw.update', handleEditUpdate);
    document.addEventListener('keydown', handleKeyDown);

    // Store cleanup functions
    (editDraw as any)._handleEditUpdate = handleEditUpdate;
    (editDraw as any)._handleKeyDown = handleKeyDown;

    // Show instructions
    console.log('Edit mode active. Press ESC to cancel, ENTER to finish, or click elsewhere to complete.');
  };

  const saveEditedFeature = async (aoiId: string, editedFeature: any) => {
    console.log('Saving edited feature:', aoiId, editedFeature);
    
    const normalizedId = String(aoiId);
    const aoiFeatures = await getAOIFeatures();
    const originalFeature = aoiFeatures.find(f => f.id === normalizedId);
    
    if (originalFeature) {
      // Update the feature with new geometry while preserving properties
      const updatedFeature = {
        ...originalFeature,
        geometry: editedFeature.geometry,
        properties: {
          ...originalFeature.properties,
          updatedAt: new Date().toISOString()
        }
      };
      
      await updateAOIFeature(normalizedId, updatedFeature);
      console.log('Feature updated successfully');
    }
  };

  const finishEdit = async () => {
    if (!editDrawRef.current || !editingFeatureId) return;

    const editedFeatures = editDrawRef.current.getAll();
    if (editedFeatures.features.length > 0) {
      const editedFeature = editedFeatures.features[0];
      await saveEditedFeature(editingFeatureId, editedFeature);
    }

    await cleanup();
  };

  const cancelEdit = async () => {
    console.log('Cancelling edit mode');
    await cleanup();
  };

  const cleanup = async () => {
    console.log('Starting SelectTool cleanup, isEditing:', isEditing, 'editDrawRef exists:', !!editDrawRef.current);
    
    if (editDrawRef.current) {
      try {
        // Remove event listeners
        const handleEditUpdate = (editDrawRef.current as any)._handleEditUpdate;
        const handleKeyDown = (editDrawRef.current as any)._handleKeyDown;
        
        if (handleEditUpdate) {
          map.off('draw.update', handleEditUpdate);
        }
        if (handleKeyDown) {
          document.removeEventListener('keydown', handleKeyDown);
        }

        // Clear any selection in the draw control
        try {
          editDrawRef.current.changeMode('simple_select');
          editDrawRef.current.deleteAll();
        } catch (error) {
          console.warn('Error clearing draw selection:', error);
        }

        // Remove the draw control
        map.removeControl(editDrawRef.current as unknown as mapboxgl.IControl);
        editDrawRef.current = null;
      } catch (error) {
        console.error('Error during cleanup:', error);
        editDrawRef.current = null;
      }
    }

    // Restore all AOI layers to show all features (including the edited one)
    try {
      await createAOIMapLayers(map);
    } catch (error) {
      console.error('Error restoring AOI layers:', error);
    }

    // Reset cursor to default
    if (map && map.getCanvas()) {
      map.getCanvas().style.cursor = '';
    }

    setIsEditing(false);
    setEditingFeatureId(null);
    
    console.log('Edit mode ended successfully');
  };

  useEffect(() => {
    if (!map || !isActive || isEditing) {
      // Clean up existing popup when tool is deactivated or in edit mode
      if (currentPopupRef.current) {
        currentPopupRef.current.remove();
        currentPopupRef.current = null;
      }
      return;
    }

    // Add click event listener for AOI layer
    const handleMapClick = async (e: mapboxgl.MapMouseEvent) => {
      // Query for AOI features at the click point
      const features = map.queryRenderedFeatures(e.point, {
        layers: ['aoi-fill'] // This matches the AOI layer ID from createAOIMapLayers
      });

      // Remove existing popup
      if (currentPopupRef.current) {
        currentPopupRef.current.remove();
        currentPopupRef.current = null;
      }

      if (features.length > 0) {
        const feature = features[0];
        
        // Normalize to string so lookups/saves work after reload (Mapbox can return numeric id)
        const aoiId = String(feature.id ?? feature.properties?.aoiId ?? '');
        
        // Calculate area early so it's available for all functions
        const allFeatures = await getAOIFeatures();
        const aoi = allFeatures.find(f => f.id === aoiId);
        const area = aoi ? turf.area(aoi) : 0;
        const acres = (area * 0.000247105).toFixed(2);
        
        console.log('Selected feature:', { 
          featureId: feature.id, 
          aoiId: feature.properties?.aoiId, 
          finalId: aoiId,
          properties: feature.properties 
        });
        
        // Set selected feature

        // Create popup content using BasePopup pattern
        const gisFeature: GISFeature = {
          id: aoiId as string,
          properties: feature.properties || {},
          geometry: feature.geometry,
          type: 'Feature',
          layer: {
            'source-layer': 'aoi-data'
          }
        };

        const popup = new AOIPopup({
          feature: gisFeature,
          lngLat: e.lngLat,
          map,
          title: `${feature.properties?.name ? ` ${feature.properties.name}` : ''}`,
          processProperties: (_properties: Record<string, any>) => {
            const actions: GroupedProperties = {
              'Info': {
                'Area': `${acres} acres`,
                'ID': aoiId?.toString() || 'Unknown',
                ...Object.entries(_properties)
                  .filter(([key]) => !['aoiId', 'selected', 'visible', 'fillColor', 'fillOpacity', 'strokeColor', 'strokeWidth', 'strokeOpacity', 'color'].includes(key))
                  .reduce((acc, [key, value]) => ({ ...acc, [key]: value }), {})
              }
            };
            
            return actions;
          }
        });

        currentPopupRef.current = popup;

        // Set up global functions for popup actions
        (window as any).selectToolEditPolygon = () => {
          // Close popup and enter edit mode (use stored aoiId; startEdit loads full AOI from Firestore)
          if (currentPopupRef.current) {
            currentPopupRef.current.remove();
            currentPopupRef.current = null;
          }
          
          startEdit(aoiId).catch((err) => {
            console.error('SelectTool startEdit failed:', err);
          });
        };

        (window as any).selectToolDeletePolygon = () => {
          // Close popup
          if (currentPopupRef.current) {
            currentPopupRef.current.remove();
            currentPopupRef.current = null;
          }
          
          // Show delete confirmation dialog
          if (aoiId) {
            setFeatureToDelete({
              id: aoiId as string,
              name: `Area (${acres} acres)`
            });
            setShowDeleteDialog(true);
          }
        };

        // Add event listeners to the popup buttons after it's added to the map
        setTimeout(() => {
          const container = popup.getElement();
          if (container) {
            const editBtn = container.querySelector('.popup-action-btn.edit-btn');
            const deleteBtn = container.querySelector('.popup-action-btn.delete-btn');
            
            if (editBtn) {
              editBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                (window as any).selectToolEditPolygon();
              });
            }
            
            if (deleteBtn) {
              deleteBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                (window as any).selectToolDeletePolygon();
              });
            }
          }
        }, 0);
      } else {
        // Clicked outside any area
        console.log('Clicked outside any area');
      }
    };

    // Use a stable reference so map.off() actually removes the listener
    const clickWrapper = (e: mapboxgl.MapMouseEvent) => {
      if (areInteractionsSuppressed()) return;
      handleMapClick(e);
    };

    map.on('click', clickWrapper);

    // Change cursor to pointer when hovering over polygons
    const handleMouseEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };

    const handleMouseLeave = () => {
      map.getCanvas().style.cursor = 'grab';
    };

    // Add hover effects for AOI layer
    map.on('mouseenter', 'aoi-fill', handleMouseEnter);
    map.on('mouseleave', 'aoi-fill', handleMouseLeave);

    // Cleanup
    return () => {
      map.off('click', clickWrapper);
      map.off('mouseenter', 'aoi-fill', handleMouseEnter);
      map.off('mouseleave', 'aoi-fill', handleMouseLeave);
      
      // Reset cursor
      map.getCanvas().style.cursor = '';
      
      // Remove popup
      if (currentPopupRef.current) {
        currentPopupRef.current.remove();
        currentPopupRef.current = null;
      }
      
      // Clean up global functions
      delete (window as any).selectToolEditPolygon;
      delete (window as any).selectToolDeletePolygon;
    };
  }, [map, isActive, isEditing]);

  // Cleanup when component unmounts
  useEffect(() => {
    return () => {
      console.log('SelectTool component unmounting, cleaning up...');
      
      // Force cleanup on unmount
      if (editDrawRef.current) {
        try {
          editDrawRef.current.deleteAll();
          map.removeControl(editDrawRef.current as unknown as mapboxgl.IControl);
          editDrawRef.current = null;
        } catch (error) {
          console.error('Error cleaning up on unmount:', error);
        }
      }
      
      if (currentPopupRef.current) {
        currentPopupRef.current.remove();
        currentPopupRef.current = null;
      }
      
      // Restore layers
      const restoreLayers = async () => {
        try {
          await createAOIMapLayers(map);
        } catch (error) {
          console.error('Error restoring layers on unmount:', error);
        }
      };
      restoreLayers();
    };
  }, []);

  // Function to handle delete confirmation
  const handleDeleteConfirm = async () => {
    if (featureToDelete) {
      await removeAOIFeaturesByDrawIds([featureToDelete.id]);
      await createAOIMapLayers(map);
      console.log('Deleted area:', featureToDelete.id);
      setShowDeleteDialog(false);
      setFeatureToDelete(null);
    }
  };

  const handleDeleteCancel = () => {
    setShowDeleteDialog(false);
    setFeatureToDelete(null);
  };

  return (
    <>
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Area</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleDeleteCancel}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default SelectTool; 