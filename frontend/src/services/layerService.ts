

interface TileData {
  x: number;
  y: number;
  z: number;
  url: string;
}

export interface Layer {
  id: string;
  label: string;
  visible: boolean;
  source?: mapboxgl.VectorSourceSpecification | mapboxgl.RasterSourceSpecification | mapboxgl.GeoJSONSourceSpecification | mapboxgl.ImageSourceSpecification | mapboxgl.VideoSourceSpecification;
  type?: mapboxgl.AnyLayer['type'];
  paint?: any;
  layout?: any;
  minzoom?: number;
  maxzoom?: number;
}

export interface LayerGroup {
  id: string;
  label: string;
  layers: Layer[];
}

export interface LayerConfig {
  groups: LayerGroup[];
}

class LayerService {
  private layerConfig: LayerConfig;
  private map: mapboxgl.Map | null = null;
  private tileCache: Map<string, string> = new Map();

  constructor(initialConfig: LayerConfig, map: mapboxgl.Map) {
    this.layerConfig = initialConfig;
    this.map = map;
    this.initializeLayers();
    this.setupTileCache();
  }

  private setupTileCache() {
    if (!this.map) return;

    // Listen for tile loading to implement caching
    this.map.on('sourcedata', (e) => {
      if (e.sourceId === 'parcels' && e.tile) {
        const tile = e.tile as unknown as TileData;
        const tileKey = `${tile.x}-${tile.y}-${tile.z}`;
        if (!this.tileCache.has(tileKey)) {
          this.tileCache.set(tileKey, tile.url);
        }
      }
    });
  }

  private initializeLayers() {
    if (!this.map) return;

    this.layerConfig.groups.forEach(group => {
      group.layers.forEach(layer => {
        if (layer.source) {
          // Add source if it doesn't exist
          if (!this.map?.getSource(layer.id)) {
            this.map?.addSource(layer.id, layer.source);
          }

          // Add layer if it doesn't exist
          if (!this.map?.getLayer(layer.id)) {
            this.map?.addLayer({
              id: layer.id,
              type: layer.type || 'fill',
              source: layer.id,
              paint: layer.paint || {},
              layout: layer.layout || {},
              minzoom: layer.minzoom,
              maxzoom: layer.maxzoom
            });
          }

          // Set initial visibility
          this.map?.setLayoutProperty(
            layer.id,
            'visibility',
            layer.visible ? 'visible' : 'none'
          );
        }
      });
    });
  }

  /**
   * Updates the layer configuration with new data
   * @param config New layer configuration
   */
  updateLayerConfig(config: LayerConfig) {
    this.layerConfig = config;
    this.initializeLayers();
  }

  /**
   * Gets the current layer configuration
   * @returns Current layer configuration
   */
  getLayerConfig(): LayerConfig {
    return this.layerConfig;
  }

  /**
   * Toggles the visibility of a specific layer
   * @param groupId ID of the layer group
   * @param layerId ID of the layer to toggle
   */
  toggleLayer(groupId: string, layerId: string) {
    this.layerConfig.groups = this.layerConfig.groups.map(group => {
      if (group.id === groupId) {
        return {
          ...group,
          layers: group.layers.map(layer => {
            if (layer.id === layerId) {
              const newVisibility = !layer.visible;
              // Update map layer visibility
              this.map?.setLayoutProperty(
                layer.id,
                'visibility',
                newVisibility ? 'visible' : 'none'
              );
              return { ...layer, visible: newVisibility };
            }
            return layer;
          })
        };
      }
      return group;
    });
  }

  /**
   * Toggles all layers in a group
   * @param groupId ID of the layer group
   */
  toggleAllLayers(groupId: string) {
    this.layerConfig.groups = this.layerConfig.groups.map(group => {
      if (group.id === groupId) {
        const allVisible = group.layers.every(layer => layer.visible);
        return {
          ...group,
          layers: group.layers.map(layer => {
            const newVisibility = !allVisible;
            // Update map layer visibility
            this.map?.setLayoutProperty(
              layer.id,
              'visibility',
              newVisibility ? 'visible' : 'none'
            );
            return { ...layer, visible: newVisibility };
          })
        };
      }
      return group;
    });
  }

  /**
   * Gets all visible layers
   * @returns Array of visible layer IDs
   */
  getVisibleLayers(): string[] {
    return this.layerConfig.groups.flatMap(group => 
      group.layers.filter(layer => layer.visible).map(layer => layer.id)
    );
  }
}

export default LayerService; 