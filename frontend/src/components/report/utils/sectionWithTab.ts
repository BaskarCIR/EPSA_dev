import * as turf from '@turf/turf';
import { Feature, Geometry } from 'geojson';

export interface LayerStyle {
  id: string;
  type: string;
  paint: Record<string, any>;
  layout?: Record<string, any>;
}

export interface LayerGroup {
  sourceId: string;
  layers: LayerStyle[];
}
interface AOIFeature {
    geometry: any;
    properties: {
      epsaFeatureType: string;
      [key: string]: any;
    };
  }


export interface SectionConfigWithTab {
  id: string;
  tabs: {
    id: string;
    layerGroups?: LayerGroup[];
    processData?: (
      data: any,
      aoiFeatures: AOIFeature[]
    ) => { type: "FeatureCollection"; features: any[] }[];
  }[];
}

export const SECTION_CONFIGS_WITH_TAB: SectionConfigWithTab[] = [
  {
    id: "electrical",
    tabs: [
      {
            id: "service-territory",
        layerGroups: [
          {
            sourceId: "service-territory-source",
            layers: [
              {
                id: "service-territory-fill",
                type: "fill",
                paint: { 
                  "fill-color": ["get", "fillColor"],
                  "fill-opacity": 0.5 
                }
              }
            ]
          }
        ],
        processData: (data: any) => {
          const colors = ['#FF0000', '#00FF00', '#0000FF']; // Red, Green, Blue
          const serviceTerritoryFeatures = data.service_territories.features.map((feature: any, index: number) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
              fillColor: colors[index % colors.length], // Cycle through colors
            }
          }));
          return [{ type: "FeatureCollection", features: serviceTerritoryFeatures }];
        }
      },
      {
        id: "transmission",
        layerGroups: [
          {
            sourceId: "transmission-source",
            layers: [
              {
                id: "transmission-line",
                type: "line",
                paint: {
                  "line-color": "#DC143C",
                  "line-width": 1,
                }
              }
            ]
          },
          {
            sourceId: "transmission-buffer-source",
            layers: [
              {
                id: "buffer-5mi",
                type: "fill",
                paint: {
                  "fill-color": "#FF0000",
                  "fill-opacity": 0.2
                }
              },
              {
                id: "buffer-10mi",
                type: "fill",
                paint: {
                  "fill-color": "#0000FF",
                  "fill-opacity": 0.2
                }
              }
            ]
          }
        ],
        processData: (data: any, aoiFeatures: AOIFeature[]) => {
          const transmission_2mi = (data.transmission_2mi?.features || []).map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
            }
          }));
          const transmission_5mi = (data.transmission_5mi?.features || []).map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
            }
          }));
          const transmission_10mi = (data.transmission_10mi?.features || []).map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
            }
          }));

          // Find the AOI feature
          const aoiFeature = aoiFeatures.find(
            (feature) => feature.properties.epsaFeatureType === "aoi"
          );

          let buffer5mi: { type: "FeatureCollection"; features: any[] } = { 
            type: "FeatureCollection", 
            features: [] 
          };
          let buffer10mi: { type: "FeatureCollection"; features: any[] } = { 
            type: "FeatureCollection", 
            features: [] 
          };

          if (aoiFeature) {
            try {
              // Convert AOI feature to GeoJSON Feature
              const aoiGeoJSON: Feature<Geometry> = {
                type: "Feature",
                geometry: aoiFeature.geometry,
                properties: aoiFeature.properties
              };

              // Calculate center point of AOI
              const center = turf.center(aoiGeoJSON);
              
              // Create 5-mile buffer
              const buffer5 = turf.buffer(center, 5, {
                units: 'miles',
                steps: 64
              });

              // Create 10-mile buffer
              const buffer10 = turf.buffer(center, 10, {
                units: 'miles',
                steps: 64
              });

              if (buffer5 && buffer10) {
                buffer5mi = { 
                  type: "FeatureCollection", 
                  features: buffer5 ? [buffer5] : [] 
                };
                buffer10mi = { 
                  type: "FeatureCollection", 
                  features: buffer10 ? [buffer10] : [] 
                };
              }
            } catch (error) {
              console.error("Error creating transmission buffers:", error);
            }
          }

          return [
            { type: "FeatureCollection", features: transmission_2mi }, 
            { type: "FeatureCollection", features: transmission_5mi }, 
            { type: "FeatureCollection", features: transmission_10mi },
            buffer5mi,
            buffer10mi
          ];
        }
      },
      {
        id: "distribution",
        layerGroups: [
          {
            sourceId: "distribution-source",
            layers: [
              {
                id: "distribution-line",
                type: "line",
                paint: {
                  "line-color": ["get", "fillColor"],
                  "line-width": 1,
                }
              }
            ]
          },
          {
            sourceId: "buffer-source",
            layers: [
              {
                id: "buffer-2mi",
                type: "fill",
                paint: {
                  "fill-color": "#FF0000",
                  "fill-opacity": 0.2
                }
              },
              {
                id: "buffer-5mi",
                type: "fill",
                paint: {
                  "fill-color": "#0000FF",
                  "fill-opacity": 0.2
                }
              }
            ]
          }
        ],
        processData: (data: any, aoiFeatures: AOIFeature[]) => {
          const distribution_2mi = data.distribution_2mi.features.map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
              fillColor: "#FF6B00",
            }
          }));

          const distribution_5mi = data.distribution_5mi.features.map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
              fillColor: "#FFB84D",
            }
          }));

          // Find the AOI feature
          const aoiFeature = aoiFeatures.find(
            (feature) => feature.properties.epsaFeatureType === "aoi"
          );

          let buffer2mi: { type: "FeatureCollection"; features: any[] } = { 
            type: "FeatureCollection", 
            features: [] 
          };
          let buffer5mi: { type: "FeatureCollection"; features: any[] } = { 
            type: "FeatureCollection", 
            features: [] 
          };

          if (aoiFeature) {
            try {
              // Convert AOI feature to GeoJSON Feature
              const aoiGeoJSON: Feature<Geometry> = {
                type: "Feature",
                geometry: aoiFeature.geometry,
                properties: aoiFeature.properties
              };

              // Calculate center point of AOI
              const center = turf.center(aoiGeoJSON);
              
              // Create 2-mile buffer
              const buffer2 = turf.buffer(center, 2, {
                units: 'miles',
                steps: 64 // Number of steps to approximate the circle
              });

              // Create 5-mile buffer
              const buffer5 = turf.buffer(center, 5, {
                units: 'miles',
                steps: 64
              });

              if (buffer2 && buffer5) {
                buffer2mi = { 
                  type: "FeatureCollection", 
                  features: buffer2 ? [buffer2] : [] 
                };
                buffer5mi = { 
                  type: "FeatureCollection", 
                  features: buffer5 ? [buffer5] : [] 
                };
              }
            } catch (error) {
              console.error("Error creating distribution buffers:", error);
            }
          }

          return [
            { type: "FeatureCollection", features: distribution_2mi },
            { type: "FeatureCollection", features: distribution_5mi },
            buffer2mi,
            buffer5mi
          ];
        }
      },
      {
        id: "substations",
        layerGroups: [
          {
            sourceId: "substations-source",
            layers: [
              {
                id: "substations-fill",
                type: 'fill',
                paint: {
                  'fill-color': '#FFD700',
                  'fill-opacity': 0.6,
                  'fill-outline-color': '#000000'
                }
              },
              {
                id: "substations-outline",
                type: 'line',
                paint: {
                  'line-color': '#000000',
                  'line-width': 1.5,
                  'line-opacity': 0.9
                }
              }
            ]
          },
          {
            sourceId: "substations-buffer-source",
            layers: [
              {
                id: "buffer-10mi",
                type: "fill",
                paint: {
                  "fill-color": "#FF0000",
                  "fill-opacity": 0.2
                }
              }
            ]
          }
        ],
        processData: (data: any, aoiFeatures: AOIFeature[]) => {
          const substations_10mi = (data.substations_10mi?.features || []).map((feature: any) => ({
            type: "Feature",
            geometry: feature.geometry,
            properties: {
              ...feature.properties,
            }
          }));

          // Find the AOI feature
          const aoiFeature = aoiFeatures.find(
            (feature) => feature.properties.epsaFeatureType === "aoi"
          );

          let buffer10mi: { type: "FeatureCollection"; features: any[] } = { 
            type: "FeatureCollection", 
            features: [] 
          };

          if (aoiFeature) {
            try {
              // Convert AOI feature to GeoJSON Feature
              const aoiGeoJSON: Feature<Geometry> = {
                type: "Feature",
                geometry: aoiFeature.geometry,
                properties: aoiFeature.properties
              };

              // Calculate center point of AOI
              const center = turf.center(aoiGeoJSON);
              
              // Create 10-mile buffer
              const buffer10 = turf.buffer(center, 10, {
                units: 'miles',
                steps: 64
              });

              if (buffer10) {
                buffer10mi = { 
                  type: "FeatureCollection", 
                  features: [buffer10]
                };
              }
            } catch (error) {
              console.error("Error creating substations buffer:", error);
            }
          }

          return [
            { type: "FeatureCollection", features: substations_10mi },
            buffer10mi
          ];
        }
      },
    ]
  }
]