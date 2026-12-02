import { Eye, EyeOff, Trash2, ChevronDown, ChevronRight, Layers2, Loader2, Pencil, Check, X } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import { Feature } from 'geojson';
import { removeAOIFeature, updateAOIFeature, createAOIMapLayers } from '@/utils/fileUploadHandler';
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

// Add custom event name constant
const FEATURE_UPDATE_EVENT = 'aoi-features-updated';

interface MyLayersPanelProps {
  map: mapboxgl.Map | null;
  projectId?: string;
}

interface LayerFeature extends Feature {
  id: string;
  properties: {
    name: string;
    visible: boolean;
    source: 'upload' | 'draw' | 'parcel';
    fillColor: string;
    fillOpacity: number;
    strokeColor: string;
    strokeWidth: number;
    projectId?: string;
    userId?: string;
    uploadedAt?: string;
    drawnAt?: string;
    fileName?: string;
    [key: string]: any;
  };
}

const SectionHeader = ({ 
  children, 
  count, 
  isExpanded,
  onToggle,
  onToggleVisibility,
  onDelete,
  isDeleting,
  areAllVisible
}: { 
  children: React.ReactNode; 
  count?: number;
  isExpanded: boolean;
  onToggle: () => void;
  onToggleVisibility: () => void;
  onDelete: () => void;
  isDeleting?: boolean;
  areAllVisible: boolean;
}) => (
  <div 
    onClick={onToggle}
    className="flex items-center justify-between text-xs tracking-wider text-muted-foreground font-semibold py-2 px-3 bg-white/10 hover:bg-white/20 transition-colors rounded-sm group cursor-pointer"
  >
    <div className="flex items-center gap-2 flex-1 min-w-0">
      {count !== undefined && (
        <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-full text-[10px] font-medium min-w-[24px] text-center flex-shrink-0">
          {count}
        </span>
      )}
      <span className="truncate whitespace-nowrap">{children}</span>
    </div>
    <div className="flex items-center gap-1 flex-shrink-0">
      <button
        className="p-1.5 hover:bg-background/80 rounded-sm transition-colors"
        onClick={e => { e.stopPropagation(); onToggleVisibility(); }}
        title={areAllVisible ? 'Hide all' : 'Show all'}
        disabled={isDeleting}
      >
        {areAllVisible ? 
          <Eye className="w-4 h-4 text-muted-foreground" /> : 
          <EyeOff className="w-4 h-4 text-muted-foreground" />
        }
      </button>
      <button
        className="p-1.5 hover:bg-destructive/10 rounded-sm transition-colors"
        onClick={e => { e.stopPropagation(); onDelete(); }}
        title="Delete all"
        disabled={isDeleting}
      >
        {isDeleting ? (
          <Loader2 className="w-4 h-4 text-destructive animate-spin" />
        ) : (
          <Trash2 className="w-4 h-4 text-destructive" />
        )}
      </button>
      {isExpanded ? 
        <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform ml-1" /> : 
        <ChevronRight className="w-4 h-4 text-muted-foreground transition-transform ml-1" />
      }
    </div>
  </div>
);

const LayerItem = ({ 
  name, 
  visible, 
  onToggleVisibility, 
  onDelete,
  onRename,
  onClick,
  isDeleting
}: {
  name: string;
  visible: boolean;
  onToggleVisibility: () => void;
  onDelete: () => void;
  onRename?: (newName: string) => void;
  onClick?: () => void;
  isDeleting?: boolean;
}) => {
  const [, setHovered] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when entering edit mode
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleStartEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditValue(name);
    setIsEditing(true);
  };

  const handleSaveEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (editValue.trim() && editValue !== name && onRename) {
      onRename(editValue.trim());
    }
    setIsEditing(false);
  };

  const handleCancelEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditValue(name);
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const trimmedValue = editValue.trim();
      if (trimmedValue && onRename) {
        onRename(trimmedValue);
      }
      setIsEditing(false);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditValue(name);
      setIsEditing(false);
    }
  };
  
  return (
    <div
      className={`
        flex items-center justify-between px-2 py-1.5 rounded-sm cursor-pointer group ml-6
        hover:bg-white/10 transition-colors duration-200
        ${!visible ? 'opacity-50' : ''}
        ${isDeleting ? 'opacity-50 pointer-events-none' : ''}
      `}
      title={name}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={isEditing ? undefined : onClick}
    >
      {/* Name container - max-width leaves room for buttons */}
      <div className="max-w-[120px] min-w-0 mr-2">
        {isEditing ? (
          <Input
            ref={inputRef}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onClick={(e) => e.stopPropagation()}
            className="h-6 text-sm px-1 py-0 w-full"
          />
        ) : (
          <span className="text-sm truncate block">{name}</span>
        )}
      </div>
      
      {/* Action buttons - flex-shrink-0 keeps them from shrinking */}
      <div className="flex items-center flex-shrink-0">
        {isEditing ? (
          <>
            <button
              className="p-1 hover:bg-green-500/20 rounded-sm transition-colors"
              onClick={handleSaveEdit}
              title="Save"
            >
              <Check className="w-4 h-4 text-green-500" />
            </button>
            <button
              className="p-1 hover:bg-destructive/10 rounded-sm transition-colors"
              onClick={handleCancelEdit}
              title="Cancel"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </button>
          </>
        ) : (
          <>
            {onRename && (
              <button
                className="p-0.5 hover:bg-background/80 rounded-sm transition-colors opacity-0 group-hover:opacity-100"
                onClick={handleStartEdit}
                title="Rename"
                disabled={isDeleting}
              >
                <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            )}
            <button
              className="p-0.5 hover:bg-background/80 rounded-sm transition-colors"
              onClick={e => { e.stopPropagation(); onToggleVisibility(); }}
              title={visible ? 'Hide layer' : 'Show layer'}
              disabled={isDeleting}
            >
              {visible ? 
                <Eye className="w-4 h-4 text-muted-foreground" /> : 
                <EyeOff className="w-4 h-4 text-muted-foreground" />
              }
            </button>
            <button
              className="p-0.5 hover:bg-destructive/10 rounded-sm transition-colors"
              onClick={e => { e.stopPropagation(); onDelete(); }}
              title="Delete feature"
              disabled={isDeleting}
            >
              {isDeleting ? (
                <Loader2 className="w-4 h-4 text-destructive animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4 text-destructive" />
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

// Add helper function to load features
const loadFeaturesFromMap = (map: mapboxgl.Map | null): LayerFeature[] => {
  if (!map) return [];
  
  const allFeatures: LayerFeature[] = [];
  try {
    if (map.getSource && map.getSource('aoi-data')) {
      const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
      if (source && (source as any)._data) {
        const data = (source as any)._data;
        if (data && data.features) {
          allFeatures.push(...data.features);
        }
      }
    }
  } catch (error) {
    console.error('Error loading features from map:', error);
  }
  return allFeatures;
};

export function MyLayersPanel({ map, projectId }: MyLayersPanelProps) {
  const [features, setFeatures] = useState<LayerFeature[]>([]);
  const [deletingFeatures, setDeletingFeatures] = useState<Set<string>>(new Set());
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    uploaded: true,
    selected: true,
    drawn: true
  });

  // Initialize features and set up event listener
  useEffect(() => {
    if (!map || !map.getSource) return;

    try {
      // Initial load
      setFeatures(loadFeaturesFromMap(map));

      // Set up event listener for feature updates
      const handleFeaturesUpdated = () => {
        setFeatures(loadFeaturesFromMap(map));
      };

      window.addEventListener(FEATURE_UPDATE_EVENT, handleFeaturesUpdated);

      // Clean up event listener
      return () => {
        window.removeEventListener(FEATURE_UPDATE_EVENT, handleFeaturesUpdated);
      };
    } catch (error) {
      console.error('Error initializing MyLayersPanel:', error);
    }
  }, [map]);

  // Handle bulk visibility toggle
  const handleBulkToggleVisibility = async (groupFeatures: LayerFeature[]) => {
    if (!map || groupFeatures.length === 0) return;

    const areAllVisible = groupFeatures.every(f => f.properties.visible);
    const newVisibility = !areAllVisible;

    setFeatures(prev => {
      const newFeatures = prev.map(feature => {
        if (groupFeatures.some(f => f.id === feature.id)) {
          return {
            ...feature,
            properties: {
              ...feature.properties,
              visible: newVisibility,
              fillColor: feature.properties.fillColor || 'transparent',
              fillOpacity: feature.properties.fillOpacity || 0,
              strokeColor: feature.properties.strokeColor || '#FF0000',
              strokeWidth: feature.properties.strokeWidth || 2
            }
          };
        }
        return feature;
      });

      try {
        const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
        if (source && source.setData) {
          source.setData({
            type: 'FeatureCollection',
            features: newFeatures.filter(f => f.properties.visible)
          });
        }
      } catch (error) {
        console.error('Error updating map source data:', error);
      }

      return newFeatures;
    });
  };

  // Handle bulk deletion
  const handleBulkDelete = async (groupFeatures: LayerFeature[]) => {
    if (!map || groupFeatures.length === 0) return;

    const featureIds = groupFeatures.map(f => f.id);
    
    try {
      // Set loading state for all features in the group
      setDeletingFeatures(prev => new Set([...prev, ...featureIds]));

      // Delete all features in parallel
      const results = await Promise.all(
        featureIds.map(id => removeAOIFeature(id, projectId))
      );

      if (results.some(success => success)) {
        setFeatures(prev => {
          const newFeatures = prev.filter(f => !featureIds.includes(f.id));
          try {
            const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
            if (source && source.setData) {
              source.setData({
                type: 'FeatureCollection',
                features: newFeatures.filter(f => f.properties.visible)
              });
            }
          } catch (error) {
            console.error('Error updating map source data after bulk delete:', error);
          }
          return newFeatures;
        });
      }
    } catch (error) {
      console.error('Error deleting features:', error);
    } finally {
      // Clear loading state
      setDeletingFeatures(prev => {
        const next = new Set(prev);
        featureIds.forEach(id => next.delete(id));
        return next;
      });
    }
  };

  // Handle visibility toggle
  const handleToggleVisibility = async (featureId: string) => {
    if (!map) return;

    setFeatures(prev => {
      const newFeatures = prev.map(feature => {
        if (feature.id === featureId) {
          const updatedFeature: LayerFeature = {
            ...feature,
            properties: {
              ...feature.properties,
              visible: !feature.properties.visible,
              fillColor: feature.properties.fillColor || 'transparent',
              fillOpacity: feature.properties.fillOpacity || 0,
              strokeColor: feature.properties.strokeColor || '#FF0000',
              strokeWidth: feature.properties.strokeWidth || 2
            }
          };
          // updateAOIFeature(featureId, updatedFeature);
          return updatedFeature;
        }
        return feature;
      });

      try {
        const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
        if (source && source.setData) {
          source.setData({
            type: 'FeatureCollection',
            features: newFeatures.filter(f => f.properties.visible)
          });
        }
      } catch (error) {
        console.error('Error updating map source data after visibility toggle:', error);
      }

      return newFeatures;
    });
  };

  // Handle feature deletion
  const handleDelete = async (featureId: string) => {
    if (!map) return;

    try {
      // Set loading state
      setDeletingFeatures(prev => new Set([...prev, featureId]));

      const success = await removeAOIFeature(featureId, projectId);
      if (success) {
        setFeatures(prev => {
          const newFeatures = prev.filter(f => f.id !== featureId);
          try {
            const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
            if (source && source.setData) {
              source.setData({
                type: 'FeatureCollection',
                features: newFeatures.filter(f => f.properties.visible)
              });
            }
          } catch (error) {
            console.error('Error updating map source data after delete:', error);
          }
          return newFeatures;
        });
      }
    } catch (error) {
      console.error('Error deleting feature:', error);
    } finally {
      // Clear loading state
      setDeletingFeatures(prev => {
        const next = new Set(prev);
        next.delete(featureId);
        return next;
      });
    }
  };

  // Toggle group expand/collapse
  const handleToggleExpand = (groupId: string) => {
    setExpandedGroups(prev => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  // Handle feature rename
  const handleRename = async (featureId: string, newName: string) => {
    if (!map) return;

    try {
      // Update in Firebase
      const success = await updateAOIFeature(featureId, {
        properties: { name: newName }
      } as any, projectId);

      if (success) {
        // Update local state
        setFeatures(prev => {
          const newFeatures = prev.map(feature => {
            if (feature.id === featureId) {
              return {
                ...feature,
                properties: {
                  ...feature.properties,
                  name: newName
                }
              };
            }
            return feature;
          });

          // Update map source
          try {
            const source = map.getSource('aoi-data') as mapboxgl.GeoJSONSource;
            if (source && source.setData) {
              source.setData({
                type: 'FeatureCollection',
                features: newFeatures.filter(f => f.properties.visible)
              });
            }
          } catch (error) {
            console.error('Error updating map source data after rename:', error);
          }

          return newFeatures;
        });

        // Refresh map layers to reflect the change
        await createAOIMapLayers(map);
      }
    } catch (error) {
      console.error('Error renaming feature:', error);
    }
  };

  // Fly to feature on map
  const handleFlyToFeature = (feature: Feature) => {
    if (!map || !feature.geometry) return;
    
    try {
      const bounds = new mapboxgl.LngLatBounds();
      
      const addCoords = (coords: any) => {
        if (Array.isArray(coords[0])) {
          coords.forEach(addCoords);
        } else {
          bounds.extend(coords as [number, number]);
        }
      };

      if (feature.geometry.type === 'GeometryCollection') {
        feature.geometry.geometries.forEach(geom => {
          if ('coordinates' in geom) {
            addCoords(geom.coordinates);
          }
        });
      } else if ('coordinates' in feature.geometry) {
        addCoords(feature.geometry.coordinates);
      }
      
      if (!bounds.isEmpty() && map.fitBounds) {
        map.fitBounds(bounds, { padding: 50 });
      }
    } catch (error) {
      console.error('Error flying to feature:', error);
    }
  };

  // Group features
  const uploadedFeatures = features.filter(f => !f.properties.source || f.properties.source === 'upload');
  const selectedFeatures = features.filter(f => f.properties.source === 'parcel');
  const drawnFeatures = features.filter(f => f.properties.source === 'draw');
  
  // Defensive check to ensure map is properly initialized
  if (!map || !map.getSource) {
    return (
      <Card className="shadow-lg border-border/50 p-0 bg-transparent">
        <CardContent className="p-0 bg-transparent">
          <ScrollArea className="h-[calc(60vh)]">
            <div className="p-2 space-y-1 bg-transparent">
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
                  <Layers2 className="w-6 h-6 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-muted-foreground">Map not ready</p>
                <p className="text-xs text-muted-foreground mt-1">Please wait for the map to load</p>
              </div>
            </div>
          </ScrollArea>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-lg border-border/50 p-0 bg-transparent">
      <CardContent className="p-0 bg-transparent">
        <ScrollArea className="h-[calc(60vh)]">
          <div className="p-2 space-y-1 bg-transparent">
            {/* Uploaded Features */}
            {uploadedFeatures.length > 0 && (
              <div className="space-y-0.5">
                <SectionHeader 
                  count={uploadedFeatures.length} 
                  isExpanded={expandedGroups.uploaded}
                  onToggle={() => handleToggleExpand('uploaded')}
                  onToggleVisibility={() => handleBulkToggleVisibility(uploadedFeatures)}
                  onDelete={() => handleBulkDelete(uploadedFeatures)}
                  isDeleting={uploadedFeatures.some(f => deletingFeatures.has(f.id))}
                  areAllVisible={uploadedFeatures.every(f => f.properties.visible)}
                >
                  Uploaded Features
                </SectionHeader>
                {expandedGroups.uploaded && (
                  <div className="space-y-0.5">
                    {uploadedFeatures.map(feature => (
                      <LayerItem
                        key={feature.id}
                        name={feature.properties.name || feature.properties.acres}
                        visible={feature.properties.visible}
                        onToggleVisibility={() => handleToggleVisibility(feature.id)}
                        onDelete={() => handleDelete(feature.id)}
                        onRename={(newName) => handleRename(feature.id, newName)}
                        onClick={() => handleFlyToFeature(feature)}
                        isDeleting={deletingFeatures.has(feature.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Selected Parcels */}
            {selectedFeatures.length > 0 && (
              <div className="space-y-0.5">
                <SectionHeader 
                  count={selectedFeatures.length} 
                  isExpanded={expandedGroups.selected}
                  onToggle={() => handleToggleExpand('selected')}
                  onToggleVisibility={() => handleBulkToggleVisibility(selectedFeatures)}
                  onDelete={() => handleBulkDelete(selectedFeatures)}
                  isDeleting={selectedFeatures.some(f => deletingFeatures.has(f.id))}
                  areAllVisible={selectedFeatures.every(f => f.properties.visible)}
                >
                  Selected Parcels
                </SectionHeader>
                {expandedGroups.selected && (
                  <div className="space-y-0.5">
                    {selectedFeatures.map(feature => (
                      <LayerItem
                        key={feature.id}
                        name={feature.properties.name || feature.properties.acres}
                        visible={feature.properties.visible}
                        onToggleVisibility={() => handleToggleVisibility(feature.id)}
                        onDelete={() => handleDelete(feature.id)}
                        onRename={(newName) => handleRename(feature.id, newName)}
                        onClick={() => handleFlyToFeature(feature)}
                        isDeleting={deletingFeatures.has(feature.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Drawn Features */}
            {drawnFeatures.length > 0 && (
              <div className="space-y-0.5">
                <SectionHeader 
                  count={drawnFeatures.length} 
                  isExpanded={expandedGroups.drawn}
                  onToggle={() => handleToggleExpand('drawn')}
                  onToggleVisibility={() => handleBulkToggleVisibility(drawnFeatures)}
                  onDelete={() => handleBulkDelete(drawnFeatures)}
                  isDeleting={drawnFeatures.some(f => deletingFeatures.has(f.id))}
                  areAllVisible={drawnFeatures.every(f => f.properties.visible)}
                >
                  Drawn Features
                </SectionHeader>
                {expandedGroups.drawn && (
                  <div className="space-y-0.5">
                    {drawnFeatures.map(feature => (
                      <LayerItem
                        key={feature.id}
                        name={feature.properties.name || 'Project Area'}
                        visible={feature.properties.visible}
                        onToggleVisibility={() => handleToggleVisibility(feature.id)}
                        onDelete={() => handleDelete(feature.id)}
                        onRename={(newName) => handleRename(feature.id, newName)}
                        onClick={() => handleFlyToFeature(feature)}
                        isDeleting={deletingFeatures.has(feature.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Show message if no features at all */}
            {features.length === 0 && (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                <div className="w-12 h-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
                  <Layers2 className="w-6 h-6 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium text-muted-foreground">No features available</p>
                <p className="text-xs text-muted-foreground mt-1">Upload or draw features to see them here</p>
              </div>
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
} 