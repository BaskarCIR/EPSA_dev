import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Slider } from "@/components/ui/slider";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { ParcelPopup } from "./popup/ParcelPopup";
import { useLayerAccess } from "@/hooks/useLayerAccess";
import { isAbortOrCancelError, makeAuthenticatedRequest, createParcelSearchJob, streamParcelSearchBatches } from "@/lib/api";
import { fetchGeoserver, GEOSERVER_BASE_URL } from "@/lib/geoserver";
import type { ParcelSearchResponse, ParcelFeature } from "@/types/parcelSearch";
import type { FilterRunSummary } from "@/types/filterAudit";
import type { Geometry } from "geojson";
import * as turf from "@turf/turf";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PaginatedTableSkeleton } from "@/components/PaginatedTableSkeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { FlowExecutionLoader } from "@/components/ui/flow-execution-loader";
import { FilterAuditFlowChart } from "@/components/ui/filter-audit-flow-chart";
import { useExecutionProgress, PARCEL_SEARCH_STEPS } from "@/hooks/useExecutionProgress";
import { useFilterAvailability } from "@/hooks/useFilterAvailability";
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';
import { setInteractionsSuppressed } from '@/components/map/utils/interactionSuppression';
import { AVAILABLE_STATES, getCountiesForState } from "@/utils/countiesData";

export interface ParcelFinderPanelProps {
  map: any | null;
  open: boolean;
  onClose: () => void;
  onToggleTransmission?: (enabled: boolean) => void;
  onToggleSubstation?: (enabled: boolean) => void;
  onToggleDistribution?: (enabled: boolean) => void;
  activeTool?: string | null; // Add this to know when other tools are active
  /** Called when Apply Filters starts/ends loading so parent can show a blocking map overlay */
  onFiltersLoadingChange?: (loading: boolean) => void;
}

interface ParcelBuildableResult {
  id: string;
  owner_name: string;
  acres: number;
  buildable_acres: number;
  buildable_percentage: number;
  solar_capacity?: {
    mw_dc: number;
    mw_ac: number;
    dc_ac_ratio: number;
  };
  geometry: any;
  properties: any;
  areas_acres?: {
    federalWetlands?: number;
    localWetlands?: number;
    floodlands?: number;
    transmission?: number;
    buildings?: number;
    roads?: number;
    treeCanopy?: number;
    boundarySetback?: number;
    exclusion?: number;
  };
  concerns?: {
    te_species?: string;
    te_species_distance?: number | null;
    archaeological?: string;
    archaeological_distance?: number | null;
    conservation?: string;
    conservation_distance?: number | null;
  };
  nearest_infrastructure?: {
    nearest_substation_miles?: number | null;
    nearest_transmission_miles?: number | null;
    nearest_distribution_miles?: number | null;
  };
}

interface BuildableAreaResponse {
  parcels: ParcelBuildableResult[];
  total_parcels: number;
  total_acres: number;
  total_buildable_acres: number;
  average_buildable_percentage: number;
}

const ParcelFinderPanel: React.FC<ParcelFinderPanelProps> = ({
  map,
  open,
  onClose,
  onToggleTransmission,
  onToggleSubstation,
  onToggleDistribution,
  activeTool,
  onFiltersLoadingChange,
}) => {
  // Search results open the same ParcelPopup on the same map, so they carry the
  // same Explorer gate as clicking the layer directly.
  const { parcelDetailLocked } = useLayerAccess();
  const navigate = useNavigate();

  // Use the available states from the counties data
  const US_STATES = AVAILABLE_STATES;

  // Acreage (simple min/max)
  const [minAcres, setMinAcres] = useState<string>("");
  const [maxAcres, setMaxAcres] = useState<string>("");

  // Progressive parcel loading (batched API)
  const BATCH_SIZE = 500;
  const MAX_TOTAL_RESULTS = 5000;

  // Valid discrete voltage levels (kV)
  const VOLTAGE_LEVELS_KV = [
    34.5, 69, 115, 138, 161, 230, 345, 500, 765,
  ] as const;

  // Transmission lines
  const [enableTx, setEnableTx] = useState<boolean>(false);
  const [txBufferMiles, setTxBufferMiles] = useState<string>("");
  const [txKvIdxRange, setTxKvIdxRange] = useState<[number, number]>([
    0,
    VOLTAGE_LEVELS_KV.length - 1,
  ]);

  // Substations
  const [enableSs, setEnableSs] = useState<boolean>(false);
  const [ssBufferMiles, setSsBufferMiles] = useState<string>("");
  const [ssKvIdxRange, setSsKvIdxRange] = useState<[number, number]>([
    0,
    VOLTAGE_LEVELS_KV.length - 1,
  ]);

  // Hosting Capacity (Distribution Network)
  const [enableHc, setEnableHc] = useState<boolean>(false);
  const [minHostingCapacity, setMinHostingCapacity] = useState<string>("");
  const [maxHostingCapacity, setMaxHostingCapacity] = useState<string>("");
  const [hcBufferMiles, setHcBufferMiles] = useState<string>("");

  // UI state
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [isFetchingParcel, setIsFetchingParcel] = useState<boolean>(false);
  const activePopupRef = useRef<any>(null);
  const isHandlingClickRef = useRef<boolean>(false);
  const lastRequestTimeRef = useRef<number>(0);
  const [hasAppliedFilters, setHasAppliedFilters] = useState<boolean>(false);
  const dblClickWasEnabledRef = useRef<boolean>(false);
  const detachedParcelHandlersRef = useRef<boolean>(false);

  // State/County selection
  const [selectedState, setSelectedState] = useState<string>("");
  const [selectedCounty, setSelectedCounty] = useState<string>("");
  const [isZoomingToCounty, setIsZoomingToCounty] = useState<boolean>(false);
  /** County boundary geometry from WFS (set when user zooms to county); used as search boundary */
  const [countyBoundary, setCountyBoundary] = useState<Geometry | null>(null);
  /** Parcel search result from POST /search-parcels-geojson (replaces tile layer) */
  const [geoJsonResults, setGeoJsonResults] = useState<ParcelSearchResponse | null>(null);
  /** Accumulated features across batches (avoids re-renders on every batch) */
  const accumulatedParcelFeaturesRef = useRef<ParcelFeature[]>([]);
  /** Progress for batch loading (0–100). 0 hides the bar. */
  const [loadingProgress, setLoadingProgress] = useState(0);
  /** True while additional batches are loading after the first batch. */
  const [isBatchLoading, setIsBatchLoading] = useState(false);
  /** Total parcel count after applying filters (for display panel) */
  const [filteredParcelCount, setFilteredParcelCount] = useState<number>(0);
  
  /** Filter audit summary from the last search (shows step-by-step parcel counts) */
  const [filterSummary, setFilterSummary] = useState<FilterRunSummary | null>(null);
  /** Whether all SSE filter_audit events have finished for the current job */
  const [auditComplete, setAuditComplete] = useState(false);
  /** Authoritative result count from the filter job (total_count), not partial audit */
  const [jobResultCount, setJobResultCount] = useState<number | undefined>(undefined);
  const jobResultCountRef = useRef<number | undefined>(undefined);
  const auditCompleteRef = useRef(false);
  /** Whether the filter audit flow chart is collapsed */
  const [filterAuditCollapsed, setFilterAuditCollapsed] = useState(false);

  // Filter availability based on data coverage in the selected county
  const {
    availability: filterAvailability,
    isLoading: filterAvailabilityLoading,
    error: filterAvailabilityError,
    refetch: refetchFilterAvailability,
  } = useFilterAvailability({
    state: selectedState,
    county: selectedCounty,
    enabled: !!selectedState && !!selectedCounty,
  });

  const parcelSearchAbortRef = useRef<AbortController | null>(null);
  const parcelSearchRunIdRef = useRef(0);
  const countyZoomAbortRef = useRef<AbortController | null>(null);

  const cancelParcelSearch = useCallback(() => {
    parcelSearchRunIdRef.current += 1;
    parcelSearchAbortRef.current?.abort();
    parcelSearchAbortRef.current = null;
  }, []);

  useEffect(() => {
    if (!open) cancelParcelSearch();
  }, [open, cancelParcelSearch]);

  useEffect(() => {
    cancelParcelSearch();
    countyZoomAbortRef.current?.abort();
  }, [selectedState, selectedCounty, cancelParcelSearch]);

  // Auto-disable filters when availability check shows they're not available
  // This handles the case where a filter was enabled before the availability check completed
  useEffect(() => {
    if (filterAvailability) {
      if (!filterAvailability.available.transmission && enableTx) {
        setEnableTx(false);
        if (onToggleTransmission) onToggleTransmission(false);
      }
      if (!filterAvailability.available.substation && enableSs) {
        setEnableSs(false);
        if (onToggleSubstation) onToggleSubstation(false);
      }
      if (!filterAvailability.available.hosting_capacity && enableHc) {
        setEnableHc(false);
        if (onToggleDistribution) onToggleDistribution(false);
      }
    }
  }, [filterAvailability, enableTx, enableSs, enableHc, onToggleTransmission, onToggleSubstation, onToggleDistribution]);

  // Polygon drawing and buildable area analysis
  const [isDrawingMode, setIsDrawingMode] = useState<boolean>(false);
  const [drawInstance, setDrawInstance] = useState<MapboxDraw | null>(null);
  const [buildableResults, setBuildableResults] = useState<BuildableAreaResponse | null>(null);
  const [showResultsDialog, setShowResultsDialog] = useState<boolean>(false);
  const [isAnalyzingBuildable, setIsAnalyzingBuildable] = useState<boolean>(false);
  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);
  const [showFullTable, setShowFullTable] = useState<boolean>(false);
  const isAnalyzingRef = useRef<boolean>(false);
  const isDrawingRef = useRef<boolean>(false);
  const drawClickBarrierHandlerRef = useRef<any>(null);
  const analyzingClickBarrierHandlerRef = useRef<any>(null);
  const [showBuildableOptions, setShowBuildableOptions] = useState<boolean>(false);
  const [buildableOptions, setBuildableOptions] = useState<any>({
    excludeWetlands: true,
    excludeFloodlands: true,
    excludeBuildings: true,
    excludeRoads: true,
    excludeTreeCanopy: false,
    excludeTransmission: false,
    buildingSetbackFt: 100,
    roadSetbackFt: 25,
    wetlandSetbackFt: 50,
    floodlandSetbackFt: 50,
    treeCanopySetbackFt: 10,
    transmissionSetbackFt: 100,
    slopeExclusion: { enabled: false, thresholdPercent: 15 },
  });
  
  // Ref to always have latest buildableOptions (fixes closure issue in draw handlers)
  const buildableOptionsRef = useRef(buildableOptions);
  
  // Update ref whenever buildableOptions changes
  React.useEffect(() => {
    buildableOptionsRef.current = buildableOptions;
  }, [buildableOptions]);

  // Ref to always have latest enableHc (fixes closure issue in analyzeParcelsInPolygon)
  const enableHcRef = useRef(enableHc);
  
  // Update ref whenever enableHc changes
  React.useEffect(() => {
    enableHcRef.current = enableHc;
  }, [enableHc]);

  // Execution progress hook for n8n-style loading visualization
  const executionProgress = useExecutionProgress({
    steps: PARCEL_SEARCH_STEPS.map(s => ({ ...s })),
    onComplete: () => {
      // Loader auto-closes after success
    },
    onError: (err) => {
      console.error("Parcel search execution failed:", err);
    },
  });
  
  // Track if flow loader should be shown (separate from isApplying for retry support)
  const [showFlowLoader, setShowFlowLoader] = useState(false);

  // Track filter counts for the loader animation
  const [loaderFilterCounts, setLoaderFilterCounts] = useState<{
    initial: number;
    steps: Array<{
      key: string;
      name: string;
      before: number;
      after: number;
      removed: number;
      status?: string;
    }>;
    final: number;
  } | undefined>(undefined);
  
  // Store the last apply parameters for retry functionality
  const lastApplyParamsRef = useRef<{
    countyBoundary: Geometry | null;
    filters: any;
  } | null>(null);

  // County layer constants
  const COUNTY_LAYER_SOURCE_ID = 'epsa-county-highlight';
  const COUNTY_LAYER_FILL_ID = 'epsa-county-highlight-fill';
  const COUNTY_LAYER_LINE_ID = 'epsa-county-highlight-line';

  const HIGHLIGHT_SOURCE_ID = 'epsa-parcel-search-highlight';
  const HIGHLIGHT_FILL_ID = 'epsa-parcel-search-highlight-fill';
  const HIGHLIGHT_LINE_ID = 'epsa-parcel-search-highlight-line';

  

  // Selected parcels highlighting
  const SELECTED_PARCELS_SOURCE_ID = 'epsa-selected-parcels';
  const SELECTED_PARCELS_FILL_ID = 'epsa-selected-parcels-fill';
  const SELECTED_PARCELS_LINE_ID = 'epsa-selected-parcels-line';

  // County layer functions
  const showCountyLayer = useCallback((geometry: any) => {
    if (!map || !geometry) return;
    const collection = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry }]
    } as any;

    if (map.getSource(COUNTY_LAYER_SOURCE_ID)) {
      const src = map.getSource(COUNTY_LAYER_SOURCE_ID) as any;
      if (src && typeof src.setData === 'function') {
        src.setData(collection);
      }
    } else {
      map.addSource(COUNTY_LAYER_SOURCE_ID, { type: 'geojson', data: collection } as any);
      // Fill for county boundary - only visible at lower zoom levels
      map.addLayer({
        id: COUNTY_LAYER_FILL_ID,
        type: 'fill',
        source: COUNTY_LAYER_SOURCE_ID,
        minzoom: 0,
        maxzoom: 12,
        paint: { 'fill-color': '#3b82f6', 'fill-opacity': 0.1 }
      } as any);
      // Outline for county boundary - only visible at lower zoom levels
      map.addLayer({
        id: COUNTY_LAYER_LINE_ID,
        type: 'line',
        source: COUNTY_LAYER_SOURCE_ID,
        
        paint: { 'line-color': '#3b82f6', 'line-width': 3, 'line-dasharray': [2, 2] }
      } as any);
    }
  }, [map]);

  const clearCountyLayer = useCallback(() => {
    if (!map) return;
    if (map.getLayer(COUNTY_LAYER_FILL_ID)) map.removeLayer(COUNTY_LAYER_FILL_ID);
    if (map.getLayer(COUNTY_LAYER_LINE_ID)) map.removeLayer(COUNTY_LAYER_LINE_ID);
    if (map.getSource(COUNTY_LAYER_SOURCE_ID)) map.removeSource(COUNTY_LAYER_SOURCE_ID);
  }, [map]);

  // Helper function to show selected parcels on map
  const showSelectedParcels = useCallback((parcels: ParcelBuildableResult[]) => {
    if (!map || !parcels.length) return;
    
    const features = parcels.map((parcel, index) => ({
      type: 'Feature',
      id: parcel.id,
      geometry: parcel.geometry,
      properties: {
        ...parcel.properties,
        buildable_acres: parcel.buildable_acres,
        buildable_percentage: parcel.buildable_percentage,
        parcel_number: index + 1
      }
    }));
    
    const collection = {
      type: 'FeatureCollection',
      features
    };
    
    if (map.getSource(SELECTED_PARCELS_SOURCE_ID)) {
      const src = map.getSource(SELECTED_PARCELS_SOURCE_ID) as any;
      if (src && typeof src.setData === 'function') {
        src.setData(collection);
      }
    } else {
      map.addSource(SELECTED_PARCELS_SOURCE_ID, { type: 'geojson', data: collection } as any);
      
      // Fill layer for selected parcels
      map.addLayer({
        id: SELECTED_PARCELS_FILL_ID,
        type: 'fill',
        source: SELECTED_PARCELS_SOURCE_ID,
        paint: {
          'fill-color': '#ff6b6b',
          'fill-opacity': 0.3
        }
      } as any);
      
      // Line layer for selected parcels
      map.addLayer({
        id: SELECTED_PARCELS_LINE_ID,
        type: 'line',
        source: SELECTED_PARCELS_SOURCE_ID,
        paint: {
          'line-color': '#ff6b6b',
          'line-width': 2
        }
      } as any);
      
      // Label layer for selected parcels
      map.addLayer({
        id: 'epsa-selected-parcels-label',
        type: 'symbol',
        source: SELECTED_PARCELS_SOURCE_ID,
        minzoom: 13,
        layout: {
          'text-field': [
            'concat',
            'Parcel ',
            ['to-string', ['get', 'parcel_number']],
            '\n',
            ['concat', ['to-string', ['round', ['get', 'acres']]], ' acres']
          ],
          'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10, 17, 12],
          'text-allow-overlap': false,
          'text-ignore-placement': false,
        },
        paint: {
          'text-color': '#000000',
          'text-halo-color': '#ffffff',
          'text-halo-width': 2,
          'text-halo-blur': 0.5,
        },
      } as any);
    }
  }, [map]);

  // Polygon analysis function (defined after showSelectedParcels to avoid dependency issues)
  const analyzeParcelsInPolygon = useCallback(async (polygon: any) => {
    if (!map || !polygon) return;
    
    // Prevent multiple simultaneous calls using ref for immediate check
    if (isAnalyzingRef.current) {
      console.log('Analysis already in progress, skipping duplicate call');
      return;
    }
    
    isAnalyzingRef.current = true;
    setIsAnalyzingBuildable(true);
    // Clear previous results and layers before starting a new run
    try { setBuildableResults(null); } catch {}
    try { setSelectedParcelId(null); } catch {}
    try { clearSelectedParcels(); } catch {}
    try { clearHighlight(); } catch {}
    // Immediately exit drawing mode so the user cannot draw twice
    // Add a small delay to prevent race condition with double-click event propagation
    setTimeout(() => {
      try { setIsDrawingMode(false); } catch {}
      try { cleanupDraw(); } catch {}
    }, 50);
    // Open results dialog in loading mode immediately
    try { setShowResultsDialog(true); } catch {}
    // Suppress generic map clicks during analysis to avoid accidental interactions
    try {
      const handler = (ev: any) => { ev.preventDefault?.(); ev.stopPropagation?.(); };
      analyzingClickBarrierHandlerRef.current = handler;
      (map as any).on('click', handler);
      (map as any).on('dblclick', handler);
      // Do NOT block mousedown/mouseup so users can pan during analysis
    } catch {}
    
    try {
      // Get all visible parcels within the polygon
      const parcelLayerId = 'epsa-parcel-search-fill';
      if (!map.getLayer(parcelLayerId)) {
        toast.error('Please apply parcel filters first');
        setShowResultsDialog(false);
        return;
      }
      
      // Query all features in the current viewport
      const rawFeatures = map.queryRenderedFeatures(undefined, { layers: [parcelLayerId] });
      
      if (!rawFeatures || rawFeatures.length === 0) {
        toast.info('No parcels found in the current view');
        setShowResultsDialog(false);
        return;
      }
      
      // Filter features that intersect with the drawn polygon
      const polygonTurf = turf.polygon(polygon.geometry.coordinates);
      // Collect unique parcel ids that intersect the drawn polygon
      // Also collect hosting capacity data from the search results
      const intersectingIdSet = new Set<number | string>();
      const hostingCapacityMap: Record<string, { hosting_capacity_kw: number | null, dist_owner_name: string | null }> = {};
      for (const feature of rawFeatures as any[]) {
        try {
          const idVal = feature.id ?? feature.properties?.objectid ?? feature.properties?.parcel_id;
          if (!idVal) continue;
          if (!feature.geometry) continue;
          // Support both Polygon and MultiPolygon geometries
          let parcelGeom: any = null;
          const geom = feature.geometry;
          if (geom.type === 'Polygon') {
            parcelGeom = turf.polygon(geom.coordinates as any);
          } else if (geom.type === 'MultiPolygon') {
            parcelGeom = turf.multiPolygon(geom.coordinates as any);
          } else {
            parcelGeom = geom as any;
          }
          if (parcelGeom && turf.booleanIntersects(polygonTurf as any, parcelGeom as any)) {
            intersectingIdSet.add(idVal);
            // Capture hosting capacity data from search results
            if (feature.properties?.hosting_capacity_kw !== undefined || feature.properties?.dist_owner_name) {
              hostingCapacityMap[String(idVal)] = {
                hosting_capacity_kw: feature.properties?.hosting_capacity_kw ?? null,
                dist_owner_name: feature.properties?.dist_owner_name ?? null
              };
            }
          }
        } catch {}
      }
      const intersectingParcelsCount = intersectingIdSet.size;
      
      if (intersectingParcelsCount === 0) {
        toast.info('No parcels intersect with the drawn polygon');
        setShowResultsDialog(false);
        return;
      }
      
      // Extract objectids from intersecting parcels
      const parcelObjectIds = Array.from(intersectingIdSet)
        .map((id: any) => parseInt(id, 10))
        .filter((id: number) => !isNaN(id));
      
      if (parcelObjectIds.length === 0) {
        toast.error('No valid parcel objectids found for analysis');
        setShowResultsDialog(false);
        return;
      }
      
      console.log(`Analyzing ${parcelObjectIds.length} parcels for buildable areas`);
      
      // Use ref to get the LATEST buildableOptions (fixes closure issue)
      const currentOptions = buildableOptionsRef.current;
      // Include hosting capacity data only if the HC filter is enabled (performance optimization)
      // Use ref to get latest enableHc value (fixes closure issue)
      const optionsWithHc = {
        ...currentOptions,
        includeHostingCapacity: enableHcRef.current
      };
      console.log('Current buildableOptions:', JSON.stringify(optionsWithHc, null, 2));
      
      // Pass hosting capacity data from search results to avoid re-fetching
      // This ensures the buildable analysis uses the same HC values that passed the filter
      const hasHostingCapacityData = Object.keys(hostingCapacityMap).length > 0;
      if (hasHostingCapacityData) {
        console.log(`Passing hosting capacity data for ${Object.keys(hostingCapacityMap).length} parcels`);
      }
      
      // Call optimized bulk analysis API for fast approximate results
      const response = await makeAuthenticatedRequest('/parcels/bulk-parcel-analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          parcel_objectids: parcelObjectIds,
          polygon: polygon.geometry,
          options: optionsWithHc,
          // Pass pre-fetched hosting capacity data from search results
          hosting_capacity_data: hasHostingCapacityData ? hostingCapacityMap : undefined
        })
      });
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.error || 'Failed to analyze buildable areas';
        const errorDetails = errorData.details || '';
        
        console.error('Buildable area analysis failed:', errorMessage, errorDetails);
        toast.error(`${errorMessage}${errorDetails ? ` - ${errorDetails}` : ''}`);
        setShowResultsDialog(false);
        return;
      }
      
      const results: BuildableAreaResponse = await response.json();
      
      if (!results.parcels || results.parcels.length === 0) {
        toast.error('No parcels could be analyzed. This may be due to invalid geometries or parcels entirely constrained by environmental factors.');
        setShowResultsDialog(false);
        return;
      }
      
      setBuildableResults(results);
      setShowResultsDialog(true);
      
      // Show selected parcels on map
      showSelectedParcels(results.parcels);
      
      toast.success(`Successfully analyzed ${results.total_parcels} parcels`);
      
    } catch (error) {
      console.error('Error analyzing parcels:', error);
      toast.error('Failed to analyze buildable areas');
      setShowResultsDialog(false);
    } finally {
      isAnalyzingRef.current = false;
      setIsAnalyzingBuildable(false);
      // After analysis completes, exit drawing mode and cleanup draw controls
      try { setIsDrawingMode(false); } catch {}
      try { cleanupDraw(); } catch {}
      // Remove analysis click barrier
      try {
        const handler = analyzingClickBarrierHandlerRef.current;
        if (handler) {
          (map as any).off('click', handler);
          (map as any).off('dblclick', handler);
        }
        analyzingClickBarrierHandlerRef.current = null;
      } catch {}
    }
  }, [map, isAnalyzingBuildable, showSelectedParcels]);

  // Polygon drawing functions
  const initializeDraw = useCallback(() => {
    if (!map || drawInstance) return;
    
    // Ensure we clean up any existing draw controls first
    try {
      const existingControls = map.getContainer().querySelectorAll('.mapboxgl-ctrl-group');
      existingControls.forEach((control: Element) => {
        if (control.querySelector('.mapbox-gl-draw_ctrl-draw-btn')) {
          control.remove();
        }
      });
    } catch (e) {
      console.warn('Error cleaning existing draw controls:', e);
    }
    
    const draw = new MapboxDraw({
      displayControlsDefault: false,
      defaultMode: 'draw_polygon',
      // styles: [
      //   {
      //     'id': 'gl-draw-polygon-fill-inactive',
      //     'type': 'fill',
      //     'filter': ['all', ['==', 'active', 'false'], ['==', '$type', 'Polygon'], ['!=', 'mode', 'static']],
      //     'paint': {
      //       'fill-color': '#8b5cf6', // Purple color for parcel analysis
      //       'fill-outline-color': '#8b5cf6',
      //       'fill-opacity': 0.15
      //     }
      //   },
      //   {
      //     'id': 'gl-draw-polygon-fill-active',
      //     'type': 'fill',
      //     'filter': ['all', ['==', 'active', 'true'], ['==', '$type', 'Polygon']],
      //     'paint': {
      //       'fill-color': '#a855f7', // Lighter purple for active drawing
      //       'fill-outline-color': '#a855f7',
      //       'fill-opacity': 0.2
      //     }
      //   },
      //   {
      //     'id': 'gl-draw-polygon-stroke-inactive',
      //     'type': 'line',
      //     'filter': ['all', ['==', 'active', 'false'], ['==', '$type', 'Polygon'], ['!=', 'mode', 'static']],
      //     'layout': {
      //       'line-cap': 'round',
      //       'line-join': 'round'
      //     },
      //     'paint': {
      //       'line-color': '#8b5cf6',
      //       'line-width': 3,
      //       'line-dasharray': [2, 2] // Dashed line to distinguish from other tools
      //     }
      //   },
      //   {
      //     'id': 'gl-draw-polygon-stroke-active',
      //     'type': 'line',
      //     'filter': ['all', ['==', 'active', 'true'], ['==', '$type', 'Polygon']],
      //     'layout': {
      //       'line-cap': 'round',
      //       'line-join': 'round'
      //     },
      //     'paint': {
      //       'line-color': '#a855f7',
      //       'line-width': 3,
      //       'line-dasharray': [2, 2]
      //     }
      //   },
      //   {
      //     'id': 'gl-draw-polygon-and-line-vertex-stroke-inactive',
      //     'type': 'circle',
      //     'filter': ['all', ['==', 'meta', 'vertex'], ['==', '$type', 'Point'], ['!=', 'mode', 'static']],
      //     'paint': {
      //       'circle-radius': 6,
      //       'circle-color': '#8b5cf6',
      //       'circle-stroke-color': '#ffffff',
      //       'circle-stroke-width': 2
      //     }
      //   },
      //   {
      //     'id': 'gl-draw-polygon-and-line-vertex-inactive',
      //     'type': 'circle',
      //     'filter': ['all', ['==', 'meta', 'vertex'], ['==', '$type', 'Point'], ['!=', 'mode', 'static']],
      //     'paint': {
      //       'circle-radius': 4,
      //       'circle-color': '#a855f7',
      //       'circle-stroke-color': '#ffffff',
      //       'circle-stroke-width': 2
      //     }
      //   }
      // ]
    });
    
    try {
      map.addControl(draw);
      setDrawInstance(draw);
      
      // Handle polygon creation - use a ref to prevent duplicate handlers
      const handleDrawCreate = (e: any) => {
        try {
          // Prevent multiple simultaneous calls using ref for immediate check
          if (isAnalyzingRef.current) {
            console.log('Analysis already in progress, skipping duplicate call');
            return;
          }
          
          const features = e.features;
          if (features && features.length > 0) {
            const polygon = features[0];
            analyzeParcelsInPolygon(polygon);
          }
        } catch (error) {
          console.error('Error in draw.create handler:', error);
        }
      };
      
      // Remove any existing handlers first to prevent duplicates
      map.off('draw.create');
      map.on('draw.create', handleDrawCreate);
      
      return () => {
        try {
          map.off('draw.create', handleDrawCreate);
        } catch (e) {
          console.warn('Error removing draw.create handler:', e);
        }
      };
    } catch (error) {
      console.error('Error initializing draw control:', error);
      setDrawInstance(null);
    }
  }, [map, drawInstance, isAnalyzingBuildable, analyzeParcelsInPolygon]);

  const cleanupDraw = useCallback(() => {
    if (!map) return;
    
    try {
      // Remove all draw events first
      map.off('draw.create');
      map.off('draw.update');
      map.off('draw.delete');
      map.off('draw.modechange');
      map.off('draw.render');
      
      // Clean up draw instance if it exists
      if (drawInstance) {
        try {
          // Check if the draw instance is still valid and has deleteAll method
          if (drawInstance && drawInstance.deleteAll && typeof drawInstance.deleteAll === 'function') {
            try {
              drawInstance.deleteAll();
            } catch (deleteErr) {
              console.warn('Error calling deleteAll:', deleteErr);
            }
          }
          // Remove control from map
          if (map && map.removeControl && typeof map.removeControl === 'function') {
            try {
              map.removeControl(drawInstance);
            } catch (removeErr) {
              console.warn('Error removing control from map:', removeErr);
            }
          }
        } catch (e) {
          console.warn('Error removing draw control:', e);
        }
        setDrawInstance(null);
      }
      
      // Reset analysis state
      isAnalyzingRef.current = false;
      setIsAnalyzingBuildable(false);
      
      // Ensure cursor is reset
      try {
        (map.getCanvas() as HTMLCanvasElement).style.cursor = '';
      } catch (e) {
        console.warn('Error resetting cursor:', e);
      }
    } catch (e) {
      console.warn('Error in cleanupDraw:', e);
    }
  }, [map, drawInstance]);

  const clearSelectedParcels = useCallback(() => {
    if (!map) return;
    if (map.getLayer(SELECTED_PARCELS_FILL_ID)) map.removeLayer(SELECTED_PARCELS_FILL_ID);
    if (map.getLayer(SELECTED_PARCELS_LINE_ID)) map.removeLayer(SELECTED_PARCELS_LINE_ID);
    if (map.getLayer('epsa-selected-parcels-label')) map.removeLayer('epsa-selected-parcels-label');
    if (map.getSource(SELECTED_PARCELS_SOURCE_ID)) map.removeSource(SELECTED_PARCELS_SOURCE_ID);
  }, [map]);

  // Comprehensive clear function for re-running analysis
  const clearAnalysis = useCallback(() => {
    try {
      // Clear state
      setBuildableResults(null);
      setShowResultsDialog(false);
      setSelectedParcelId(null);
      setIsDrawingMode(false);
      setIsAnalyzingBuildable(false);
      isAnalyzingRef.current = false;
      
      // Note: NOT resetting buildableOptions - user's custom settings are preserved
      
      // Clear map layers and sources
      clearSelectedParcels();
      clearHighlight(); // Clear any highlighted parcel from table row clicks
      
      // Clean up draw controls and drawn polygons
      cleanupDraw();
      
      // Remove any click barriers
      try {
        const drawHandler = drawClickBarrierHandlerRef.current;
        if (drawHandler && map) {
          (map as any).off('click', drawHandler);
          (map as any).off('dblclick', drawHandler);
        }
        drawClickBarrierHandlerRef.current = null;
        
        const analyzeHandler = analyzingClickBarrierHandlerRef.current;
        if (analyzeHandler && map) {
          (map as any).off('click', analyzeHandler);
          (map as any).off('dblclick', analyzeHandler);
        }
        analyzingClickBarrierHandlerRef.current = null;
      } catch (e) {
        console.warn('Error removing click barriers:', e);
      }
      
      toast.success('Analysis cleared. Ready for new analysis with current settings.');
    } catch (error) {
      console.error('Error clearing analysis:', error);
      toast.error('Failed to clear analysis completely');
    }
  }, [map, clearSelectedParcels, cleanupDraw]);

  const highlightParcel = useCallback((parcelId: string) => {
    if (!buildableResults) return;
    
    const parcel = buildableResults.parcels.find(p => p.id === parcelId);
    if (!parcel) return;
    
    setSelectedParcelId(parcelId);
    
    // Create a single-feature collection for highlighting
    const highlightFeature = {
      type: 'Feature',
      id: parcel.id,
      geometry: parcel.geometry,
      properties: parcel.properties
    };
    
    const collection = {
      type: 'FeatureCollection',
      features: [highlightFeature]
    };
    
    if (map.getSource(HIGHLIGHT_SOURCE_ID)) {
      const src = map.getSource(HIGHLIGHT_SOURCE_ID) as any;
      if (src && typeof src.setData === 'function') {
        src.setData(collection);
      }
    } else {
      map.addSource(HIGHLIGHT_SOURCE_ID, { type: 'geojson', data: collection } as any);
      map.addLayer({
        id: HIGHLIGHT_FILL_ID,
        type: 'fill',
        source: HIGHLIGHT_SOURCE_ID,
        paint: { 'fill-color': '#ff6b6b', 'fill-opacity': 0.5 }
      } as any);
      map.addLayer({
        id: HIGHLIGHT_LINE_ID,
        type: 'line',
        source: HIGHLIGHT_SOURCE_ID,
        paint: { 'line-color': '#ff6b6b', 'line-width': 4 }
      } as any);
    }
    // Zoom to parcel bounds for better visibility
    try {
      const bbox = turf.bbox(highlightFeature.geometry as any);
      (map as any).fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 40, duration: 600 });
    } catch {}
  }, [map, buildableResults]);

  const exportResults = useCallback(() => {
    if (!buildableResults) return;
    
    const headers = [
      'Owner Name',
      'Total Acres',
      'Buildable Acres',
      'Buildable %',
      'Solar DC Capacity (MW)',
      'Solar AC Capacity (MW)',
      'Hosting Capacity (kW)',
      'Distribution Owner',
      'Wetlands Acres',
      'Floodlands Acres',
      'Buildings Acres',
      'Roads Acres',
      'Transmission Acres',
      'Tree Canopy Acres',
      'Slope Acres',
      'Nearest Substation (miles)',
      'Nearest Transmission (miles)',
      'Nearest Distribution (miles)',
      'T&E Species Risk',
      'T&E Species Distance (mi)',
      'Historic/Cultural Risk',
      'Historic/Cultural Distance (mi)',
      'Conservation Easement Risk',
      'Conservation Easement Distance (mi)'
    ];

    const csvRows = buildableResults.parcels.map((parcel, _index) => {
      const a: any = (parcel as any).areas_acres || {};
      const infra: any = (parcel as any).nearest_infrastructure || {};
      const concerns: any = (parcel as any).concerns || {};
      const props: any = (parcel as any).properties || {};
      const num = (v: any) => {
        const n = typeof v === 'number' ? v : parseFloat(v ?? '0');
        return isFinite(n) ? n : 0;
      };
      const formatDistance = (val: any) => {
        if (val === null || val === undefined) return 'Not Found';
        const n = typeof val === 'number' ? val : parseFloat(val ?? '0');
        return isFinite(n) ? n.toFixed(2) : 'Not Found';
      };
      const formatRisk = (risk: string) => {
        if (!risk || risk === 'None' || risk === 'No Concern') return 'No Identified Risk';
        return risk;
      };
      const formatConcernDistance = (val: any) => {
        if (val === null || val === undefined) return 'Not Found within 1 mile';
        const n = typeof val === 'number' ? val : parseFloat(val ?? '0');
        return isFinite(n) ? n.toFixed(2) : 'Not Found within 1 mile';
      };
      const hostingCapacity = props.hosting_capacity_kw ?? 'Not Found';
      const distOwner = props.dist_owner_name || 'Not Found';
      return [
        `"${parcel.owner_name || 'Unknown'}"`,
        num(parcel.acres).toFixed(2),
        num(parcel.buildable_acres).toFixed(2),
        num(parcel.buildable_percentage).toFixed(1),
        num(parcel.solar_capacity?.mw_dc || 0).toFixed(2),
        num(parcel.solar_capacity?.mw_ac || 0).toFixed(2),
        hostingCapacity === 'Not Found' ? 'Not Found' : num(hostingCapacity).toFixed(2),
        `"${distOwner}"`,
        num(a.federalWetlands).toFixed(2),
        num(a.floodlands).toFixed(2),
        num(a.buildings).toFixed(2),
        num(a.roads).toFixed(2),
        num(a.transmission).toFixed(2),
        num(a.treeCanopy).toFixed(2),
        num(a.slope).toFixed(2),
        formatDistance(infra.nearest_substation_miles),
        formatDistance(infra.nearest_transmission_miles),
        formatDistance(infra.nearest_distribution_miles),
        formatRisk(concerns.te_species),
        formatConcernDistance(concerns.te_species_distance),
        formatRisk(concerns.archaeological),
        formatConcernDistance(concerns.archaeological_distance),
        formatRisk(concerns.conservation),
        formatConcernDistance(concerns.conservation_distance)
      ].join(',');
    });

    const csvContent = [headers.join(','), ...csvRows].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parcel_buildable_analysis_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    
    toast.success('Results exported successfully');
  }, [buildableResults]);

  // Manage drawing mode
  useEffect(() => {
    if (!map) return;
    
    // If other tools are active, disable drawing mode
    if (activeTool !== null && activeTool !== undefined) {
      if (isDrawingMode) {
        setIsDrawingMode(false);
        cleanupDraw();
      }
      return;
    }
    
    if (isDrawingMode) {
      // Globally suppress other click interactions while drawing
      try { setInteractionsSuppressed(true); } catch {}
      // While drawing, detach parcel interactions and disable double-click zoom to
      // avoid conflicts with draw create/finish actions
      try {
        const hasParcelLayer = !!map.getLayer?.('epsa-parcel-search-fill');
        if (hasParcelLayer) {
          map.off("click", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.click as any);
          map.off("mouseenter", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseenter as any);
          map.off("mouseleave", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseleave as any);
          map.off("mousemove", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mousemove as any);
          // Also detach from the line layer in case handlers were previously bound
          map.off("click", "epsa-parcel-search-line", layerHandlerWrappersRef.current.click as any);
          map.off("mouseenter", "epsa-parcel-search-line", layerHandlerWrappersRef.current.mouseenter as any);
          map.off("mouseleave", "epsa-parcel-search-line", layerHandlerWrappersRef.current.mouseleave as any);
          map.off("mousemove", "epsa-parcel-search-line", layerHandlerWrappersRef.current.mousemove as any);
          detachedParcelHandlersRef.current = true;
        }
      } catch {}
      try {
        if ((map as any).doubleClickZoom && (map as any).doubleClickZoom.isEnabled && (map as any).doubleClickZoom.isEnabled()) {
          dblClickWasEnabledRef.current = true;
        } else {
          dblClickWasEnabledRef.current = false;
        }
        (map as any).doubleClickZoom?.disable?.();
      } catch {}
      try { (map.getCanvas() as HTMLCanvasElement).style.cursor = 'crosshair'; } catch {}
      // Defensive: ensure map ignores clicks while drawing by setting a temporary click barrier
      try {
        const handler = (ev: any) => { ev.preventDefault?.(); ev.stopPropagation?.(); };
        drawClickBarrierHandlerRef.current = handler;
        (map as any).on('click', handler);
        (map as any).on('dblclick', handler);
        (map as any).on('mousedown', handler);
        (map as any).on('mouseup', handler);
        // Clean up on effect cleanup below
      } catch {}
      // Small delay to ensure other tools are cleaned up first
      const timer = setTimeout(() => {
        initializeDraw();
      }, 100);
      
      return () => {
        clearTimeout(timer);
        cleanupDraw();
        // Restore interactions after drawing finishes with a delay to prevent race condition
        // The delay ensures the double-click event has fully propagated before reattaching handlers
        setTimeout(() => {
          try {
            if (detachedParcelHandlersRef.current && map.getLayer?.('epsa-parcel-search-fill')) {
              map.on("click", "epsa-parcel-search-fill", handleParcelSearchClick as any);
              map.on("mouseenter", "epsa-parcel-search-fill", handleMouseEnter as any);
              map.on("mouseleave", "epsa-parcel-search-fill", handleMouseLeave as any);
              map.on("mousemove", "epsa-parcel-search-fill", handleParcelMouseMove as any);
            }
          } catch {}
          detachedParcelHandlersRef.current = false;
        }, 150); // Small delay to ensure double-click event has finished propagating
        try { if (dblClickWasEnabledRef.current) (map as any).doubleClickZoom?.enable?.(); } catch {}
        try { (map.getCanvas() as HTMLCanvasElement).style.cursor = ''; } catch {}
        // Remove temporary global click barrier
        try {
          const handler = drawClickBarrierHandlerRef.current;
          if (handler) {
            (map as any).off('click', handler);
            (map as any).off('dblclick', handler);
            (map as any).off('mousedown', handler);
            (map as any).off('mouseup', handler);
          }
          drawClickBarrierHandlerRef.current = null;
        } catch {}
        // Release global suppression when leaving drawing mode
        try { setInteractionsSuppressed(false); } catch {}
      };
    } else {
      cleanupDraw();
      // Ensure suppression is cleared if drawing isn't active
      try { setInteractionsSuppressed(false); } catch {}
    }
  }, [isDrawingMode, map, initializeDraw, cleanupDraw, activeTool]);

  // Get counties for selected state
  const countyOptions = selectedState ? getCountiesForState(selectedState) : [];

  // Clear county layer when county selection changes
  useEffect(() => {
    clearCountyLayer();
  }, [selectedCounty, clearCountyLayer]);

  // Clear county selection when state changes
  useEffect(() => {
    setSelectedCounty("");
    setCountyBoundary(null);
    clearCountyLayer();
  }, [selectedState, clearCountyLayer]);

  const zoomToSelectedCounty = useCallback(async () => {
    if (!map || !selectedState || !selectedCounty || isZoomingToCounty) return;

    countyZoomAbortRef.current?.abort();
    const controller = new AbortController();
    countyZoomAbortRef.current = controller;
    
    setIsZoomingToCounty(true);
    try {
      const typeName = 'epsa:county_boundary';
      const safeCounty = selectedCounty.replace(/'/g, "''");
      const cql = `state_abbreviation='${selectedState}' AND (county_name ILIKE '${safeCounty}%' OR county_name='${safeCounty}')`;
      const url = `${GEOSERVER_BASE_URL}/wfs?service=WFS&version=1.1.0&request=GetFeature&typeName=${typeName}&outputFormat=application/json&maxFeatures=1&CQL_FILTER=${encodeURIComponent(cql)}`;
      const resp = await fetchGeoserver(url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const data = await resp.json();
      const feature = data?.features?.[0];
      if (feature?.geometry) {
        // Store boundary for parcel search Apply
        setCountyBoundary(feature.geometry);
        // Clear any existing county layer first
        clearCountyLayer();

        // Show the county boundary layer
        showCountyLayer(feature.geometry);
        
        const bbox = turf.bbox(feature.geometry as any);
        (map as any).fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: 40, duration: 700 });
        const onMoveEnd = () => {
          try { (map as any).off('moveend', onMoveEnd); } catch {}
          try {
            const z = typeof (map as any).getZoom === 'function' ? (map as any).getZoom() : 0;
            if (z < 10) {
              const center = (turf.centerOfMass(feature.geometry as any).geometry as any).coordinates as [number, number];
              (map as any).easeTo({ center, zoom: 10, duration: 450 });
            }
          } catch {}
          // Reset loading state after zoom completes
          setIsZoomingToCounty(false);
        };
        try { (map as any).on('moveend', onMoveEnd); } catch {}
        toast.message(`Zoomed to ${selectedCounty}, ${selectedState}`);
      } else {
        toast.info('County not found');
        setIsZoomingToCounty(false);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      toast.error('Failed to zoom to county');
      setIsZoomingToCounty(false);
    }
  }, [map, selectedState, selectedCounty, isZoomingToCounty, clearCountyLayer, showCountyLayer]);

  // Parcels are not highlighted on click; popup arrow indicates location.
  // Accurate geometry is fetched from ReportAll API when "Add to Project" is clicked.

  const clearHighlight = useCallback(() => {
    if (!map) return;
    if (map.getLayer(HIGHLIGHT_FILL_ID)) map.removeLayer(HIGHLIGHT_FILL_ID);
    if (map.getLayer(HIGHLIGHT_LINE_ID)) map.removeLayer(HIGHLIGHT_LINE_ID);
    if (map.getSource(HIGHLIGHT_SOURCE_ID)) map.removeSource(HIGHLIGHT_SOURCE_ID);
  }, [map]);

  // Remove a single parcel from the analysis results
  const removeParcel = useCallback((parcelId: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent row click from triggering
    
    if (!buildableResults) return;
    
    const updatedParcels = buildableResults.parcels.filter(p => p.id !== parcelId);
    
    if (updatedParcels.length === 0) {
      // If no parcels left, clear the analysis
      clearAnalysis();
      toast.info('All parcels removed. Analysis cleared.');
      return;
    }
    
    // Recalculate totals
    const totalAcres = updatedParcels.reduce((sum, p) => sum + p.acres, 0);
    const totalBuildableAcres = updatedParcels.reduce((sum, p) => sum + p.buildable_acres, 0);
    const avgBuildablePercentage = totalBuildableAcres / totalAcres * 100;
    
    setBuildableResults({
      ...buildableResults,
      parcels: updatedParcels,
      total_parcels: updatedParcels.length,
      total_acres: totalAcres,
      total_buildable_acres: totalBuildableAcres,
      average_buildable_percentage: avgBuildablePercentage
    });
    
    // Clear highlight if removed parcel was selected
    if (selectedParcelId === parcelId) {
      setSelectedParcelId(null);
      clearHighlight();
    }
    
    // Update map display - remove the parcel from displayed parcels
    if (map && map.getSource(SELECTED_PARCELS_SOURCE_ID)) {
      const remainingFeatures = updatedParcels.map(p => ({
        type: 'Feature' as const,
        id: p.id,
        geometry: p.geometry,
        properties: p.properties
      }));
      const src = map.getSource(SELECTED_PARCELS_SOURCE_ID) as any;
      if (src && typeof src.setData === 'function') {
        src.setData({ type: 'FeatureCollection', features: remainingFeatures });
      }
    }
  }, [buildableResults, selectedParcelId, clearAnalysis, clearHighlight, map]);

  const removeAllPopups = useCallback(() => {
    try { activePopupRef.current?.remove?.(); } catch {}
    activePopupRef.current = null;
    try {
      const nodes = document.querySelectorAll('.mapboxgl-popup');
      nodes.forEach(n => n.remove());
    } catch {}
  }, []);

  // Handlers for parcel search layer interactions
  const handleMouseEnter = useCallback(() => {
    if (!map) return;
    try {
      if (isDrawingRef.current) return;
      (map.getCanvas() as HTMLCanvasElement).style.cursor = isFetchingParcel ? "wait" : "pointer";
    } catch {}
  }, [map, isFetchingParcel]);

  const handleMouseLeave = useCallback(() => {
    if (!map) return;
    try {
      if (isDrawingRef.current) return;
      (map.getCanvas() as HTMLCanvasElement).style.cursor = isFetchingParcel ? "wait" : "";
    } catch {}
  }, [map, isFetchingParcel]);

  const handleParcelMouseMove = useCallback(() => {
    // Spider hover overlay removed
    return;
  }, [map]);

  const handleParcelSearchClick = useCallback(async (e: any) => {
    if (!map) return;
    if (isDrawingRef.current) return; // Ignore parcel clicks while drawing
    // Additional safeguard: check if we're in drawing mode or analysis mode
    if (isDrawingMode || isAnalyzingBuildable) return;
    const now = Date.now();
    if (isHandlingClickRef.current || (now - lastRequestTimeRef.current) < 600) return; // guard against duplicate layer click events / double fires
    lastRequestTimeRef.current = now;
    isHandlingClickRef.current = true;
    const feature = e?.features?.[0];
    if (!feature) return;

    try {
      // Remove any existing popups (from anywhere)
      removeAllPopups();
      // Clear previous highlight
      clearHighlight();

      // Use GeoJSON feature data for popup - no extra API call to save ReportAll parcel credits
      // Full parcel details + accurate geometry are fetched when "Add to Project" is clicked
      const normalizedFeature = {
        type: feature.type || 'Feature',
        id: feature.id,
        geometry: feature.geometry,
        properties: feature.properties || {}
      } as any;
      // Popup arrow indicates location; highlight can be added in Add to Project flow if needed.
      activePopupRef.current = new ParcelPopup({
        feature: normalizedFeature,
        lngLat: e.lngLat,
        map: map as any,
        locked: parcelDetailLocked,
        onUnlock: () => navigate('/layer-packs'),
      });
      try {
        activePopupRef.current.on('close', () => {
          activePopupRef.current = null;
        });
      } catch {}
    } finally {
      setIsFetchingParcel(false);
      // release click guard shortly after to swallow a second layer event
      setTimeout(() => { isHandlingClickRef.current = false; }, 0);
    }
  }, [map]);

  // Keep a ref in sync with drawing mode to avoid stale closures in handlers
  useEffect(() => {
    isDrawingRef.current = isDrawingMode;
  }, [isDrawingMode]);

  // Stable handler wrappers to ensure add/remove use the same function identity
  const handleParcelSearchClickRef = useRef<any>(null);
  const handleMouseEnterRef = useRef<any>(null);
  const handleMouseLeaveRef = useRef<any>(null);
  const handleParcelMouseMoveRef = useRef<any>(null);

  useEffect(() => {
    handleParcelSearchClickRef.current = handleParcelSearchClick;
  }, [handleParcelSearchClick]);
  useEffect(() => {
    handleMouseEnterRef.current = handleMouseEnter;
  }, [handleMouseEnter]);
  useEffect(() => {
    handleMouseLeaveRef.current = handleMouseLeave;
  }, [handleMouseLeave]);
  useEffect(() => {
    handleParcelMouseMoveRef.current = handleParcelMouseMove;
  }, [handleParcelMouseMove]);

  const layerHandlerWrappersRef = useRef({
    click: (e: any) => handleParcelSearchClickRef.current?.(e),
    mouseenter: (e: any) => handleMouseEnterRef.current?.(e),
    mouseleave: (e: any) => handleMouseLeaveRef.current?.(e),
    mousemove: (e: any) => handleParcelMouseMoveRef.current?.(e)
  });

  // Removed quick presets feature

  const resetAll = () => {
    setMinAcres("");
    setMaxAcres("");
    if (enableTx && onToggleTransmission) onToggleTransmission(false);
    setEnableTx(false);
    setTxBufferMiles("");
    setTxKvIdxRange([0, VOLTAGE_LEVELS_KV.length - 1]);
    if (enableSs && onToggleSubstation) onToggleSubstation(false);
    setEnableSs(false);
    setSsBufferMiles("");
    setSsKvIdxRange([0, VOLTAGE_LEVELS_KV.length - 1]);
    if (enableHc && onToggleDistribution) onToggleDistribution(false);
    setEnableHc(false);
    setMinHostingCapacity("");
    setMaxHostingCapacity("");
    setHcBufferMiles("");
    setHasAppliedFilters(false);
    setFilteredParcelCount(0);
    setGeoJsonResults(null);
    setFilterSummary(null);
    const sourceId = "epsa-parcel-search";
    if (map && map.getSource(sourceId)) {
      map.off("click", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.click as any);
      map.off("click", "epsa-parcel-search-line", layerHandlerWrappersRef.current.click as any);
      map.off("mouseenter", "epsa-parcel-search-fill", handleMouseEnter as any);
      map.off("mouseleave", "epsa-parcel-search-fill", handleMouseLeave as any);
      map.off("mouseenter", "epsa-parcel-search-line", handleMouseEnter as any);
      map.off("mouseleave", "epsa-parcel-search-line", handleMouseLeave as any);
      map.off("mousemove", "epsa-parcel-search-fill", handleParcelMouseMove as any);
      map.off("mousemove", "epsa-parcel-search-line", handleParcelMouseMove as any);
      if (map.getLayer("epsa-parcel-search-fill")) map.removeLayer("epsa-parcel-search-fill");
      if (map.getLayer("epsa-parcel-search-line")) map.removeLayer("epsa-parcel-search-line");
      if (map.getLayer("epsa-parcel-search-label")) map.removeLayer("epsa-parcel-search-label");
      map.removeSource(sourceId);
    }
  };

  // When panel closes, remove parcel search layers/source and reset state
  useEffect(() => {
    if (!open) {
      onFiltersLoadingChange?.(false);
      const sourceId = "epsa-parcel-search";
      if (map) {
        // Detach interactions first
        map.off("click", "epsa-parcel-search-fill", handleParcelSearchClick as any);
        map.off("click", "epsa-parcel-search-line", handleParcelSearchClick as any);
        map.off("mouseenter", "epsa-parcel-search-fill", handleMouseEnter as any);
        map.off("mouseleave", "epsa-parcel-search-fill", handleMouseLeave as any);
        map.off("mouseenter", "epsa-parcel-search-line", handleMouseEnter as any);
        map.off("mouseleave", "epsa-parcel-search-line", handleMouseLeave as any);
        map.off("mousemove", "epsa-parcel-search-fill", handleParcelMouseMove as any);
        map.off("mousemove", "epsa-parcel-search-line", handleParcelMouseMove as any);

        if (map.getLayer("epsa-parcel-search-fill")) {
          map.removeLayer("epsa-parcel-search-fill");
        }
        if (map.getLayer("epsa-parcel-search-line")) {
          map.removeLayer("epsa-parcel-search-line");
        }
        if (map.getLayer("epsa-parcel-search-label")) {
          map.removeLayer("epsa-parcel-search-label");
        }
        if (map.getSource(sourceId)) {
          map.removeSource(sourceId);
        }
        // Spider overlay was removed; no-op
        // Remove county layer
        clearCountyLayer();
        // Remove selected parcels layer
        clearSelectedParcels();
        // Cleanup drawing
        cleanupDraw();
      }
      // Remove popup and highlight on close
      try { activePopupRef.current?.remove?.(); } catch {}
      activePopupRef.current = null;
      clearHighlight();
      resetAll();
      setGeoJsonResults(null);
      setCountyBoundary(null);
      // Reset drawing state
      setIsDrawingMode(false);
      setBuildableResults(null);
      setShowResultsDialog(false);
      setSelectedParcelId(null);
      // Reset analysis state
      isAnalyzingRef.current = false;
      setIsAnalyzingBuildable(false);
      setHasAppliedFilters(false);
      setFilteredParcelCount(0);
    }
  }, [open, clearCountyLayer, clearSelectedParcels, cleanupDraw]);

  const sourceId = "epsa-parcel-search";

  const addOrUpdateParcelSource = useCallback((features: ParcelFeature[]) => {
    if (!map) return;
    const fc = { type: "FeatureCollection" as const, features };
    const src = map.getSource(sourceId) as any;
    if (src && typeof src.setData === "function") {
      src.setData(fc);
      return;
    }
    if (map.getSource(sourceId)) return;
    map.addSource(sourceId, {
      type: "geojson",
      data: fc,
      promoteId: "objectid",
    } as any);
    map.addLayer({
      id: "epsa-parcel-search-fill",
      type: "fill",
      source: sourceId,
      paint: { "fill-color": "transparent", "fill-opacity": 0.3 },
    } as any);
    map.addLayer({
      id: "epsa-parcel-search-line",
      type: "line",
      source: sourceId,
      paint: { "line-color": "#FF8C00", "line-width": 3 },
    } as any);
    map.addLayer({
      id: "epsa-parcel-search-label",
      type: "symbol",
      source: sourceId,
      minzoom: 13,
      layout: {
        "text-field": [
          "concat",
          "Parcel ",
          ["to-string", ["get", "objectid"]],
          "\n",
          ["concat", ["to-string", ["round", ["get", "acres"]]], " acres"],
        ],
        "text-font": ["Open Sans Regular", "Arial Unicode MS Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 16, 10, 17, 12],
        "text-allow-overlap": false,
        "text-ignore-placement": false,
      },
      paint: {
        "text-color": "#ebd834",
        "text-halo-color": "#0f0f0f",
        "text-halo-width": 2,
        "text-halo-blur": 0.5,
      },
    } as any);
    map.off("click", "epsa-parcel-search-fill", handleParcelSearchClick as any);
    map.off("click", "epsa-parcel-search-line", handleParcelSearchClick as any);
    map.off("mouseenter", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseenter as any);
    map.off("mouseleave", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseleave as any);
    map.off("mouseenter", "epsa-parcel-search-line", layerHandlerWrappersRef.current.mouseenter as any);
    map.off("mouseleave", "epsa-parcel-search-line", layerHandlerWrappersRef.current.mouseleave as any);
    if (!isDrawingMode) {
      map.on("click", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.click as any);
      map.on("mouseenter", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseenter as any);
      map.on("mouseleave", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mouseleave as any);
      map.on("mousemove", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.mousemove as any);
    }
  }, [map, isDrawingMode]);

  const enabledFilterKeys = useMemo(
    () => [
      "acreage",
      ...(enableTx ? ["transmission"] : []),
      ...(enableSs ? ["substation"] : []),
      ...(enableHc ? ["hosting_capacity"] : []),
    ],
    [enableTx, enableSs, enableHc]
  );

  const applyFilterSummary = useCallback((filter_summary: FilterRunSummary, isAuditComplete = false) => {
    setFilterSummary((prevSummary) => {
      if (
        prevSummary &&
        !isAuditComplete &&
        filter_summary.steps.length < prevSummary.steps.length
      ) {
        return prevSummary;
      }
      return filter_summary;
    });

    const authoritativeFinal =
      jobResultCountRef.current ??
      (isAuditComplete ? filter_summary.finalCount : undefined);

    const mapStep = (step: FilterRunSummary["steps"][number]) => ({
      key: step.key,
      name: step.label,
      before: step.beforeCount,
      after: step.afterCount,
      removed: step.removedCount,
      status: step.status,
    });

    setLoaderFilterCounts((prev) => {
      const incoming = filter_summary.steps.map(mapStep);
      if (prev && !isAuditComplete && incoming.length < prev.steps.length) {
        return prev;
      }

      const mergedByKey = new Map(prev?.steps.map((s) => [s.key, s]) ?? []);
      for (const step of incoming) {
        mergedByKey.set(step.key, step);
      }
      const stageOrder = ["acreage", "transmission", "substation", "hosting_capacity"];
      const mergedSteps = stageOrder
        .filter((key) => mergedByKey.has(key))
        .map((key) => mergedByKey.get(key)!);

      return {
        initial: filter_summary.initialCount,
        steps: mergedSteps,
        final: authoritativeFinal ?? filter_summary.finalCount,
      };
    });

    if (isAuditComplete) {
      setAuditComplete(true);
      auditCompleteRef.current = true;
    }
  }, []);

  const finalizeAuditFromResult = useCallback((totalCount: number) => {
    const stageOrder = ["acreage", "transmission", "substation", "hosting_capacity"];
    const labels: Record<string, string> = {
      acreage: "Acreage",
      transmission: "Transmission",
      substation: "Substations",
      hosting_capacity: "Hosting Capacity",
    };

    setLoaderFilterCounts((prev) => {
      if (!prev) return prev;
      const byKey = new Map(prev.steps.map((s) => [s.key, s]));
      const missing = enabledFilterKeys.filter((k) => !byKey.has(k));
      if (missing.length === 0) {
        return { ...prev, final: totalCount };
      }

      for (const key of missing) {
        let before = prev.initial;
        const keyIdx = stageOrder.indexOf(key);
        for (let i = keyIdx - 1; i >= 0; i--) {
          const prior = byKey.get(stageOrder[i]);
          if (prior) {
            before = prior.after;
            break;
          }
        }
        const isLastEnabled = key === enabledFilterKeys[enabledFilterKeys.length - 1];
        const after = isLastEnabled ? totalCount : before;
        byKey.set(key, {
          key,
          name: labels[key] ?? key,
          before,
          after,
          removed: Math.max(0, before - after),
          status: "applied",
        });
      }

      const mergedSteps = stageOrder
        .filter((k) => byKey.has(k))
        .map((k) => byKey.get(k)!);

      return { ...prev, steps: mergedSteps, final: totalCount };
    });

    setFilterSummary((prev) => (prev ? { ...prev, finalCount: totalCount } : prev));
    setAuditComplete(true);
    auditCompleteRef.current = true;
  }, [enabledFilterKeys]);

  const auditStepsComplete = useMemo(() => {
    if (!loaderFilterCounts?.steps?.length) return false;
    const keys = new Set(loaderFilterCounts.steps.map((s) => s.key));
    return enabledFilterKeys.every((k) => keys.has(k));
  }, [loaderFilterCounts?.steps, enabledFilterKeys]);

  const displayFilterSummary = useMemo((): FilterRunSummary | null => {
    if (!filterSummary) return null;
    if (jobResultCount != null) {
      return { ...filterSummary, finalCount: jobResultCount };
    }
    if (auditStepsComplete || auditComplete) return filterSummary;
    let interimFinal = filterSummary.initialCount;
    for (const step of filterSummary.steps) {
      if (enabledFilterKeys.includes(step.key)) {
        interimFinal = step.afterCount;
      }
    }
    return { ...filterSummary, finalCount: interimFinal };
  }, [filterSummary, jobResultCount, auditStepsComplete, auditComplete, enabledFilterKeys]);

  // Core execution logic (shared between onApply and retry)
  const executeParcelSearch = useCallback(async (boundary: Record<string, unknown>, filters: any) => {
    parcelSearchAbortRef.current?.abort();
    const runId = ++parcelSearchRunIdRef.current;
    const controller = new AbortController();
    parcelSearchAbortRef.current = controller;

    const isStale = () =>
      runId !== parcelSearchRunIdRef.current || controller.signal.aborted;

    // Clean up existing layers/sources
    if (map && map.getSource(sourceId)) {
      map.off("click", "epsa-parcel-search-fill", layerHandlerWrappersRef.current.click as any);
      map.off("click", "epsa-parcel-search-line", layerHandlerWrappersRef.current.click as any);
      map.off("mouseenter", "epsa-parcel-search-fill", handleMouseEnter as any);
      map.off("mouseleave", "epsa-parcel-search-fill", handleMouseLeave as any);
      map.off("mouseenter", "epsa-parcel-search-line", handleMouseEnter as any);
      map.off("mouseleave", "epsa-parcel-search-line", handleMouseLeave as any);
      map.off("mousemove", "epsa-parcel-search-fill", handleParcelMouseMove as any);
      map.off("mousemove", "epsa-parcel-search-line", handleParcelMouseMove as any);
      if (map.getLayer("epsa-parcel-search-fill")) map.removeLayer("epsa-parcel-search-fill");
      if (map.getLayer("epsa-parcel-search-line")) map.removeLayer("epsa-parcel-search-line");
      if (map.getLayer("epsa-parcel-search-label")) map.removeLayer("epsa-parcel-search-label");
      map.removeSource(sourceId);
    }

    accumulatedParcelFeaturesRef.current = [];
    setLoadingProgress(0);
    setIsBatchLoading(false);

    let totalToFetch = 0;
    let receivedMetadata = false;

    const { job_id: jobId } = await createParcelSearchJob(
      boundary,
      filters,
      selectedState,
      selectedCounty,
      controller.signal
    );

    try {
      await streamParcelSearchBatches(
      jobId,
      {
        onMetadata: ({ total_count }) => {
          if (isStale()) return;
          receivedMetadata = true;
          onFiltersLoadingChange?.(false);
          totalToFetch = Math.min(Number(total_count), MAX_TOTAL_RESULTS);
          jobResultCountRef.current = Number(total_count);
          setJobResultCount(Number(total_count));
          if (totalToFetch > 0) setIsBatchLoading(true);

          // Do not apply filter_summary from metadata — it is often stale (filter
          // finishes before audit). Audit SSE events own the funnel step state.
        },
        onAuditStep: ({ filter_summary }) => {
          if (isStale() || !filter_summary) return;
          applyFilterSummary(filter_summary, false);
        },
        onAuditComplete: (filter_summary) => {
          if (isStale()) return;
          applyFilterSummary(filter_summary, true);
        },
        onBatch: ({ features, batch_count }) => {
          if (isStale()) return;
          const batch = features as ParcelFeature[];
          accumulatedParcelFeaturesRef.current.push(...batch);
          const accumulated = accumulatedParcelFeaturesRef.current;
          setFilteredParcelCount(accumulated.length);

          if (totalToFetch > 0) {
            const pct = Math.min(100, Math.round((accumulated.length / totalToFetch) * 100));
            setLoadingProgress(pct);
            executionProgress.updateStepProgress("fetch", pct, `Fetched ${accumulated.length} of ~${totalToFetch} parcels`);
          } else {
            executionProgress.updateStepProgress("fetch", 50, `Fetched ${accumulated.length} parcels`);
          }

          if (!receivedMetadata) {
            onFiltersLoadingChange?.(false);
          }

          if (accumulated.length >= MAX_TOTAL_RESULTS || batch_count < BATCH_SIZE) {
            setIsBatchLoading(false);
            setLoadingProgress(100);
            setTimeout(() => setLoadingProgress(0), 500);
          }
        },
        onComplete: (total_count) => {
          if (isStale()) return;
          const total = Number(total_count);
          jobResultCountRef.current = total;
          setJobResultCount(total);
          if (!auditCompleteRef.current) {
            finalizeAuditFromResult(total);
          }
          setIsBatchLoading(false);
          setLoadingProgress(100);
          setTimeout(() => setLoadingProgress(0), 500);
        },
        onError: (message) => {
          throw new Error(message);
        },
      },
      controller.signal
    );
    } catch (err) {
      if (isAbortOrCancelError(err) || isStale()) return [];
      throw err;
    }

    if (isStale()) return [];
    return accumulatedParcelFeaturesRef.current;
  }, [map, onFiltersLoadingChange, executionProgress, cancelParcelSearch, selectedState, selectedCounty, applyFilterSummary, finalizeAuditFromResult]);

  const onApply = async () => {
    // Step 1: Validate filters
    setIsApplying(true);
    setShowFlowLoader(true);
    setAuditComplete(false);
    setJobResultCount(undefined);
    jobResultCountRef.current = undefined;
    auditCompleteRef.current = false;
    executionProgress.reset();
    executionProgress.start();
    onFiltersLoadingChange?.(true);
    
    if (!countyBoundary) {
      toast.info("Zoom to a county first (use Jump to county and click Go), then apply filters.");
      executionProgress.failStep("validate", new Error("No county selected. Please zoom to a county first."));
      setIsApplying(false);
      onFiltersLoadingChange?.(false);
      return;
    }
    
    executionProgress.completeStep("validate", "Filters validated");

    // Step 2: Build query payload
    const filters = {
      minAcres: minAcres ? Number(minAcres) : undefined,
      maxAcres: maxAcres ? Number(maxAcres) : undefined,
      txEnabled: enableTx,
      txBuf: enableTx && txBufferMiles ? Number(txBufferMiles) : undefined,
      txMinKv: enableTx ? VOLTAGE_LEVELS_KV[txKvIdxRange[0]] : undefined,
      txMaxKv: enableTx ? VOLTAGE_LEVELS_KV[txKvIdxRange[1]] : undefined,
      ssEnabled: enableSs,
      ssBuf: enableSs && ssBufferMiles ? Number(ssBufferMiles) : undefined,
      ssMinKv: enableSs ? VOLTAGE_LEVELS_KV[ssKvIdxRange[0]] : undefined,
      ssMaxKv: enableSs ? VOLTAGE_LEVELS_KV[ssKvIdxRange[1]] : undefined,
      hcEnabled: enableHc,
      hcBuf: enableHc && hcBufferMiles ? Number(hcBufferMiles) : undefined,
      hcMinKw: enableHc && minHostingCapacity ? Number(minHostingCapacity) : undefined,
      hcMaxKw: enableHc && maxHostingCapacity ? Number(maxHostingCapacity) : undefined,
    };
    const boundary = countyBoundary as unknown as Record<string, unknown>;
    
    // Store params for retry
    lastApplyParamsRef.current = { countyBoundary, filters };
    
    executionProgress.completeStep("build", "Query built with filters");

    try {
      // Step 3: Request parcels from API
      const features = await executeParcelSearch(boundary, filters);
      executionProgress.completeStep("fetch", `Retrieved ${features.length} parcels`);

      // Step 4: Process results
      executionProgress.addLog("Processing and ranking results...", "info");
      await new Promise(resolve => setTimeout(resolve, 100)); // Small delay for visual feedback
      executionProgress.completeStep("process", `Processed ${features.length} parcels`);

      // Step 5: Render map
      executionProgress.addLog("Updating map layers...", "info");
      addOrUpdateParcelSource(features);
      
      const total = features.length;
      setGeoJsonResults({ type: "FeatureCollection", features });
      setHasAppliedFilters(true);
      setFilteredParcelCount(total);
      
      executionProgress.completeStep("render", `Rendered ${total} parcels on map`);
      
      toast.success(`Loaded ${total} parcel(s)`);
      if (total >= MAX_TOTAL_RESULTS) {
        toast.warning("Result limit reached (5,000 parcels). Consider narrowing your filters or zooming to a smaller area.");
      }
    } catch (err) {
      console.error("Parcel search failed:", err);
      const error = err instanceof Error ? err : new Error("Parcel search failed");
      
      // Determine which step failed based on current state
      const currentStep = executionProgress.steps.find(s => s.status === "running");
      if (currentStep) {
        executionProgress.failStep(currentStep.id, error);
      } else {
        executionProgress.failStep("fetch", error);
      }
      
      toast.error(error.message);
      setLoadingProgress(0);
      setIsBatchLoading(false);
    } finally {
      setIsApplying(false);
      onFiltersLoadingChange?.(false);
    }
  };

  // Retry handler for the flow loader - triggers onApply again
  const handleRetry = () => {
    if (!lastApplyParamsRef.current) return;
    onApply();
  };

  if (!open) return null;

  return (
    <>
    <div className="fixed top-12 left-0 h-[calc(100vh-3rem)] w-[380px] bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-r rounded-lg shadow-lg z-40 flex flex-col">
      <div className="p-4 border-b bg-background/80 flex-shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Find Parcels</h2>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={onClose}
          >
            ✕
          </Button>
        </div>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto">
        {filterAvailabilityError && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm space-y-2">
            <p>Could not load filter availability for this county. Filter toggles may be incomplete until you retry.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={filterAvailabilityLoading}
              onClick={() => void refetchFilterAvailability()}
            >
              {filterAvailabilityLoading ? 'Retrying...' : 'Retry'}
            </Button>
          </div>
        )}
        <div className="space-y-2">
          <Label className="text-sm">Jump to county</Label>
          <div className="flex gap-2 min-w-0">
            <Combobox
              options={US_STATES}
              value={selectedState}
              onValueChange={(v) => { setSelectedState(v); setSelectedCounty(""); }}
              placeholder="State"
              className="w-35 shrink-0"
              searchPlaceholder="Search states..."
              emptyMessage="No state found."
            />

            <Combobox
              options={countyOptions.map(c => ({ value: c, label: c }))}
              value={selectedCounty}
              onValueChange={(v) => setSelectedCounty(v)}
              disabled={!selectedState || countyOptions.length === 0}
              placeholder="County"
              className="flex-1 min-w-0"
              searchPlaceholder="Search counties..."
              emptyMessage="No county found."
            />

            <Button 
              onClick={zoomToSelectedCounty} 
              disabled={!selectedState || !selectedCounty || isZoomingToCounty}
              className="shrink-0"
            >
              {isZoomingToCounty ? (
                <>
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                </>
              ) : (
                'Go'
              )}
            </Button>
          </div>
          <div className="text-[10px] text-muted-foreground">Use the selectors to quickly zoom to a county.</div>
        </div>

        <div className="space-y-2">
          <Label className="text-sm">Acreage</Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                type="number"
                placeholder="Min acres"
                min={0}
                step="0.1"
                value={minAcres}
                onChange={(e) => setMinAcres(e.target.value)}
                className="pr-10"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                ac
              </span>
            </div>
            <div className="relative flex-1">
              <Input
                type="number"
                placeholder="Max acres"
                min={0}
                step="0.1"
                value={maxAcres}
                onChange={(e) => setMaxAcres(e.target.value)}
                className="pr-10"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                ac
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label className={`text-sm ${!filterAvailability?.available.transmission ? 'text-muted-foreground' : ''}`}>
              Near transmission lines
              {filterAvailability && !filterAvailability.available.transmission && (
                <span className="ml-1 text-[10px] text-amber-500" title={filterAvailability.metadata.transmission?.notes || 'Not available for this county'}>
                  (N/A)
                </span>
              )}
            </Label>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Off</span>
              <Switch
                checked={enableTx}
                disabled={filterAvailability?.available.transmission === false}
                onCheckedChange={(checked) => {
                  setEnableTx(checked);
                  if (onToggleTransmission) {
                    onToggleTransmission(checked);
                  }
                }}
              />
              <span>On</span>
            </div>
          </div>
          {filterAvailability && !filterAvailability.available.transmission && (
            <p className="text-[10px] text-amber-500">
              {filterAvailability.metadata.transmission?.notes || 'No transmission line data in EPSA for this county'}
            </p>
          )}
          <div className={`flex flex-col gap-3 ${filterAvailability && !filterAvailability.available.transmission ? 'opacity-50' : ''}`}>
            <div className="relative">
              <Input
                type="number"
                placeholder="Buffer (miles)"
                min={0}
                step="0.1"
                value={txBufferMiles}
                onChange={(e) => setTxBufferMiles(e.target.value)}
                disabled={!enableTx || filterAvailability?.available.transmission === false}
                className="pr-8"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                mi
              </span>
            </div>
            <div className="space-y-1 opacity-100">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{`Min: ${VOLTAGE_LEVELS_KV[txKvIdxRange[0]]} kV`}</span>
                <span>{`Max: ${VOLTAGE_LEVELS_KV[txKvIdxRange[1]]} kV`}</span>
              </div>
              <Slider
                value={txKvIdxRange as unknown as number[]}
                min={0}
                max={VOLTAGE_LEVELS_KV.length - 1}
                onValueChange={(vals) =>
                  setTxKvIdxRange([vals[0] as number, vals[1] as number])
                }
                disabled={!enableTx || filterAvailability?.available.transmission === false}
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                {VOLTAGE_LEVELS_KV.map((kv) => (
                  <span key={kv}>{kv}</span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label className={`text-sm ${!filterAvailability?.available.substation ? 'text-muted-foreground' : ''}`}>
              Near substations
              {filterAvailability && !filterAvailability.available.substation && (
                <span className="ml-1 text-[10px] text-amber-500" title={filterAvailability.metadata.substation?.notes || 'Not available for this county'}>
                  (N/A)
                </span>
              )}
            </Label>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Off</span>
              <Switch
                checked={enableSs}
                disabled={filterAvailability?.available.substation === false}
                onCheckedChange={(checked) => {
                  setEnableSs(checked);
                  if (onToggleSubstation) {
                    onToggleSubstation(checked);
                  }
                }}
              />
              <span>On</span>
            </div>
          </div>
          {filterAvailability && !filterAvailability.available.substation && (
            <p className="text-[10px] text-amber-500">
              {filterAvailability.metadata.substation?.notes || 'No substation data in EPSA for this county'}
            </p>
          )}
          <div className={`flex flex-col gap-3 ${filterAvailability && !filterAvailability.available.substation ? 'opacity-50' : ''}`}>
            <div className="relative">
              <Input
                type="number"
                placeholder="Buffer (miles)"
                min={0}
                step="0.1"
                value={ssBufferMiles}
                onChange={(e) => setSsBufferMiles(e.target.value)}
                disabled={!enableSs || filterAvailability?.available.substation === false}
                className="pr-8"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                mi
              </span>
            </div>
            <div className="space-y-1 opacity-100">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{`Min: ${VOLTAGE_LEVELS_KV[ssKvIdxRange[0]]} kV`}</span>
                <span>{`Max: ${VOLTAGE_LEVELS_KV[ssKvIdxRange[1]]} kV`}</span>
              </div>
              <Slider
                value={ssKvIdxRange as unknown as number[]}
                min={0}
                max={VOLTAGE_LEVELS_KV.length - 1}
                onValueChange={(vals) =>
                  setSsKvIdxRange([vals[0] as number, vals[1] as number])
                }
                disabled={!enableSs || filterAvailability?.available.substation === false}
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                {VOLTAGE_LEVELS_KV.map((kv) => (
                  <span key={kv}>{kv}</span>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label className={`text-sm ${!filterAvailability?.available.hosting_capacity ? 'text-muted-foreground' : ''}`}>
              Hosting Capacity (Distribution Network)
              {filterAvailability && !filterAvailability.available.hosting_capacity && (
                <span className="ml-1 text-[10px] text-amber-500" title={filterAvailability.metadata.hosting_capacity?.notes || 'Not available for this county'}>
                  (N/A)
                </span>
              )}
            </Label>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Off</span>
              <Switch
                checked={enableHc}
                disabled={filterAvailability?.available.hosting_capacity === false}
                onCheckedChange={(checked) => {
                  setEnableHc(checked);
                  if (onToggleDistribution) {
                    onToggleDistribution(checked);
                  }
                }}
              />
              <span>On</span>
            </div>
          </div>
          {filterAvailability && !filterAvailability.available.hosting_capacity && (
            <p className="text-[10px] text-amber-500">
              {filterAvailability.metadata.hosting_capacity?.notes || 'No distribution line data in EPSA for this county'}
            </p>
          )}
          <div className={`flex flex-col gap-3 ${filterAvailability && !filterAvailability.available.hosting_capacity ? 'opacity-50' : ''}`}>
            <div className="relative">
              <Input
                type="number"
                placeholder="Buffer (miles)"
                min={0}
                step="0.1"
                value={hcBufferMiles}
                onChange={(e) => setHcBufferMiles(e.target.value)}
                disabled={!enableHc || filterAvailability?.available.hosting_capacity === false}
                className="pr-8"
              />
              <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                mi
              </span>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  type="number"
                  placeholder="Min kW"
                  min={0}
                  step="1"
                  value={minHostingCapacity}
                  onChange={(e) => setMinHostingCapacity(e.target.value)}
                  disabled={!enableHc || filterAvailability?.available.hosting_capacity === false}
                  className="pr-10"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  kW
                </span>
              </div>
              <div className="relative flex-1">
                <Input
                  type="number"
                  placeholder="Max kW"
                  min={0}
                  step="1"
                  value={maxHostingCapacity}
                  onChange={(e) => setMaxHostingCapacity(e.target.value)}
                  disabled={!enableHc || filterAvailability?.available.hosting_capacity === false}
                  className="pr-10"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  kW
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-between">
          <Button variant="ghost" onClick={resetAll} disabled={isFetchingParcel || isApplying}>
            Reset
          </Button>
          <Button onClick={onApply} disabled={isApplying || isFetchingParcel}>
            {isFetchingParcel ? 'Loading…' : 'Apply Filters'}
          </Button>
        </div>

        {/* Inline progress indicator for batch loading (shown in addition to flow loader) */}
        {(loadingProgress > 0 || isBatchLoading) && !showFlowLoader && (
          <div className="space-y-1">
            <Progress value={loadingProgress} className="h-1.5" />
            <p className="text-[10px] text-muted-foreground">
              {loadingProgress < 100
                ? `Loading results: ${loadingProgress}%`
                : "Finishing…"}
            </p>
          </div>
        )}

        <div className="space-y-2">
          <Label className="text-sm">Buildable Area Analysis</Label>
          <div className="flex gap-2">
            <Button 
              variant="default"
              onClick={() => {
                if (!hasAppliedFilters || !map?.getLayer?.('epsa-parcel-search-fill')) {
                  toast.info('Apply filters first to load parcels');
                  return;
                }
                
                // If there are previous results, clear everything first
                if (buildableResults) {
                  try {
                    clearSelectedParcels();
                    clearHighlight(); // Clear any highlighted parcel from table row clicks
                    cleanupDraw();
                    setBuildableResults(null);
                    setSelectedParcelId(null);
                    setShowResultsDialog(false);
                    setIsDrawingMode(false);
                    setIsAnalyzingBuildable(false);
                    isAnalyzingRef.current = false;
                    
                    // Remove any lingering event handlers
                    try {
                      const drawHandler = drawClickBarrierHandlerRef.current;
                      if (drawHandler && map) {
                        (map as any).off('click', drawHandler);
                        (map as any).off('dblclick', drawHandler);
                      }
                      drawClickBarrierHandlerRef.current = null;
                      
                      const analyzeHandler = analyzingClickBarrierHandlerRef.current;
                      if (analyzeHandler && map) {
                        (map as any).off('click', analyzeHandler);
                        (map as any).off('dblclick', analyzeHandler);
                      }
                      analyzingClickBarrierHandlerRef.current = null;
                    } catch (e) {
                      console.warn('Error removing handlers:', e);
                    }
                    
                    toast.info('Previous analysis cleared. Configure new analysis...');
                  } catch (e) {
                    console.warn('Error clearing previous analysis:', e);
                  }
                }
                
                // Open options dialog for new/first analysis
                setShowBuildableOptions(true);
              }}
              disabled={
                !hasAppliedFilters ||
                isApplying ||
                isFetchingParcel ||
                isAnalyzingBuildable ||
                (activeTool !== null && activeTool !== undefined)
              }
              className="flex-1"
              title={buildableResults ? "Clear current analysis and start a new one" : "Start buildable area analysis"}
            >
              { !hasAppliedFilters
                ? 'Apply Filters First'
                : isAnalyzingBuildable
                  ? 'Analyzing...'
                  : (activeTool !== null && activeTool !== undefined)
                    ? 'Other Tool Active'
                    : buildableResults
                      ? 'New Analysis'
                      : 'Get Buildable' }
            </Button>
            {buildableResults && (
              <>
                <Button 
                  variant="outline"
                  onClick={() => setShowResultsDialog(true)}
                  className="flex-1"
                >
                  View Results
                </Button>
                <Button 
                  variant="destructive"
                  size="icon"
                  onClick={clearAnalysis}
                  title="Clear analysis results (keeps your settings)"
                  className="shrink-0"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18"/>
                    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
                    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                  </svg>
                </Button>
              </>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground">
            { !hasAppliedFilters
              ? 'Apply parcel filters and zoom to 10+ to enable analysis'
              : isDrawingMode 
                ? 'Click on the map to draw a polygon around parcels to analyze'
                : (activeTool !== null && activeTool !== undefined)
                  ? 'Close other tools first to enable analysis'
                  : buildableResults
                    ? 'Analysis complete. Click "New Analysis" to analyze another area with same settings, or use trash icon to clear'
                    : geoJsonResults
                      ? `Parcel search: ${geoJsonResults.features.length} parcel(s). Click "Get Buildable" to configure exclusions, then draw a polygon on the map`
                      : 'Click "Get Buildable" to configure exclusions, then draw a polygon on the map' }
          </div>
        </div>
      </div>

      {/* Right-side Results Sidebar (replaces modal) */}
      {showResultsDialog && createPortal(
        <div className="fixed top-12 right-0 h-[calc(100vh-3rem)] w-[420px] bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 border-l rounded-l-lg shadow-lg z-50 flex flex-col">
          <div className="p-4 border-b bg-background/80 flex-shrink-0 flex items-center justify-between">
            <h3 className="text-lg font-semibold">Buildable Area Analysis Results</h3>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={()=>setShowFullTable(true)} title="View full table">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3h18v18H3zM9 9h6v6H9z"/>
                </svg>
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={()=>setShowResultsDialog(false)}>✕</Button>
            </div>
          </div>

          <div className="flex-1 overflow-hidden flex flex-col space-y-4 p-4">
            {!buildableResults && (
              <div className="flex-1 overflow-auto border rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[5%]" />
                      <TableHead>Parcel</TableHead>
                      <TableHead className="text-right">Acres</TableHead>
                      <TableHead className="text-right">Buildable</TableHead>
                      <TableHead className="text-right">%</TableHead>
                      <TableHead className="text-right">Risk Level</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <PaginatedTableSkeleton rows={8} columns={6} />
                  </TableBody>
                </Table>
              </div>
            )}

            {buildableResults && (
              <>
                {/* Summary Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-blue-600 dark:text-blue-400">{buildableResults.total_parcels}</div>
                    <div className="text-xs text-blue-700 dark:text-blue-300">Total Parcels</div>
                  </div>
                  <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-green-600 dark:text-green-400">{buildableResults.total_acres.toFixed(1)}</div>
                    <div className="text-xs text-green-700 dark:text-green-300">Total Acres</div>
                  </div>
                  <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-purple-600 dark:text-purple-400">{buildableResults.total_buildable_acres.toFixed(1)}</div>
                    <div className="text-xs text-purple-700 dark:text-purple-300">Buildable Acres</div>
                  </div>
                  <div className="bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-orange-600 dark:text-orange-400">{buildableResults.average_buildable_percentage.toFixed(1)}%</div>
                    <div className="text-xs text-orange-700 dark:text-orange-300">Avg Buildable %</div>
                  </div>
                </div>

                {/* Solar Capacity Summary Card */}
                {(() => {
                  const totalSolarDC = buildableResults.parcels.reduce((sum, p) => sum + (p.solar_capacity?.mw_dc || 0), 0);
                  const totalSolarAC = buildableResults.parcels.reduce((sum, p) => sum + (p.solar_capacity?.mw_ac || 0), 0);
                  return (
                    <div className="bg-gradient-to-r from-yellow-50 to-amber-50 dark:from-yellow-900/20 dark:to-amber-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-3 text-center">
                      <div className="text-2xl font-bold text-yellow-700 dark:text-yellow-400">
                        {totalSolarDC.toFixed(2)} MWp / {totalSolarAC.toFixed(2)} MWac
                      </div>
                      <div className="text-xs text-yellow-800 dark:text-yellow-300">Total Solar Capacity</div>
                    </div>
                  );
                })()}

                <div className="flex justify-between items-center">
                  <Button onClick={exportResults} variant="outline" size="sm">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                      <polyline points="7,10 12,15 17,10"/>
                      <line x1="12" y1="15" x2="12" y2="3"/>
                    </svg>
                    Export CSV
                  </Button>
                  <Button onClick={()=>setShowFullTable(true)} variant="outline" size="sm">
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2">
                      <path d="M3 3h18v18H3zM9 9h6v6H9z"/>
                    </svg>
                    Full Table
                  </Button>
                </div>

                {/* Compact Table */}
                <div className="flex-1 overflow-auto border rounded-lg">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[5%]"></TableHead>
                        <TableHead className="w-[20%]">Parcel</TableHead>
                        <TableHead className="text-right w-[18%]">Acres</TableHead>
                        <TableHead className="text-right w-[18%]">Buildable</TableHead>
                        <TableHead className="text-right w-[15%]">%</TableHead>
                        <TableHead className="text-right w-[24%]">Risk Level</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {buildableResults.parcels.map((parcel, index) => (
                        <TableRow
                          key={parcel.id}
                          className={`cursor-pointer hover:bg-muted/50 ${selectedParcelId === parcel.id ? 'bg-primary/10' : ''}`}
                          onClick={() => highlightParcel(parcel.id)}
                        >
                          <TableCell className="p-1">
                            <button
                              onClick={(e) => removeParcel(parcel.id, e)}
                              className="p-1 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors"
                              title="Remove parcel from analysis"
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                              </svg>
                            </button>
                          </TableCell>
                          <TableCell className="font-medium">
                            Parcel {index + 1}
                          </TableCell>
                          <TableCell className="text-right text-sm">{parcel.acres.toFixed(1)}</TableCell>
                          <TableCell className="text-right text-sm">{parcel.buildable_acres.toFixed(1)}</TableCell>
                          <TableCell className="text-right">
                            <span className={`font-medium text-sm ${parcel.buildable_percentage >= 80 ? 'text-green-600' : parcel.buildable_percentage >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                              {parcel.buildable_percentage.toFixed(1)}%
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            {(() => {
                              const c = (parcel as any).concerns || {};
                              // Check for risk levels (new naming): Critical, High, Moderate, Low, None
                              const riskLevels = [c.te_species, c.archaeological, c.conservation].filter(v => v && v !== 'None' && v !== 'No Concern');
                              const hasCritical = riskLevels.some(v => v === 'Critical');
                              const hasHigh = riskLevels.some(v => v === 'High');
                              const hasModerate = riskLevels.some(v => v === 'Moderate');
                              const hasLow = riskLevels.some(v => v === 'Low');
                              
                              if (riskLevels.length === 0) {
                                return <span className="text-xs text-muted-foreground flex items-center justify-end gap-1">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-500"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                                  Clear
                                </span>;
                              }
                              
                              // Priority order: Critical > High > Moderate > Low
                              if (hasCritical) {
                                return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/20 text-purple-400 border border-purple-500/30">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                                  Critical
                                </span>;
                              }
                              if (hasHigh) {
                                return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/20 text-red-400 border border-red-500/30">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                  High
                                </span>;
                              }
                              if (hasModerate) {
                                return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-400 border border-amber-500/30">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                                  Moderate
                                </span>;
                              }
                              if (hasLow) {
                                return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                                  <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
                                  Low
                                </span>;
                              }
                              return <span className="text-xs text-muted-foreground">-</span>;
                            })()}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="text-xs text-muted-foreground text-center">Click a row to highlight the parcel on the map</div>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Full Table Modal */}
      <Dialog open={showFullTable} onOpenChange={setShowFullTable}>
        <DialogContent className="!max-w-[80vw] !max-h-[75vh]">
          <DialogHeader>
            <DialogTitle>Full Buildable Area Analysis Results</DialogTitle>
            <DialogDescription>Complete table with all parcel details and analysis data</DialogDescription>
          </DialogHeader>
          
          <div className="flex justify-between items-center mb-4">
            <Button onClick={exportResults} variant="outline" size="sm">
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7,10 12,15 17,10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              Export CSV
            </Button>
            <div className="text-sm text-muted-foreground">
              {buildableResults?.parcels.length || 0} parcels found
            </div>
          </div>

          <div className="overflow-auto border rounded-lg max-h-[50vh]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[40px]"></TableHead>
                  <TableHead>Owner Name</TableHead>
                  <TableHead className="text-right">Total Acres</TableHead>
                  <TableHead className="text-right">Buildable Acres</TableHead>
                  <TableHead className="text-right">Buildable %</TableHead>
                  <TableHead className="text-right">Solar Capacity (MW)</TableHead>
                  <TableHead className="text-right">Hosting Capacity (kW)</TableHead>
                  <TableHead className="text-right">Exclusions (acres)</TableHead>
                  <TableHead className="text-right">Nearest Infrastructure (miles)</TableHead>
                  <TableHead className="text-right">Environmental Risks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {buildableResults?.parcels.map((parcel, _index) => (
                  <TableRow
                    key={parcel.id}
                    className={`cursor-pointer hover:bg-muted/50 ${selectedParcelId === parcel.id ? 'bg-primary/10' : ''}`}
                    onClick={() => {
                      highlightParcel(parcel.id);
                      setShowFullTable(false);
                    }}
                  >
                    <TableCell className="p-2">
                      <button
                        onClick={(e) => removeParcel(parcel.id, e)}
                        className="p-1.5 rounded hover:bg-red-500/20 text-muted-foreground hover:text-red-400 transition-colors"
                        title="Remove parcel from analysis"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                        </svg>
                      </button>
                    </TableCell>
                    <TableCell className="font-medium">{parcel.owner_name || 'Unknown'}</TableCell>
                    <TableCell className="text-right">{parcel.acres.toFixed(2)}</TableCell>
                    <TableCell className="text-right">{parcel.buildable_acres.toFixed(2)}</TableCell>
                    <TableCell className="text-right">
                      <span className={`font-medium ${parcel.buildable_percentage >= 80 ? 'text-green-600' : parcel.buildable_percentage >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                        {parcel.buildable_percentage.toFixed(1)}%
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {parcel.solar_capacity ? (
                        <span className="font-medium">
                          {(parcel.solar_capacity.mw_dc || 0).toFixed(3)} MWp / {(parcel.solar_capacity.mw_ac || 0).toFixed(2)} MWac
                        </span>
                      ) : (
                        <span>0.000 MWp / 0.00 MWac</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right whitespace-pre text-xs text-muted-foreground">
                      {(() => {
                        const props = (parcel as any).properties || {};
                        const hc = props.hosting_capacity_kw;
                        const owner = props.dist_owner_name;
                        if (hc !== null && hc !== undefined) {
                          return (
                            <div className="flex flex-col items-end">
                              <span className="font-medium text-emerald-600">{Number(hc).toFixed(0)} kW</span>
                              {owner && <span className="text-[10px] text-muted-foreground">{owner}</span>}
                            </div>
                          );
                        }
                        return '-';
                      })()}
                    </TableCell>
                    <TableCell className="text-right whitespace-pre text-xs text-muted-foreground">
                      {(() => {
                        const a = parcel.areas_acres || {} as any;
                        const pairs: string[] = [];
                        const push = (label: string, val?: number) => { if (val && val > 0.01) pairs.push(`${label} ${val.toFixed(2)}`); };
                        push('Wetl', a.federalWetlands); push('Flood', a.floodlands); push('Bldg', a.buildings); push('Road', a.roads); push('Trans', a.transmission); push('Tree', a.treeCanopy); push('Slope', a.slope);
                        return pairs.length ? pairs.join('  |  ') : '-';
                      })()}
                    </TableCell>
                    <TableCell className="text-right whitespace-pre text-xs text-muted-foreground">
                      {(() => {
                        const infra = parcel.nearest_infrastructure || {} as any;
                        const pairs: string[] = [];
                        const push = (label: string, val?: number | null) => { 
                          if (val !== null && val !== undefined) pairs.push(`${label} ${val.toFixed(2)}`); 
                        };
                        push('Sub', infra.nearest_substation_miles); 
                        push('Tx', infra.nearest_transmission_miles); 
                        push('Dist', infra.nearest_distribution_miles);
                        return pairs.length ? pairs.join('  |  ') : '-';
                      })()}
                    </TableCell>
                    <TableCell className="text-right">
                      {(() => {
                        const c = (parcel as any).concerns || {};
                        const riskBadges: React.ReactNode[] = [];
                        
                        // Risk badge styling helper
                        const getRiskStyle = (risk: string) => {
                          switch(risk) {
                            case 'Critical': return 'bg-purple-500/20 text-purple-400 border-purple-500/40';
                            case 'High': return 'bg-red-500/20 text-red-400 border-red-500/40';
                            case 'Moderate': return 'bg-amber-500/20 text-amber-400 border-amber-500/40';
                            case 'Low': return 'bg-blue-500/20 text-blue-400 border-blue-500/40';
                            default: return '';
                          }
                        };
                        
                        const formatDistance = (d: number | null | undefined) => {
                          if (d === null || d === undefined) return '';
                          if (d === 0) return ' (on-site)';
                          return ` (${d.toFixed(2)}mi)`;
                        };
                        
                        // T&E Species
                        if (c.te_species && c.te_species !== 'None' && c.te_species !== 'No Concern') {
                          riskBadges.push(
                            <span key="te" className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-medium ${getRiskStyle(c.te_species)}`} title={`T&E Species: ${c.te_species}${formatDistance(c.te_species_distance)} - Critical habitat for threatened/endangered species`}>
                              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2a3 3 0 0 0-3 3v1a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10a7 7 0 0 1-14 0"/><path d="M12 14v8"/></svg>
                              T&E{formatDistance(c.te_species_distance)}
                            </span>
                          );
                        }
                        
                        // Archaeological/Historic
                        if (c.archaeological && c.archaeological !== 'None' && c.archaeological !== 'No Concern') {
                          riskBadges.push(
                            <span key="arch" className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-medium ${getRiskStyle(c.archaeological)}`} title={`Historic/Cultural: ${c.archaeological}${formatDistance(c.archaeological_distance)} - National Register of Historic Places`}>
                              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M12 11V3"/><path d="M3 11 12 3l9 8"/></svg>
                              Hist{formatDistance(c.archaeological_distance)}
                            </span>
                          );
                        }
                        
                        // Conservation Easement
                        if (c.conservation && c.conservation !== 'None' && c.conservation !== 'No Concern') {
                          riskBadges.push(
                            <span key="cons" className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-medium ${getRiskStyle(c.conservation)}`} title={`Conservation Easement: ${c.conservation}${formatDistance(c.conservation_distance)} - Protected land with development restrictions`}>
                              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                              Cons{formatDistance(c.conservation_distance)}
                            </span>
                          );
                        }
                        
                        return riskBadges.length > 0 ? (
                          <div className="flex flex-wrap justify-end gap-1">
                            {riskBadges}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-green-500">
                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                            Clear
                          </span>
                        );
                      })()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Risk Level Legend */}
          <div className="flex flex-wrap items-center justify-center gap-4 mt-3 text-[10px]">
            <span className="text-muted-foreground font-medium">Risk Levels:</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-purple-500/20 text-purple-400 border-purple-500/40">Critical (on-site)</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-red-500/20 text-red-400 border-red-500/40">High (≤0.25mi)</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-amber-500/20 text-amber-400 border-amber-500/40">Moderate (0.25-0.5mi)</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border bg-blue-500/20 text-blue-400 border-blue-500/40">Low (0.5-1mi)</span>
            <span className="inline-flex items-center gap-1 text-green-500">
              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              Clear (&gt;1mi)
            </span>
          </div>

          <div className="text-xs text-muted-foreground text-center mt-2">
            Click a row to highlight the parcel on the map and close this dialog
          </div>
        </DialogContent>
      </Dialog>

      {/* Buildable Options Dialog */}
      <Dialog open={showBuildableOptions} onOpenChange={(v) => {
        setShowBuildableOptions(v);
        if (!v) setIsDrawingMode(false);
      }}>
        <DialogContent className="!max-w-[560px]">
          <DialogHeader>
            <DialogTitle>Buildable Analysis Options</DialogTitle>
            <DialogDescription className="sr-only">Select exclusions, setbacks, and optional slope threshold for buildable area analysis.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {/* Wetlands */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeWetlands} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeWetlands: !!c}))} />
                <span>Wetlands</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.wetlandSetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, wetlandSetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeWetlands} />
                <span>ft</span>
              </div>
            </div>
            {/* Floodlands */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeFloodlands} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeFloodlands: !!c}))} />
                <span>Floodlands</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.floodlandSetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, floodlandSetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeFloodlands} />
                <span>ft</span>
              </div>
            </div>
            {/* Buildings */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeBuildings} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeBuildings: !!c}))} />
                <span>Buildings</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.buildingSetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, buildingSetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeBuildings} />
                <span>ft</span>
              </div>
            </div>
            {/* Roads */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeRoads} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeRoads: !!c}))} />
                <span>Roads</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.roadSetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, roadSetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeRoads} />
                <span>ft</span>
              </div>
            </div>
            {/* Transmission */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeTransmission} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeTransmission: !!c}))} />
                <span>Transmission</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.transmissionSetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, transmissionSetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeTransmission} />
                <span>ft</span>
              </div>
            </div>
            {/* Tree canopy (moved after Transmission) */}
            <div className="flex items-center justify-between gap-3 border rounded-md px-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={buildableOptions.excludeTreeCanopy} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, excludeTreeCanopy: !!c}))} />
                <span>Tree Canopy</span>
              </label>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Setback:</span>
                <Input type="number" className="h-7 w-20" value={buildableOptions.treeCanopySetbackFt} onChange={(e)=>setBuildableOptions((o:any)=>({...o, treeCanopySetbackFt: Number(e.target.value||0)}))} disabled={!buildableOptions.excludeTreeCanopy} />
                <span>ft</span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Checkbox checked={buildableOptions.slopeExclusion?.enabled} onCheckedChange={(c)=>setBuildableOptions((o:any)=>({...o, slopeExclusion: { ...(o.slopeExclusion||{}), enabled: !!c } }))} />
                <span className="text-sm">Exclude steep slopes</span>
                <div className="flex items-center gap-2 ml-auto">
                  <Select
                    value={String(buildableOptions.slopeExclusion?.thresholdPercent ?? 10)}
                    onValueChange={(v)=>setBuildableOptions((o:any)=>({
                      ...o,
                      slopeExclusion: { ...(o.slopeExclusion||{}), thresholdPercent: Number(v) }
                    }))}
                    disabled={!buildableOptions.slopeExclusion?.enabled}
                  >
                    <SelectTrigger className="h-8 w-28">
                      <SelectValue placeholder="Threshold" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="5">&gt; 5%</SelectItem>
                      <SelectItem value="10">&gt; 10%</SelectItem>
                      <SelectItem value="15">&gt; 15%</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">threshold (5, 10 or 15)</span>
                </div>
              </div>
              <div className="text-[11px] text-muted-foreground">If enabled, areas with slope above the threshold will be excluded from buildable area.</div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={()=>setShowBuildableOptions(false)}>Cancel</Button>
              <Button onClick={()=>{ setShowBuildableOptions(false); setIsDrawingMode(true); toast.message('Draw a polygon to analyze buildable areas'); }}>Continue & Draw</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>

    {/* Parcel Count Panel - shows after filters are applied */}
    {hasAppliedFilters && (
      <div className="fixed top-12 left-[385px] z-40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 border rounded-lg shadow-lg min-w-[220px] max-w-[320px]">
        {/* Header with count */}
        <div className="p-3 border-b border-border">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Parcels Found</span>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-bold text-primary">{filteredParcelCount.toLocaleString()}</span>
              {isBatchLoading && (
                <svg className="animate-spin h-4 w-4 text-primary" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
              )}
            </div>
            {loadingProgress > 0 && loadingProgress < 100 && (
              <div className="w-full bg-muted rounded-full h-1.5 mt-1">
                <div 
                  className="bg-primary h-1.5 rounded-full transition-all duration-300" 
                  style={{ width: `${loadingProgress}%` }}
                />
              </div>
            )}
          </div>
        </div>
        
        {/* Filter Audit Flow Chart */}
        {displayFilterSummary && (
          <div className="p-2">
            <FilterAuditFlowChart
              summary={displayFilterSummary}
              collapsed={filterAuditCollapsed}
              onToggleCollapse={() => setFilterAuditCollapsed(!filterAuditCollapsed)}
            />
          </div>
        )}
      </div>
    )}

    {/* Animated Flow Execution Loader with filter visualization */}
    {showFlowLoader && createPortal(
      <FlowExecutionLoader
        isOpen={showFlowLoader}
        steps={executionProgress.steps}
        logs={executionProgress.logs}
        error={executionProgress.error}
        onRetry={handleRetry}
        onClose={() => {
          setShowFlowLoader(false);
          setLoaderFilterCounts(undefined);
          setAuditComplete(false);
          setJobResultCount(undefined);
          jobResultCountRef.current = undefined;
          auditCompleteRef.current = false;
          executionProgress.reset();
        }}
        enabledFilters={[
          { key: "acreage", label: "Acreage", enabled: true },
          { key: "transmission", label: "Transmission", enabled: enableTx },
          { key: "substation", label: "Substations", enabled: enableSs },
          { key: "hosting_capacity", label: "Hosting Capacity", enabled: enableHc },
        ]}
        filterCounts={loaderFilterCounts}
        resultCount={jobResultCount}
      />,
      document.body
    )}
    </>
  );
};

export default ParcelFinderPanel;
