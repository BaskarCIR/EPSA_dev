import mapboxgl from "mapbox-gl";
import { buffer as turfBuffer, centroid as turfCentroid, pointToLineDistance } from "@turf/turf";
import type { Feature, FeatureCollection, Geometry, Point } from "geojson";

import { fetchGeoserver, GEOSERVER_BASE_URL, mapTransformRequest } from "@/lib/geoserver";
import {
  fetchAdjoiningParcels,
  fetchTopoMaps,
  type TopoMaps,
  type AdjoiningParcels,
  fetchBoundary,
  fetchReportFile,
  fetchScopedFile,
  type FigureMap,
  type FileScope,
  type LegendItem,
  type LegendKind,
  type MapLayer,
} from "@/services/reportBuilder";
import {
  arcgisQueryUrl,
  arcgisRasterTiles,
  loadBasemapStyle,
  epsaLayerSpec,
  featureBounds,
  geometryKinds,
  kmzFolderFeatures,
  kmzToGeoJSON,
  mapWidthMetres,
  EPSA_FEATURE_LAYERS,
  withContext,
  NLCD_CLASSES,
  rasterLayer,
  sourceId,
  vectorLayers,
} from "./mapLayers";
import { fillVariables } from "./variables";
import { CDL_CLASSES, cdlImageUrl, cdlTiles, cdlYear } from "./cdl";
import { imageryForYear } from "./historicalImagery";
import { nlcdYearImageUrl, nlcdYearTiles, NLCD_LAST_YEAR, woodlandTiles } from "./nlcdAnnual";
import { siteReviewNote } from "./siteReview";
import { soilSurveys, soilsNote, soilUnits } from "./soils";
import { hydricLegend, hydricNote, hydricUnits } from "./hydric";
import { isSoilProperty, soilProperty, soilPropertyLegend, soilPropertyNote } from "./soilProperties";
import { aquiferLegend, aquiferMap, aquiferNote } from "./aquifers";
import { inTexasBox, injectionNote, oilGasLegend, oilGasNote, oilGasPins, placeOilGasWells, rrcOilGasWells, wellsFromFeatures, wellSourceText, type OilGasWell, type WellSource, type WellView } from "./oilGas";
import { groupPipelines, pipelineLegend, pipelineLines, pipelineSegments, pipelineSourceText, pipelinesNote } from "./pipelines";
import { radonLegend, radonMap, radonNote, SITE_DOT_COLOR } from "./radon";
import { watershedLayers, watershedLegend, watershedNote, watershedSource, watersheds } from "./watershed";
import { wetlandLayers, wetlandLegend, wetlands, wetlandsNote } from "./wetlands";
import { FIRM_PANELS_NOTICE, floodContext, floodLayers, floodLegend, floodNote, floodPolygons, placeFloodZones } from "./floodZones";
import { waterConstraintsNote } from "./waterConstraints";
import { siteCanopy } from "./canopy";
import { dropRepeatedLabels } from "./labels";
import { concernFacts, type Findings } from "./concerns";
import { criticalHabitat, habitatLayers, habitatLegend, habitatNote } from "./habitat";
import { ecoregionLayers, ecoregionLegend, ecoregionMap, ecoregionNote } from "./ecoregions";
import { listedSpecies, speciesLayers, speciesLegend, speciesNote } from "./species";
import { conservationLands, conservationLayers, conservationLegend, conservationNote } from "./conservation";
import { historicLayers, historicLegend, historicNote, historicResources } from "./historic";
import { datasetConfig, regulatoryFacts, regulatoryLayers, regulatoryLegend, regulatoryPins, regulatoryRecords } from "./regulatory";
import { drainageNote, edgeHeights, HYDRO_STYLE, hydroLegend, hydroNote, hydrography } from "./hydrography";
import { placeWells, waterWells, wellPins, wellsNote } from "./waterWells";
import { isTintedHillshade, siteSlope, slopeLegend, slopeMapTiles, slopeNote, terrainNote } from "./slope";
import { siteLandCover, siteLandCoverLegend, siteLandCoverNote } from "./siteLandCover";
import { drawProfileChart, elevationProfile, profileEnds, profileLine, profileNote, type Profile, type ProfileDirection } from "./profile";
import { colourGeology, GEOLOGY_SERVICE, geologyLegend, geologyNotes, geologyUnits, shortReference, siteUnits } from "./geology";
import { FACILITY_LAYERS, FACILITY_SERVICE, facilitiesWithin, groupFacilities, landUseNote, mergeFacilities, type Facility } from "./landUses";
import { edgeSamples, groupStructures, STRUCTURES_SERVICE, structureKind, structuresNote, type StructurePoint } from "./structures";
import { clipSentences } from "./noteText";
import { distanceToSite, siteAreas } from "./surfaceWater";
export { clipSentences };

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;

/** Map labels (e.g. parcel IDs) in the report font instead of Mapbox's Open Sans. */
export const MAP_LABEL_FONT = '"Avenir Next LT Pro", sans-serif';

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

export interface MapContext {
  projectId: string;
  boundary: FeatureCollection | null;
  /** Project variables and EPSA facts, for {{…}} in ArcGIS filters. */
  values?: Record<string, string>;
}

// ------------------------------------------------------------------ cached data

const fileUrlCache = new Map<string, Promise<string>>();

/** Object URL for a stored report or template file (fetched once per session). */
export function scopedFileUrl(scope: FileScope, fileId: string): Promise<string> {
  const key = `${scope.kind}/${scope.id}/${fileId}`;
  let url = fileUrlCache.get(key);
  if (!url) {
    url = fetchScopedFile(scope, fileId).then((blob) => URL.createObjectURL(blob));
    url.catch(() => fileUrlCache.delete(key));
    fileUrlCache.set(key, url);
  }
  return url;
}

/** Object URL for a stored report file. */
export function reportFileUrl(projectId: string, fileId: string): Promise<string> {
  return scopedFileUrl({ kind: "project", id: projectId }, fileId);
}

const geojsonCache = new Map<string, Promise<FeatureCollection>>();

function cached<T extends FeatureCollection = FeatureCollection>(key: string, load: () => Promise<T>): Promise<T> {
  let value = geojsonCache.get(key) as Promise<T> | undefined;
  if (!value) {
    value = load();
    value.catch(() => geojsonCache.delete(key));
    geojsonCache.set(key, value);
  }
  return value;
}

function kmzData(ctx: MapContext, layer: MapLayer): Promise<FeatureCollection> {
  const fileId = layer.source.file_id;
  if (!fileId) return Promise.resolve(EMPTY);
  // The whole file is read once; a layer for one folder takes that folder's features from it.
  return cached(`kmz:${ctx.projectId}/${fileId}`, async () => {
    const blob = await fetchReportFile(ctx.projectId, fileId);
    return kmzToGeoJSON(blob, layer.source.file_name || fileId);
  }).then((all) => kmzFolderFeatures(all, layer.source.layer_key));
}

function arcgisFeatures(
  layer: MapLayer,
  bounds: [number, number, number, number],
  values: Record<string, string>
): Promise<FeatureCollection> {
  const url = layer.source.url ?? "";
  const where = layer.source.where ? fillVariables(layer.source.where, values) : null;
  if (where && /\{\{/.test(where)) {
    // e.g. {{county}} with no county known yet: don't query with a broken filter.
    return Promise.reject(new Error("Waiting for project details used in the filter (" + where + ")"));
  }
  // A filter picks the features (e.g. one state), so fetch them whole rather than only what is in view.
  const area = where ? null : bounds;
  const key = `arcgis:${url}|${where ?? ""}|${area ? area.map((n) => n.toFixed(3)).join(",") : "all"}`;
  return cached(key, async () => {
    const response = await fetch(arcgisQueryUrl(url, area, where));
    if (!response.ok) throw new Error(`ArcGIS service answered ${response.status}`);
    const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
    if (body.error) throw new Error(body.error.message || "ArcGIS service error");
    return { type: "FeatureCollection", features: body.features ?? [] };
  });
}

/** View bounds widened 50% each way, so small pans don't refetch. */
function queryBounds(map: mapboxgl.Map): [number, number, number, number] {
  const b = map.getBounds();
  if (!b) return [-180, -85, 180, 85];
  const dx = (b.getEast() - b.getWest()) / 2;
  const dy = (b.getNorth() - b.getSouth()) / 2;
  return [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy];
}

// ------------------------------------------------------------------ applying layers

export type LayerErrors = Record<string, string>;

/** What drawing the layers found: load errors, and the geometry kinds each vector layer contains. */
export interface LayerInfo {
  errors: LayerErrors;
  kinds: Record<string, LegendKind[]>;
  /** Extent of each vector layer, for framing a map on it (e.g. the state). */
  bounds: Record<string, [number, number, number, number]>;
  /** Legend rows a raster layer shows instead of one swatch: the NLCD classes in view. */
  classes?: Record<string, LegendItem[]>;
  /** Values worked out from the map for the figure's text, e.g. map_land_cover. */
  mapFacts?: Record<string, string>;
  /** An elevation profile the map shows a chart of (D6). */
  profile?: Profile;
  /**
   * Things a layer could not add, by layer id, that don't stop the map or its picture (e.g. the
   * FIRM panel numbers when FEMA is unreachable). Shown on the map with a Retry button.
   */
  notices?: Record<string, string>;
  /**
   * Whether a regulatory database layer found records within its search distance. A search
   * figure with none keeps its wide frame so the nearest record shows; with some, it frames
   * the search ring.
   */
  recordsWithin?: boolean;
  /** Where the nearest record of the figure's databases is (lng, lat), when none is within the search. */
  nearestRecord?: [number, number];
}

/** The area within ``distanceM`` of the project boundary (an assessment ring). */
function bufferAround(boundary: FeatureCollection | null, distanceM: number): FeatureCollection {
  if (!boundary?.features.length || distanceM <= 0) return EMPTY;
  const ring = turfBuffer(boundary, distanceM, { units: "meters" }) as FeatureCollection | undefined;
  return ring ?? EMPTY;
}

/** The project's state or county outline from EPSA's PostGIS tables (via the backend). */
function epsaBoundary(layer: MapLayer, values: Record<string, string>): Promise<FeatureCollection> {
  const level = layer.source.boundary_level === "county" ? "county" : "state";
  const state = values.state?.trim();
  const county = values.county?.trim();
  if (!state || (level === "county" && !county)) {
    return Promise.reject(new Error("The project's " + (state ? "county" : "state") + " isn't known yet"));
  }
  return cached(`epsa-boundary:${level}|${state}|${level === "county" ? county : ""}`, async () => {
    const collection = await fetchBoundary(level, state, county);
    if (!collection.features.length) throw new Error(`No ${level} boundary found for ${level === "county" ? `${county}, ` : ""}${state}`);
    return collection;
  });
}

/** The project's parcels (boundary features that came from EPSA parcel data). */
function parcelsOf(boundary: FeatureCollection | null): FeatureCollection {
  if (!boundary) return EMPTY;
  const parcels = boundary.features.filter((f) => (f.properties as { source?: string } | null)?.source === "parcel");
  return { type: "FeatureCollection", features: (parcels.length ? parcels : boundary.features) as Feature<Geometry>[] };
}

/**
 * Where an EPSA wells or pipelines layer's records come from for this site: the Railroad
 * Commission of Texas in Texas, EPSA's state regulator / PHMSA records elsewhere. Null for other layers.
 */
export function oilGasFeatureSource(layerKey: string | null | undefined, boundary: FeatureCollection | null, distanceM?: number | null): string | null {
  if (layerKey !== "oilGasWells" && layerKey !== "pipelines") return null;
  const site = boundary ? featureBounds(boundary) : null;
  if (!site) return null;
  const [w, s, e, n] = withContext(site, distanceM ?? 8000);
  const inTexas = w < TEXAS[2] && e > TEXAS[0] && s < TEXAS[3] && n > TEXAS[1];
  if (layerKey === "oilGasWells") {
    return inTexas ? "Railroad Commission of Texas (RRC) and state well records" : "state oil and gas regulator well records";
  }
  return inTexas ? "Railroad Commission of Texas (RRC) pipeline layer" : "PHMSA / state pipeline records";
}

/** "O&G wells and pipelines – RRC" or "O&G wells – …; pipelines – …", for the figure's data-source note. */
export function oilGasSourcesNote(wells: string | null, pipelines: string | null): string {
  if (wells && pipelines && wells.startsWith("Railroad") && pipelines.startsWith("Railroad")) {
    return "O&G wells and pipelines – Railroad Commission of Texas (RRC)";
  }
  return [wells ? `O&G wells – ${wells}` : "", pipelines ? `pipelines – ${pipelines}` : ""].filter(Boolean).join("; ");
}

/**
 * EPSA points or lines (wells, pipelines …) within the layer's distance of the site,
 * from EPSA's GeoServer (the same WFS the main map uses, limited to that area).
 */
function epsaFeatures(layer: MapLayer, boundary: FeatureCollection | null): Promise<FeatureCollection> {
  const spec = EPSA_FEATURE_LAYERS[layer.source.layer_key ?? ""];
  if (!spec) return Promise.reject(new Error("This EPSA layer is not available"));
  const site = boundary ? featureBounds(boundary) : null;
  if (!site) return Promise.resolve(EMPTY);
  const [w, s, e, n] = withContext(site, layer.source.distance_m ?? 8000);
  const bbox = [w, s, e, n].map((v) => v.toFixed(5)).join(",");
  const inTexas = w < TEXAS[2] && e > TEXAS[0] && s < TEXAS[3] && n > TEXAS[1];
  return cached(`epsa-features:${spec.typeName}|${bbox}`, async () => {
    // In Texas, pipelines come from the Railroad Commission: EPSA's are national-scale lines,
    // miles out of place at site scale.
    if (layer.source.layer_key === "pipelines" && inTexas) {
      const lines = await rrcPipelines(bbox).catch(() => null);
      if (lines) return { type: "FeatureCollection", features: lines } as FeatureCollection;
    }
    const params = new URLSearchParams({
      service: "WFS",
      version: "1.0.0",
      request: "GetFeature",
      typeName: spec.typeName,
      outputFormat: "application/json",
      srsName: "EPSG:4326",
      bbox,
      maxFeatures: "5000",
    });
    const response = await fetchGeoserver(`${GEOSERVER_BASE_URL}/wfs?${params}`);
    if (!response.ok) throw new Error(`${spec.label}: EPSA data service answered ${response.status}`);
    const body = (await response.json()) as FeatureCollection;
    const features = body.features ?? [];
    // In Texas, add the Railroad Commission's own well records (EPSA's are incomplete there).
    if (layer.source.layer_key === "oilGasWells" && inTexas) {
      const seen = new Set(features.map((f) => (f.geometry?.type === "Point" ? f.geometry.coordinates.map((c) => c.toFixed(4)).join(",") : "")));
      for (const f of await rrcWells(bbox).catch(() => [])) {
        const at = (f.geometry as Point).coordinates.map((c: number) => c.toFixed(4)).join(",");
        if (!seen.has(at)) features.push(f);
      }
    }
    return { type: "FeatureCollection", features };
  });
}

/** Texas, roughly (west, south, east, north). */
const TEXAS = [-106.7, 25.8, -93.5, 36.6];
const RRC_WELLS = "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer/1";

/** Railroad Commission of Texas well locations in a box, with their status ("Dry Hole", "Oil Well" ...). */
async function rrcWells(bbox: string): Promise<Feature[]> {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    outSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "API,GIS_WELL_NUMBER,GIS_SYMBOL_DESCRIPTION",
    returnGeometry: "true",
    f: "json",
  });
  const response = await fetch(`${RRC_WELLS}/query?${params}`);
  if (!response.ok) throw new Error(`Railroad Commission of Texas answered ${response.status}`);
  const body = (await response.json()) as { features?: { attributes: Record<string, unknown>; geometry?: { x: number; y: number } }[] };
  return (body.features ?? [])
    .filter((f) => f.geometry && Number.isFinite(f.geometry.x) && Number.isFinite(f.geometry.y))
    .map((f) => ({
      type: "Feature",
      properties: { source: "RRC", api: f.attributes.API, status: f.attributes.GIS_SYMBOL_DESCRIPTION },
      geometry: { type: "Point", coordinates: [f.geometry!.x, f.geometry!.y] },
    }));
}

const RRC_PIPELINES = "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer/13";

/** Railroad Commission of Texas pipelines in a box, with operator, product and diameter. */
async function rrcPipelines(bbox: string): Promise<Feature[]> {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    outSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "OPERATOR,COMMODITY_DESCRIPTION,DIAMETER,STATUS",
    returnGeometry: "true",
    f: "json",
  });
  const response = await fetch(`${RRC_PIPELINES}/query?${params}`);
  if (!response.ok) throw new Error(`Railroad Commission of Texas answered ${response.status}`);
  const body = (await response.json()) as { error?: unknown; features?: { attributes: Record<string, unknown>; geometry?: { paths?: number[][][] } }[] };
  if (body.error) throw new Error("Railroad Commission of Texas: pipeline query failed");
  return (body.features ?? [])
    .filter((f) => f.geometry?.paths?.length)
    .map((f) => ({
      type: "Feature",
      properties: {
        source: "RRC",
        operator: f.attributes.OPERATOR,
        commodity: f.attributes.COMMODITY_DESCRIPTION,
        diameter: f.attributes.DIAMETER,
        status: f.attributes.STATUS,
      },
      geometry: { type: "MultiLineString", coordinates: f.geometry!.paths! },
    }));
}

/** Parcels that adjoin the project (A5 surrounding properties), found by the backend from EPSA's parcel tiles. */
export function adjoiningParcels(boundary: FeatureCollection | null): Promise<AdjoiningParcels> {
  if (!boundary?.features.length) return Promise.resolve(EMPTY);
  const own = parcelsOf(boundary)
    .features.map((f) => (f.properties as { parcel_id?: unknown } | null)?.parcel_id)
    .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
    .map(String);
  const shape: FeatureCollection = {
    type: "FeatureCollection",
    features: boundary.features.map((f) => ({ type: "Feature", properties: {}, geometry: f.geometry })),
  };
  return cached<AdjoiningParcels>(`adjoining:${JSON.stringify(shape.features.map((f) => f.geometry))}|${own.join(",")}`, async () => {
    const collection = await fetchAdjoiningParcels(shape, own);
    if (!collection.features.length) throw new Error("No adjoining parcels found in EPSA's parcel data");
    return collection;
  });
}

/**
 * What we added to each map. Tracked here rather than read back with
 * map.getStyle(): in Mapbox 3 that throws "Style is not done loading" for a
 * while after load on styles such as satellite-streets.
 */
const added = new WeakMap<mapboxgl.Map, { layers: string[]; sources: string[] }>();

function addSource(map: mapboxgl.Map, id: string, source: mapboxgl.AnySourceData) {
  map.addSource(id, source);
  added.get(map)?.sources.push(id);
}

/** The point of the nearest area in ``features`` to the site, within ``maxM`` (for framing). */
function nearestPoint(features: FeatureCollection, boundary: FeatureCollection, maxM: number): [number, number] | undefined {
  const site = siteAreas(boundary);
  let best: { d: number; at: [number, number] } | undefined;
  for (const f of features.features) {
    if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) continue;
    const { metres, at } = distanceToSite(f, site);
    if (metres <= maxM && (!best || metres < best.d)) best = { d: metres, at: [at[0], at[1]] };
  }
  return best?.at;
}

/** The centre of the project boundary as one point (A1's project pin). */
export function projectLocation(boundary: FeatureCollection | null): FeatureCollection {
  if (!boundary?.features.length) return EMPTY;
  const at = turfCentroid(boundary).geometry.coordinates;
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } }] };
}

/** A map-pin marker (teardrop with a white centre) in ``color``, drawn once per map as an icon. */
function pinImage(map: mapboxgl.Map, color: string): string {
  const name = `report-pin-${color}`;
  if (map.hasImage(name)) return name;
  const ratio = 2;
  const [w, h] = [28 * ratio, 40 * ratio];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return name;
  const r = 12 * ratio;
  const cx = w / 2;
  const cy = r + 2 * ratio;
  g.beginPath();
  g.moveTo(cx, h - 2 * ratio);
  g.bezierCurveTo(cx - r * 0.35, cy + r * 1.2, cx - r, cy + r * 0.55, cx - r, cy);
  g.arc(cx, cy, r, Math.PI, 0);
  g.bezierCurveTo(cx + r, cy + r * 0.55, cx + r * 0.35, cy + r * 1.2, cx, h - 2 * ratio);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 2 * ratio;
  g.strokeStyle = "#FFFFFF";
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r * 0.4, 0, Math.PI * 2);
  g.fillStyle = "#FFFFFF";
  g.fill();
  map.addImage(name, g.getImageData(0, 0, w, h), { pixelRatio: ratio });
  return name;
}

/** The project pin: its tip on the site's centre. */
function locationPinLayers(map: mapboxgl.Map, layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  return [
    {
      id: `${id}-pin`,
      type: "symbol",
      source: id,
      layout: {
        visibility: layer.visible ? "visible" : "none",
        "icon-image": pinImage(map, layer.color),
        "icon-anchor": "bottom",
        "icon-size": Math.max(0.6, layer.line_width / 2),
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
      paint: { "icon-opacity": layer.opacity ?? 1 },
    },
  ] as mapboxgl.AnyLayer[];
}

function addLayer(map: mapboxgl.Map, layer: mapboxgl.AnyLayer) {
  map.addLayer(layer);
  added.get(map)?.layers.push(layer.id);
}

function removeReportLayers(map: mapboxgl.Map) {
  const previous = added.get(map);
  added.set(map, { layers: [], sources: [] });
  if (!previous) return;
  for (const id of previous.layers) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of previous.sources) if (map.getSource(id)) map.removeSource(id);
}


/** Draw the figure's layers (bottom to top in list order). Returns per-layer errors. */
export async function applyLayers(
  map: mapboxgl.Map,
  layers: MapLayer[],
  ctx: MapContext,
  isCurrent: () => boolean = () => true
): Promise<LayerInfo> {
  topoAreas.delete(map);
  const errors: LayerErrors = {};
  const kinds: Record<string, LegendKind[]> = {};
  const bounds: Record<string, [number, number, number, number]> = {};
  const mapFacts: Record<string, string> = {};
  const notices: Record<string, string> = {};
  /** Conservation lands (Wetland H2): found within the buffer, or the nearest area of the wider search. */
  let conservationWithin: boolean | undefined;
  let conservationNearest: [number, number] | undefined;
  /** Where this figure's EPSA wells and pipelines came from (Texas or elsewhere), for {{map_og_sources}}. */
  const ogSources: { wells?: string; pipelines?: string } = {};
  /** Legend rows per layer worked out while loading (the geologic units in view). */
  const classes: Record<string, LegendItem[]> = {};
  /** Structured results of this figure's layers, for the Appendix H notes (concerns.ts). */
  const findings: Findings = {};
  let profile: Profile | undefined;
  // Load data first so the map is only touched once everything is ready.
  const prepared = await Promise.all(
    layers.map(async (layer) => {
      try {
        switch (layer.source.kind) {
          case "project-boundary":
            return { layer, data: ctx.boundary ?? EMPTY };
          case "project-location":
            return { layer, data: projectLocation(ctx.boundary) };
          case "kmz":
            return { layer, data: await kmzData(ctx, layer) };
          case "project-buffer":
            return { layer, data: bufferAround(ctx.boundary, layer.source.distance_m ?? 0) };
          case "project-parcels":
            return { layer, data: parcelsOf(ctx.boundary) };
          case "epsa-boundary":
            return { layer, data: await epsaBoundary(layer, ctx.values ?? {}) };
          case "adjoining-parcels":
            return { layer, data: await adjoiningParcels(ctx.boundary) };
          case "epsa-features": {
            const data = await epsaFeatures(layer, ctx.boundary);
            const source = oilGasFeatureSource(layer.source.layer_key, ctx.boundary, layer.source.distance_m);
            if (source) ogSources[layer.source.layer_key === "pipelines" ? "pipelines" : "wells"] = source;
            return { layer, data };
          }
          case "epsa":
            // Soil map units (D3): which units the site lies on, from Soil Data Access.
            if (layer.source.layer_key === "soilData" && ctx.boundary) {
              const units = await soilUnits(ctx.boundary).catch(() => []);
              const note = soilsNote(units);
              if (note) mapFacts.map_soils = note;
              const surveys = soilSurveys(units);
              if (surveys) mapFacts.map_soil_survey = surveys;
            }
            return { layer };
          case "elevation-profile": {
            if (!ctx.boundary) throw new Error("Add the project boundary first");
            const direction: ProfileDirection = layer.source.layer_key === "ew" ? "ew" : "ns";
            const line = profileLine(ctx.boundary, direction);
            if (!line) throw new Error("The profile line could not be placed across the boundary");
            const found = await elevationProfile(line, direction);
            profile = found;
            const note = profileNote(found);
            if (note) mapFacts.map_profile = note;
            const [a, b] = profileEnds(direction);
            const data: FeatureCollection = {
              type: "FeatureCollection",
              features: [
                { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } },
                { type: "Feature", properties: { label: a }, geometry: { type: "Point", coordinates: line[0] } },
                { type: "Feature", properties: { label: b }, geometry: { type: "Point", coordinates: line[1] } },
              ],
            };
            return { layer, data };
          }
          case "water-wells": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const within = layer.source.distance_m ?? 1609.344;
            const [w, s, e, n] = withContext(site, within);
            const inTexas = w < TEXAS[2] && e > TEXAS[0] && s < TEXAS[3] && n > TEXAS[1];
            let found = await waterWells([w, s, e, n], inTexas);
            // Near the state line, TWDB may have nothing: fall back to USGS.
            if (inTexas && !found.wells.length) found = await waterWells([w, s, e, n], false);
            const placed = placeWells(found.wells, ctx.boundary, within);
            mapFacts.map_wells = wellsNote(placed, within, found.source);
            mapFacts.map_wells_source =
              found.source === "twdb"
                ? "Texas Water Development Board Groundwater Database (GWDB)"
                : "USGS National Water Information System (groundwater sites)";
            return { layer, data: wellPins(placed) };
          }
          case "critical-habitat": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const viewM = layer.source.distance_m ?? 1609.344 * 5;
            const area = topoArea(map, withContext(site, viewM));
            const found = await criticalHabitat(area, site, ctx.boundary, viewM);
            classes[layer.id] = habitatLegend(found.features);
            mapFacts.map_critical_habitat = habitatNote(found.places, found.viewM, found.searchM);
            return { layer, data: found.features };
          }
          case "ecoregions": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const area = topoArea(map, withContext(site, 1609.344 * 10));
            const found = await ecoregionMap(area, site, ctx.boundary);
            classes[layer.id] = ecoregionLegend(found.features, found.atSite);
            mapFacts.map_ecoregion = ecoregionNote(found.atSite);
            return { layer, data: found.features };
          }
          case "species-ranges": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const found = await listedSpecies(withContext(site, 1609.344 * 5), ctx.boundary);
            classes[layer.id] = speciesLegend(found.features);
            mapFacts.map_species = speciesNote(found.species, found.source);
            mapFacts.map_species_source =
              found.source === "ipac"
                ? "USFWS Information for Planning and Consultation (IPaC) species list; species ranges – USFWS current ranges (published by US EPA)"
                : "USFWS current species ranges (published by US EPA)";
            return { layer, data: found.features };
          }
          case "conservation-lands": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const within = layer.source.distance_m ?? 1609.344;
            // Wider than the ring so the note can name the nearest area beyond it.
            const look = (m: number) => conservationLands(withContext(site, Math.max(m * 3, 1609.344 * 3)), ctx.boundary!);
            let found = await look(within);
            const near = (m: number) => found.areas.some((a) => a.onSite || a.edgeM <= m);
            const fallback = layer.source.fallback_m;
            if (fallback && fallback > within && !near(within)) {
              // Nothing within the buffer (Wetland H2: 2 mi): search the wider distance (10 mi),
              // say so, and frame the map to take in the nearest area found.
              found = await look(fallback);
              const none = `No conservation easements or protected areas are mapped on the site or within ${+(within / 1609.344).toFixed(1)} mi of it.`;
              mapFacts.map_conservation = near(fallback) ? `${none} ${conservationNote(found.areas, fallback)}` : conservationNote(found.areas, fallback);
              conservationWithin = false;
              conservationNearest = nearestPoint(found.features, ctx.boundary, fallback);
            } else {
              mapFacts.map_conservation = conservationNote(found.areas, within);
              conservationWithin = near(within);
            }
            classes[layer.id] = conservationLegend(found.features);
            return { layer, data: found.features };
          }
          case "historic-resources": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const within = layer.source.distance_m ?? 1609.344;
            const found = await historicResources(withContext(site, Math.max(within * 3, 1609.344 * 3)), ctx.boundary);
            classes[layer.id] = historicLegend(found.texas);
            mapFacts.map_historic = historicNote(found.resources, within, found.texas);
            mapFacts.map_historic_source = found.texas
              ? "National Register of Historic Places – National Park Service; Texas Historical Commission (THC), Texas Historic Sites Atlas (historical markers, cemeteries, State Historic Sites)"
              : "National Register of Historic Places – National Park Service";
            return { layer, data: found.features };
          }
          case "regulatory-records": {
            const config = datasetConfig(layer.source.layer_key);
            if (!config) throw new Error("Unknown regulatory database");
            if (!ctx.boundary || !featureBounds(ctx.boundary)) throw new Error("Add the project boundary first");
            // The layer's distance overrides the ASTM default (the context search never shrinks below it).
            const searchMi = layer.source.distance_m ? layer.source.distance_m / 1609.344 : config.searchMi;
            const found = await regulatoryRecords({ ...config, searchMi, contextMi: Math.max(config.contextMi, searchMi) }, ctx.boundary);
            const pins = regulatoryPins(found);
            // A figure combining several sources (Appendix H) lists only the record types shown.
            const combined = layers.filter((l) => !["project-boundary", "project-buffer"].includes(l.source.kind)).length > 1;
            classes[layer.id] = regulatoryLegend(found.source, combined ? new Set(pins.features.map((f) => String(f.properties?.cls))) : undefined);
            Object.assign(mapFacts, regulatoryFacts(found));
            (findings.regulatory ??= []).push({ dataset: config.id, placed: found.placed, searchM: searchMi * 1609.344 });
            return { layer, data: pins };
          }
          case "watershed": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const found = await watersheds(withContext(site, layer.source.distance_m ?? 1609.344), ctx.boundary);
            classes[layer.id] = watershedLegend(found, { color: layer.color, fill: layer.fill });
            mapFacts.map_watershed = watershedNote(found);
            mapFacts.map_watershed_source = watershedSource(found.loaded);
            return { layer, data: found.features };
          }
          case "wetlands": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const view = withContext(site, layer.source.distance_m ?? 1609.344);
            const riverineOnly = layer.source.layer_key === "riverine";
            const found = await wetlands(view, ctx.boundary, riverineOnly ? ["Riverine"] : undefined);
            classes[layer.id] = wetlandLegend(found);
            if (!riverineOnly) findings.wetlands = found;
            if (riverineOnly) {
              // E6: flowlines (NHD, same box as the hydrography case so it is cached), riverine acreage, HUC-12.
              const note = await waterConstraintsNote(ctx.boundary, withContext(site, 1609.344 * 2), view).catch(() => "");
              if (note) mapFacts.map_constraints_water = note;
            } else {
              mapFacts.map_wetlands = wetlandsNote(found);
            }
            return { layer, data: found.features };
          }
          case "flood-zones": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const view = withContext(site, layer.source.distance_m ?? 1609.344);
            const [raw, hydro, community] = await Promise.all([
              floodPolygons(view),
              hydrography(withContext(site, 1609.344 * 2)).catch(() => null), // names the stream a zone follows
              floodContext(turfCentroid(ctx.boundary).geometry.coordinates, site),
            ]);
            const placed = placeFloodZones(raw, ctx.boundary, hydro?.features.features ?? [], view);
            classes[layer.id] = floodLegend(placed.features);
            mapFacts.map_flood = floodNote(placed, community);
            if (community.panelsUnavailable) notices[layer.id] = FIRM_PANELS_NOTICE;
            findings.flood = placed;
            if (hydro) findings.hydro ??= hydro;
            return { layer, data: placed.features };
          }
          case "oil-gas-wells": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const within = layer.source.distance_m ?? 1609.344 * 2;
            const box = withContext(site, within);
            const view: WellView = layer.source.layer_key === "injection" ? "injection" : "all";
            let source: WellSource = "rrc";
            let wells: OilGasWell[] = [];
            if (inTexasBox(box)) {
              wells = await rrcOilGasWells(box);
            } else {
              // Outside Texas: the state regulator's records, when held.
              const records = await epsaFeatures({ ...layer, source: { kind: "epsa-features", layer_key: "oilGasWells", distance_m: within } }, ctx.boundary).catch(() => null);
              wells = records ? wellsFromFeatures(records) : [];
              source = records ? "state" : "none";
            }
            const placed = placeOilGasWells(wells, ctx.boundary, within);
            classes[layer.id] = oilGasLegend(placed, view);
            const state = ctx.values?.state ?? "";
            if (view === "injection") mapFacts.map_injection = injectionNote(placed, within, source, state);
            else mapFacts.map_wells_og = oilGasNote(placed, within, source, state);
            mapFacts.map_wells_og_source = wellSourceText(source);
            if (view === "all") findings.wells = { placed, withinM: within };
            return { layer, data: oilGasPins(placed, view) };
          }
          case "oil-gas-pipelines": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const within = layer.source.distance_m ?? 1609.344 * 2;
            // Lines a little beyond the search distance are drawn too, as in the CIR figure.
            const box = withContext(site, within * 1.5);
            const source = inTexasBox(box) ? "rrc" : "eia";
            const segments = await pipelineSegments(box, source);
            const groups = groupPipelines(segments, ctx.boundary, within);
            classes[layer.id] = pipelineLegend(segments);
            mapFacts.map_pipelines = pipelinesNote(groups, within, source);
            mapFacts.map_pipelines_source = pipelineSourceText(source);
            findings.pipelines = { groups, withinM: within };
            return { layer, data: pipelineLines(segments) };
          }
          case "radon-zones": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site) throw new Error("Add the project boundary first");
            const found = await radonMap((site[0] + site[2]) / 2, (site[1] + site[3]) / 2);
            classes[layer.id] = radonLegend(found.features);
            mapFacts.map_radon = radonNote(found.county);
            return { layer, data: found.features };
          }
          case "hydrography": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            // Wide enough for ponds within 1 mi and the streams the site drains to.
            const found = await hydrography(withContext(site, 1609.344 * 2));
            classes[layer.id] = hydroLegend(found.features);
            const note = hydroNote(found, ctx.boundary);
            if (note) mapFacts.map_hydrography = note;
            const heights = await edgeHeights(edgeSamples(ctx.boundary, 60, 48)).catch(() => []);
            const drainage = drainageNote(found, ctx.boundary, heights);
            if (drainage) mapFacts.map_drainage = drainage;
            findings.hydro = found;
            findings.heights = heights;
            return { layer, data: found.features };
          }
          case "aquifers": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const area = topoArea(map, withContext(site, 1609.344 * 5));
            topoAreas.set(map, area);
            const found = await aquiferMap(area, ctx.boundary);
            classes[layer.id] = aquiferLegend(found.features);
            mapFacts.map_aquifers = aquiferNote(found.atSite, found.source);
            mapFacts.map_aquifer_source =
              found.source === "twdb"
                ? "Texas Water Development Board (TWDB) major and minor aquifers"
                : "USGS principal aquifers (Ground Water Atlas of the United States)";
            return { layer, data: found.features };
          }
          case "slope-map": {
            // The terrain note: how much of the site is gentle, and whether the steep ground follows the streams.
            if (ctx.boundary) {
              const site = featureBounds(ctx.boundary);
              const slope = await siteSlope(ctx.boundary).catch(() => null);
              const streams = site ? await nhdStreams(withContext(site, 200)).catch(() => EMPTY) : EMPTY;
              if (slope) {
                const lines = streams.features.filter((f) => f.geometry?.type === "LineString" || f.geometry?.type === "MultiLineString");
                const names = new Set<string>();
                let near = 0;
                let unnamed = false;
                for (const p of slope.steep) {
                  let best: { d: number; name: string } | null = null;
                  for (const l of lines) {
                    const parts = l.geometry.type === "LineString" ? [l.geometry.coordinates] : (l.geometry as { coordinates: number[][][] }).coordinates;
                    for (const part of parts) {
                      if (part.length < 2) continue;
                      const d = pointToLineDistance(p, { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: part } }, { units: "meters" });
                      if (!best || d < best.d) best = { d, name: String(l.properties?.gnis_name ?? "") };
                    }
                  }
                  if (best && best.d <= 50) {
                    near++;
                    if (best.name && best.name !== "null") names.add(best.name);
                    else unnamed = true;
                  }
                }
                const share = slope.steep.length ? near / slope.steep.length : 0;
                mapFacts.map_terrain = terrainNote(slope.shares, share, [...names], unnamed);
              }
            }
            return { layer };
          }
          case "site-land-cover": {
            if (!ctx.boundary) throw new Error("Add the project boundary first");
            const cover = await siteLandCover(ctx.boundary);
            if (!cover) throw new Error("The project boundary has no area");
            classes[layer.id] = siteLandCoverLegend(cover);
            const note = siteLandCoverNote(cover);
            if (note) mapFacts.map_site_land_cover = note;
            return { layer, images: [{ url: cover.url, coordinates: cover.coordinates }] };
          }
          case "slope-classes": {
            if (!ctx.boundary) throw new Error("Add the project boundary first");
            const slope = await siteSlope(ctx.boundary);
            if (!slope) throw new Error("The project boundary has no area");
            classes[layer.id] = slopeLegend();
            mapFacts.map_slope = slopeNote(slope.shares);
            return { layer, images: [{ url: slope.url, coordinates: slope.coordinates }] };
          }
          case "hydric-soils": {
            if (!ctx.boundary) throw new Error("Add the project boundary first");
            const found = await hydricUnits(ctx.boundary);
            classes[layer.id] = hydricLegend(found.units);
            const note = hydricNote(found.units);
            if (note) mapFacts.map_hydric = note;
            const surveys = soilSurveys(await soilUnits(ctx.boundary).catch(() => []));
            if (surveys) mapFacts.map_soil_survey = surveys;
            return { layer, data: found.features as FeatureCollection };
          }
          case "soil-property": {
            if (!ctx.boundary) throw new Error("Add the project boundary first");
            const property = layer.source.layer_key;
            if (!isSoilProperty(property)) throw new Error("Unknown soil property");
            const found = await soilProperty(ctx.boundary, property);
            classes[layer.id] = soilPropertyLegend(found);
            const note = soilPropertyNote(found, property);
            if (note) mapFacts[`map_soil_${property}`] = note;
            const surveys = soilSurveys(await soilUnits(ctx.boundary).catch(() => []));
            if (surveys) mapFacts.map_soil_survey = surveys;
            return { layer, data: found.features as FeatureCollection };
          }
          case "streams": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site) throw new Error("Add the project boundary first");
            return { layer, data: await nhdStreams(withContext(site, 1609.344 * 3)) };
          }
          case "site-structures": {
            const found = await siteStructures(layer, ctx.boundary);
            if (found.note) mapFacts.map_structures = found.note;
            return { layer, data: found.pins };
          }
          case "historical-imagery": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site) throw new Error("Add the project boundary first");
            const imagery = await imageryForYear(Number(layer.source.layer_key), withContext(site, 1609.344));
            mapFacts.map_imagery = imagery.description;
            return { layer, tiles: imagery.tiles };
          }
          case "topo-map": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site) throw new Error("Add the project boundary first");
            const bbox = topoArea(map, withContext(site, 1609.344 * 1.5));
            topoAreas.set(map, bbox);
            const key = `topo:${layer.source.layer_key}|${bbox.map((v) => v.toFixed(4)).join(",")}`;
            let topo = topoCache.get(key);
            if (!topo) {
              topo = fetchTopoMaps(Number(layer.source.layer_key), bbox);
              topo.catch(() => topoCache.delete(key));
              topoCache.set(key, topo);
            }
            const found = await topo;
            mapFacts.map_topo = found.description;
            return { layer, images: found.images };
          }
          case "geology": {
            const site = ctx.boundary ? featureBounds(ctx.boundary) : null;
            if (!site || !ctx.boundary) throw new Error("Add the project boundary first");
            const area = topoArea(map, withContext(site, 1609.344));
            topoAreas.set(map, area);
            const raw = await geologyFeatures(area);
            const view = map.getBounds();
            const inView: [number, number, number, number] = view ? [view.getWest(), view.getSouth(), view.getEast(), view.getNorth()] : area;
            const units = geologyUnits(raw, inView);
            classes[layer.id] = geologyLegend(units);
            const notes = geologyNotes(siteUnits(raw, ctx.boundary), units);
            if (notes.short) mapFacts.map_geology = notes.short;
            if (notes.detail) mapFacts.map_geology_detail = notes.detail;
            const reference = units.find((u) => u.reference)?.reference;
            if (reference) mapFacts.map_geology_source = shortReference(reference);
            return { layer, data: colourGeology(raw, units) };
          }
          case "epa-facilities": {
            const found = await nearbyLandUses(layer, ctx.boundary);
            if (found.note) mapFacts.map_land_uses = found.note;
            return { layer, data: found.pins };
          }
          case "woodland": {
            // Appendix H: woodland acres within the site and the NHD streams the canopy follows.
            if (ctx.boundary) {
              const site = featureBounds(ctx.boundary);
              const [canopy, hydro] = await Promise.all([
                siteCanopy(ctx.boundary, Number(layer.source.layer_key) || NLCD_LAST_YEAR).catch(() => null),
                site ? hydrography(withContext(site, 1609.344 * 2)).catch(() => null) : null, // same box as "hydrography": cached
              ]);
              if (canopy) findings.canopy = canopy;
              if (hydro) findings.hydro ??= hydro;
            }
            return { layer };
          }
          case "arcgis":
            if (layer.source.arcgis_type === "feature") {
              return { layer, data: await arcgisFeatures(layer, queryBounds(map), ctx.values ?? {}) };
            }
            return { layer };
          default:
            return { layer };
        }
      } catch (err) {
        errors[layer.id] = err instanceof Error ? err.message : "Layer could not be loaded";
        return null;
      }
    })
  );
  const withClasses = () => (Object.keys(classes).length ? classes : undefined);
  if (ogSources.wells || ogSources.pipelines) mapFacts.map_og_sources = oilGasSourcesNote(ogSources.wells ?? null, ogSources.pipelines ?? null);
  // The document keeps 400 characters of each; end a longer note at a sentence, as the PDF does.
  for (const [k, v] of Object.entries(mapFacts)) mapFacts[k] = clipSentences(v, 400);
  if (!isCurrent()) return { errors, kinds, bounds, mapFacts, classes: withClasses(), profile, notices };

  // The C6 note, from the structure pins and wells this map shows.
  const structures = prepared.find((p) => p?.layer.source.kind === "site-structures" && "data" in p);
  if (structures && ctx.boundary) {
    const wells = prepared.find((p) => p?.layer.source.kind === "epsa-features" && p.layer.source.layer_key === "oilGasWells" && "data" in p);
    const data = (p: (typeof prepared)[number] | undefined) => (p && "data" in p ? (p.data as FeatureCollection) : null);
    const note = siteReviewNote(ctx.boundary, data(structures), data(wells), wells?.layer.source.distance_m ?? 804.672);
    if (note) mapFacts.map_site_review = note;
  }

  // The Appendix H notes, from what this figure's layers found (EPSA transmission lines / FAA towers read from their data).
  if (ctx.boundary) {
    const epsa = (key: string) => prepared.find((p) => p?.layer.source.kind === "epsa-features" && p.layer.source.layer_key === key && "data" in p);
    const lines = epsa("transmissionLines");
    if (lines && "data" in lines && lines.data) findings.transmission = lines.data as FeatureCollection;
    const towers = epsa("asrTowers");
    if (towers && "data" in towers && towers.data) {
      findings.towers = { data: towers.data as FeatureCollection, withinM: towers.layer.source.distance_m ?? 1609.344 * 2 };
    }
    Object.assign(mapFacts, concernFacts(findings, ctx.boundary));
  }

  // One label per place: the same facility pinned by two databases (H3: RCRAInfo and ECHO) is named once.
  const withData = prepared.filter((p): p is NonNullable<typeof p> & { data: FeatureCollection } => !!p && "data" in p && !!p.data);
  dropRepeatedLabels(withData.map((p) => p.data)).forEach((data, i) => (withData[i].data = data));

  removeReportLayers(map);
  for (const item of prepared) {
    if (!item) continue;
    const { layer } = item;
    const id = sourceId(layer);
    try {
      if ("data" in item && item.data) {
        // A profile is one line in the legend; its end points are only markers.
        kinds[layer.id] = layer.source.kind === "elevation-profile" ? ["line"] : geometryKinds(item.data);
        const extent = featureBounds(item.data);
        if (extent) bounds[layer.id] = extent;
        addSource(map, id, { type: "geojson", data: item.data });
        if (layer.source.kind === "geology") geologyLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "streams") streamLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "hydric-soils" || layer.source.kind === "soil-property") hydricLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "aquifers") aquiferLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "hydrography") hydroLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "oil-gas-wells") oilGasLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "watershed") watershedLayers(id, layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "critical-habitat") habitatLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "ecoregions") ecoregionLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "species-ranges") speciesLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "conservation-lands") conservationLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "historic-resources") historicLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "regulatory-records") regulatoryLayers(layer, id).forEach((l) => addLayer(map, l as unknown as mapboxgl.AnyLayer));
        else if (layer.source.kind === "wetlands") wetlandLayers(id, layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "flood-zones") floodLayers(id, layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "oil-gas-pipelines") pipelineLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "radon-zones") radonLayers(layer).forEach((l) => addLayer(map, l));
        else if (layer.source.kind === "project-location") locationPinLayers(map, layer).forEach((l) => addLayer(map, l));
        else vectorLayers(layer).forEach((l) => addLayer(map, l));
        if (layer.source.kind === "project-parcels") addLayer(map, parcelLabels(layer));
        if (["site-structures", "epa-facilities", "elevation-profile", "water-wells", "oil-gas-wells", "regulatory-records"].includes(layer.source.kind)) addLayer(map, pinLabels(layer));
        // A few wells get an "O&G Well" label each, as in the CIR figures; many would only crowd the map.
        if (layer.source.kind === "epsa-features" && layer.source.layer_key === "oilGasWells" && item.data.features.length <= 30) {
          addLayer(map, pinLabels(layer, "O&G Well"));
        }
      } else if (layer.source.kind === "epsa") {
        const spec = epsaLayerSpec(layer);
        if (!spec) throw new Error("This EPSA layer is not available");
        addSource(map, id, spec.source);
        spec.layers.forEach((l) => addLayer(map, l));
      } else if ("images" in item && item.images) {
        item.images.forEach((image, i) => {
          addSource(map, `${id}-${i}`, { type: "image", url: image.url, coordinates: image.coordinates as [[number, number], [number, number], [number, number], [number, number]] });
          addLayer(map, { ...rasterLayer(layer), id: `${id}-${i}-raster`, source: `${id}-${i}` } as mapboxgl.AnyLayer);
        });
      } else if ("tiles" in item && item.tiles) {
        addSource(map, id, { type: "raster", tiles: [item.tiles], tileSize: 512, maxzoom: 18 });
        addLayer(map, rasterLayer(layer));
      } else if (layer.source.kind === "road-labels") {
        addSource(map, id, { type: "vector", url: "mapbox://mapbox.mapbox-streets-v8" });
        addLayer(map, roadLabels(layer));
      } else if (layer.source.kind === "slope-map") {
        addSource(map, id, { type: "raster", tiles: [slopeMapTiles(isTintedHillshade(layer.source.layer_key))], tileSize: 512 });
        addLayer(map, rasterLayer(layer));
      } else if (layer.source.kind === "woodland") {
        addSource(map, id, { type: "raster", tiles: [woodlandTiles(Number(layer.source.layer_key) || 2024, layer.color)], tileSize: 512 });
        addLayer(map, rasterLayer(layer));
      } else if (layer.source.kind === "nlcd-year") {
        addSource(map, id, { type: "raster", tiles: [nlcdYearTiles(Number(layer.source.layer_key))], tileSize: 512 });
        addLayer(map, rasterLayer(layer));
      } else if (layer.source.kind === "cdl") {
        addSource(map, id, { type: "raster", tiles: [cdlTiles(cdlYear(layer))], tileSize: 512 });
        addLayer(map, rasterLayer(layer));
      } else if (layer.source.kind === "arcgis" && layer.source.url) {
        const kind = layer.source.arcgis_type === "map" ? "map" : "image";
        addSource(map, id, { type: "raster", tiles: [arcgisRasterTiles(layer.source.url, kind)], tileSize: 512 });
        addLayer(map, rasterLayer(layer));
      }
    } catch (err) {
      errors[layer.id] = err instanceof Error ? err.message : "Layer could not be drawn";
    }
  }
  const recordsWithin = findings.regulatory?.length
    ? findings.regulatory.some((r) => r.placed.some((p) => p.inside || p.edgeM <= r.searchM))
    : undefined;
  let nearestRecord: [number, number] | undefined;
  if (recordsWithin === undefined && conservationWithin !== undefined) {
    // Frame a conservation map like a database search: the buffer, or out to the nearest area.
    return {
      errors, kinds, bounds, mapFacts, classes: withClasses(), profile, notices,
      recordsWithin: conservationWithin,
      nearestRecord: conservationNearest,
    };
  }
  if (recordsWithin === false) {
    const all = (findings.regulatory ?? []).flatMap((r) => r.placed);
    const nearest = all.reduce<(typeof all)[number] | null>((best, p) => (!best || p.edgeM < best.edgeM ? p : best), null);
    if (nearest) nearestRecord = [nearest.lng, nearest.lat];
  }
  return { errors, kinds, bounds, mapFacts, classes: withClasses(), profile, recordsWithin, nearestRecord, notices };
}

/** The label beside each structure pin ("Residential Buildings"). */
function pinLabels(layer: MapLayer, text?: string): mapboxgl.AnyLayer {
  return {
    id: `${sourceId(layer)}-label`,
    type: "symbol",
    source: sourceId(layer),
    filter: ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false],
    layout: {
      visibility: layer.visible ? "visible" : "none",
      "text-field": text ?? ["coalesce", ["get", "label"], ""],
      "text-font": ["Open Sans Bold"],
      "text-size": 12,
      // Try right of the pin, then left, above, below, so a crowded label moves rather than vanishing.
      "text-variable-anchor": ["left", "right", "bottom", "top"],
      "text-radial-offset": 0.9,
      "text-justify": "auto",
      "text-allow-overlap": false,
    },
    paint: { "text-color": "#FFFFFF", "text-halo-color": "#000000", "text-halo-width": 1.5 },
  };
}

const NAMED_ROAD_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "street", "street_limited"];

/** Road names along the roads, from Mapbox streets (OpenStreetMap). */
function roadLabels(layer: MapLayer): mapboxgl.AnyLayer {
  return {
    id: `${sourceId(layer)}-names`,
    type: "symbol",
    source: sourceId(layer),
    "source-layer": "road",
    filter: ["all", ["has", "name"], ["match", ["get", "class"], NAMED_ROAD_CLASSES, true, false]],
    layout: {
      visibility: layer.visible ? "visible" : "none",
      "symbol-placement": "line",
      "text-field": ["get", "name"],
      "text-font": ["Open Sans Bold"],
      "text-size": 12,
    },
    paint: { "text-color": "#FFFFFF", "text-halo-color": "#000000", "text-halo-width": 1.5, "text-opacity": layer.opacity },
  };
}

const structuresCache = new Map<string, Promise<{ pins: FeatureCollection; note: string }>>();

/**
 * Structures around the site for B5: FEMA USA Structures buildings and EPSA substations
 * within the layer's distance, grouped into labelled pins, plus the note describing them
 * and the named roads that run beside the boundary.
 */
export function siteStructures(layer: MapLayer, boundary: FeatureCollection | null): Promise<{ pins: FeatureCollection; note: string }> {
  const site = boundary ? featureBounds(boundary) : null;
  if (!boundary || !site) return Promise.resolve({ pins: EMPTY, note: "" });
  const within = layer.source.distance_m ?? 805;
  const [w, s, e, n] = withContext(site, within);
  const key = [w, s, e, n].map((v) => v.toFixed(5)).join(",");
  let found = structuresCache.get(key);
  if (!found) {
    found = (async () => {
      const params = new URLSearchParams({
        where: "1=1",
        geometry: key,
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "OCC_CLS,IMAGE_DATE,LONGITUDE,LATITUDE",
        returnGeometry: "false",
        f: "json",
      });
      const response = await fetch(`${STRUCTURES_SERVICE}/query?${params}`);
      if (!response.ok) throw new Error(`FEMA USA Structures answered ${response.status}`);
      const body = (await response.json()) as { error?: { message?: string }; features?: { attributes: Record<string, unknown> }[] };
      if (body.error) throw new Error(`FEMA USA Structures: ${body.error.message ?? "query failed"}`);
      const structures: StructurePoint[] = (body.features ?? [])
        .map(({ attributes: a }) => ({
          kind: structureKind(a.OCC_CLS),
          lng: Number(a.LONGITUDE),
          lat: Number(a.LATITUDE),
          year: typeof a.IMAGE_DATE === "number" ? new Date(a.IMAGE_DATE).getUTCFullYear() : null,
        }))
        .filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat));
      // Substations from EPSA (HIFLD), when EPSA answers.
      const substations = await epsaFeatures(
        { ...layer, source: { kind: "epsa-features", layer_key: "substations", distance_m: within } },
        boundary
      ).catch(() => EMPTY);
      for (const f of substations.features) {
        const c = f.geometry ? featureBounds({ type: "FeatureCollection", features: [f] }) : null;
        if (c) structures.push({ kind: "substation", lng: (c[0] + c[2]) / 2, lat: (c[1] + c[3]) / 2 });
      }
      const pins = groupStructures(structures);
      const roads = await roadsBeside(boundary).catch(() => [] as string[]);
      const years = structures.map((p) => p.year ?? 0);
      return { pins, note: structuresNote(pins, boundary, roads, years, within) };
    })();
    found.catch(() => structuresCache.delete(key));
    structuresCache.set(key, found);
  }
  return found;
}

const topoCache = new Map<string, Promise<TopoMaps>>();

const NHD_FLOWLINES = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/6";
const streamsCache = new Map<string, Promise<FeatureCollection>>();

/** Streams, rivers and canals (USGS NHD large-scale flowlines) in a box. */
function nhdStreams(bbox: [number, number, number, number]): Promise<FeatureCollection> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = streamsCache.get(key);
  if (!found) {
    found = (async () => {
      const params = new URLSearchParams({
        // Stream/river, artificial path (through lakes), canal/ditch, connector.
        where: "ftype IN (460, 558, 336, 334)",
        geometry: key,
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "gnis_name,ftype",
        outSR: "4326",
        geometryPrecision: "6",
        f: "geojson",
      });
      const response = await fetch(`${NHD_FLOWLINES}/query?${params}`);
      if (!response.ok) throw new Error(`USGS NHD answered ${response.status}`);
      const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
      if (body.error) throw new Error(`USGS NHD: ${body.error.message ?? "query failed"}`);
      return { type: "FeatureCollection", features: body.features ?? [] } as FeatureCollection;
    })();
    found.catch(() => streamsCache.delete(key));
    streamsCache.set(key, found);
  }
  return found;
}

/** Wells as dots in their class colour (black edge so white "other" records show). */
function oilGasLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  return [
    {
      id: `${id}-point`,
      type: "circle",
      source: id,
      layout: { visibility: layer.visible ? "visible" : "none" },
      paint: { "circle-color": ["get", "color"], "circle-radius": Math.max(5, layer.line_width * 2), "circle-stroke-color": "#000000", "circle-stroke-width": 1.2, "circle-opacity": layer.opacity },
    },
  ] as mapboxgl.AnyLayer[];
}

/** Pipelines in their commodity colour, with the commodity along the line. */
function pipelineLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-line`, type: "line", source: id, layout: { visibility, "line-join": "round", "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": layer.opacity } },
    {
      id: `${id}-name`,
      type: "symbol",
      source: id,
      layout: { visibility, "symbol-placement": "line", "symbol-spacing": 400, "text-field": ["get", "label"], "text-font": ["Open Sans Bold"], "text-size": 11 },
      paint: { "text-color": "#FFFFFF", "text-halo-color": ["get", "color"], "text-halo-width": 1.5 },
    },
  ] as mapboxgl.AnyLayer[];
}

/** Counties filled by radon zone, thin outlines, the site's county outlined and the site dot. */
function radonLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  const polygon = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
  return [
    { id: `${id}-fill`, type: "fill", source: id, filter: polygon, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, filter: polygon, layout: { visibility }, paint: { "line-color": "#555555", "line-width": 0.6 } },
    {
      id: `${id}-site`,
      type: "circle",
      source: id,
      filter: ["==", ["get", "role"], "site"],
      layout: { visibility },
      paint: { "circle-color": SITE_DOT_COLOR, "circle-radius": 6, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5 },
    },
  ] as unknown as mapboxgl.AnyLayer[];
}

/** NHD surface water: waterbodies and areas filled, streams solid or dashed by flow, dams, names. */
function hydroLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  const cls = ["get", "cls"];
  const colour = (key: "color" | "fill") =>
    ["match", cls, ...Object.entries(HYDRO_STYLE).flatMap(([c, s]) => [c, s[key] ?? s.color]), "#2F80ED"];
  const polygon = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
  const line = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
  const pointType = ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false];
  const stream = (classes: string[], dash?: number[]) => ({
    type: "line",
    source: id,
    filter: ["all", line, ["in", cls, ["literal", classes]]],
    layout: { visibility, "line-cap": dash ? "butt" : "round" },
    paint: { "line-color": colour("color"), "line-width": layer.line_width, "line-opacity": layer.opacity, ...(dash ? { "line-dasharray": dash } : {}) },
  });
  return [
    { id: `${id}-fill`, type: "fill", source: id, filter: ["all", polygon, ["!=", cls, "dam"]], layout: { visibility }, paint: { "fill-color": colour("fill"), "fill-opacity": layer.opacity } },
    { id: `${id}-outline`, type: "line", source: id, filter: ["all", polygon, ["!=", cls, "dam"]], layout: { visibility }, paint: { "line-color": colour("color"), "line-width": 1, "line-opacity": layer.opacity } },
    { id: `${id}-perennial`, ...stream(["perennial", "canal"]) },
    { id: `${id}-intermittent`, ...stream(["intermittent"], [3, 2]) },
    { id: `${id}-ephemeral`, ...stream(["ephemeral"], [1, 2]) },
    { id: `${id}-dam`, type: "line", source: id, filter: ["all", ["!", pointType], ["==", cls, "dam"]], layout: { visibility }, paint: { "line-color": HYDRO_STYLE.dam.color, "line-width": 3 } },
    { id: `${id}-dam-point`, type: "circle", source: id, filter: ["all", pointType, ["==", cls, "dam"]], layout: { visibility }, paint: { "circle-color": HYDRO_STYLE.dam.color, "circle-radius": 4, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1 } },
    {
      id: `${id}-name`,
      type: "symbol",
      source: id,
      filter: ["all", line, ["!=", ["get", "name"], null], ["!=", cls, "dam"]],
      layout: { visibility, "symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["Open Sans Bold"], "text-size": 11 },
      paint: { "text-color": "#1F5FAF", "text-halo-color": "#FFFFFF", "text-halo-width": 1.5 },
    },
  ] as unknown as mapboxgl.AnyLayer[];
}

/** Aquifers filled by their colour, outlined, with their names. */
function aquiferLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": "#666666", "line-width": 0.8, "line-opacity": layer.opacity } },
  ] as mapboxgl.AnyLayer[];
}

/** Map units filled by class (hydric rating or soil property), outlined, with their symbols ("74"). */
function hydricLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": "#1A1A1A", "line-width": 1.2, "line-opacity": 0.8 } },
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      layout: { visibility, "text-field": ["get", "musym"], "text-font": ["Open Sans Bold"], "text-size": 12 },
      paint: { "text-color": "#C0392B", "text-halo-color": "#FFFFFF", "text-halo-width": 1.4 },
    },
  ] as mapboxgl.AnyLayer[];
}

/** Stream lines, with the names of named streams along them ("Cobb Creek"). */
function streamLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-line`, type: "line", source: id, layout: { visibility, "line-cap": "round" }, paint: { "line-color": layer.color, "line-width": layer.line_width, "line-opacity": layer.opacity } },
    {
      id: `${id}-name`,
      type: "symbol",
      source: id,
      filter: ["has", "gnis_name"],
      layout: { visibility, "symbol-placement": "line", "text-field": ["get", "gnis_name"], "text-font": ["Open Sans Bold"], "text-size": 11 },
      paint: { "text-color": "#FFFFFF", "text-halo-color": layer.color, "text-halo-width": 1.5 },
    },
  ] as mapboxgl.AnyLayer[];
}

const geologyCache = new Map<string, Promise<FeatureCollection>>();

/** Geologic map units (USGS SGMC) in a box, simplified to the map's detail. */
function geologyFeatures(bbox: [number, number, number, number]): Promise<FeatureCollection> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = geologyCache.get(key);
  if (!found) {
    found = (async () => {
      const params = new URLSearchParams({
        where: "1=1",
        geometry: key,
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "UNIT_NAME,ORIG_LABEL,AGE_MIN,AGE_MAX,MAJOR1,MAJOR2,MAJOR3,MINOR1,MINOR2,MINOR3,GENERALIZE,REFERENCE,STATE",
        outSR: "4326",
        geometryPrecision: "6",
        maxAllowableOffset: String(((bbox[2] - bbox[0]) / 3000).toFixed(6)),
        resultRecordCount: "2000",
        f: "geojson",
      });
      const response = await fetch(`${GEOLOGY_SERVICE}/query?${params}`);
      if (!response.ok) throw new Error(`USGS geologic map service answered ${response.status}`);
      const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
      if (body.error) throw new Error(`USGS geologic map: ${body.error.message ?? "query failed"}`);
      return { type: "FeatureCollection", features: body.features ?? [] } as FeatureCollection;
    })();
    found.catch(() => geologyCache.delete(key));
    geologyCache.set(key, found);
  }
  return found;
}

/** Units filled by their colour, thin outlines, and their map labels ("Kau"). */
function geologyLayers(layer: MapLayer): mapboxgl.AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": "#555555", "line-width": 0.6, "line-opacity": layer.opacity } },
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      layout: { visibility, "text-field": ["coalesce", ["get", "ORIG_LABEL"], ""], "text-font": ["Open Sans Bold"], "text-size": 11 },
      paint: { "text-color": "#333333", "text-halo-color": "#FFFFFF", "text-halo-width": 1.2 },
    },
  ] as mapboxgl.AnyLayer[];
}

/** The area each map's topographic picture covers, to tell when the view has moved off it. */
const topoAreas = new WeakMap<mapboxgl.Map, [number, number, number, number]>();

/**
 * The area to cut a topographic map to: the map's view with a quarter-width margin all round
 * (so small pans stay covered), or the site box before the map has a view. A smaller view
 * gets a sharper picture, since the backend draws whatever area it is given at full size.
 * Kept under the backend's 1-degree limit.
 */
function topoArea(map: mapboxgl.Map, site: [number, number, number, number]): [number, number, number, number] {
  const view = map.getBounds();
  let [w, s, e, n] = site;
  if (view) {
    const mx = (view.getEast() - view.getWest()) * 0.25;
    const my = (view.getNorth() - view.getSouth()) * 0.25;
    [w, s, e, n] = [view.getWest() - mx, view.getSouth() - my, view.getEast() + mx, view.getNorth() + my];
  }
  const cx = (w + e) / 2;
  const cy = (s + n) / 2;
  const half = (v: number) => Math.min(v, 0.49);
  return [cx - half((e - w) / 2), cy - half((n - s) / 2), cx + half((e - w) / 2), cy + half((n - s) / 2)];
}

/**
 * Whether the map's topographic picture no longer suits the view: the view reaches past it,
 * or is zoomed in so far that the picture would look blurred.
 */
export function topoNeedsRefresh(map: mapboxgl.Map): boolean {
  const area = topoAreas.get(map);
  const view = map.getBounds();
  if (!area || !view) return false;
  const outside = view.getWest() < area[0] || view.getSouth() < area[1] || view.getEast() > area[2] || view.getNorth() > area[3];
  const zoomedIn = view.getEast() - view.getWest() < (area[2] - area[0]) / 2.5;
  return outside || zoomedIn;
}

const landUseCache = new Map<string, Promise<{ pins: FeatureCollection; note: string }>>();

/** Wells and pipelines in the B6 note count within this distance of the site. */
const LAND_USE_WELLS_M = 3 * 1609.344;

/**
 * Industrial and commercial facilities around the site for B6 (US EPA Envirofacts, within
 * the layer's distance) as labelled pins, plus the note on them and on EPSA's wells and
 * pipelines within 3 miles.
 */
export function nearbyLandUses(layer: MapLayer, boundary: FeatureCollection | null): Promise<{ pins: FeatureCollection; note: string }> {
  const site = boundary ? featureBounds(boundary) : null;
  if (!boundary || !site) return Promise.resolve({ pins: EMPTY, note: "" });
  const within = layer.source.distance_m ?? 5 * 1609.344;
  const [w, s, e, n] = withContext(site, within);
  const key = [w, s, e, n].map((v) => v.toFixed(5)).join(",");
  let found = landUseCache.get(key);
  if (!found) {
    found = (async () => {
      const records = await Promise.all(
        FACILITY_LAYERS.map(async ({ id, kind }) => {
          const params = new URLSearchParams({
            where: "1=1",
            geometry: key,
            geometryType: "esriGeometryEnvelope",
            inSR: "4326",
            spatialRel: "esriSpatialRelIntersects",
            outFields: "registry_id,primary_name,city_name,latitude,longitude",
            returnGeometry: "false",
            f: "json",
          });
          const response = await fetch(`${FACILITY_SERVICE}/${id}/query?${params}`);
          if (!response.ok) throw new Error(`US EPA facilities answered ${response.status}`);
          const body = (await response.json()) as { error?: { message?: string }; features?: { attributes: Record<string, unknown> }[] };
          if (body.error) throw new Error(`US EPA facilities: ${body.error.message ?? "query failed"}`);
          return (body.features ?? []).map(({ attributes: a }): Facility => ({
            id: String(a.registry_id ?? `${a.longitude},${a.latitude}`),
            kind,
            name: String(a.primary_name ?? ""),
            city: String(a.city_name ?? ""),
            lng: Number(a.longitude),
            lat: Number(a.latitude),
          }));
        })
      );
      const facilities = facilitiesWithin(
        mergeFacilities(records.flat().filter((f) => Number.isFinite(f.lng) && Number.isFinite(f.lat))),
        boundary,
        within
      );
      const near = (key: string) =>
        epsaFeatures({ ...layer, source: { kind: "epsa-features", layer_key: key, distance_m: LAND_USE_WELLS_M } }, boundary).catch(() => EMPTY);
      const [wells, pipelines] = await Promise.all([near("oilGasWells"), near("pipelines")]);
      return {
        pins: groupFacilities(facilities),
        note: landUseNote(boundary, wells, facilities, pipelines, LAND_USE_WELLS_M, within),
      };
    })();
    found.catch(() => landUseCache.delete(key));
    landUseCache.set(key, found);
  }
  return found;
}

/** Named roads within 60 m of the boundary (Mapbox Tilequery along its edge), most-seen first. */
async function roadsBeside(boundary: FeatureCollection): Promise<string[]> {
  const token = mapboxgl.accessToken;
  if (!token) return [];
  const seen = new Map<string, number>();
  await Promise.all(
    edgeSamples(boundary).map(async ([lng, lat]) => {
      const url =
        `https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/tilequery/${lng.toFixed(6)},${lat.toFixed(6)}.json` +
        `?radius=60&layers=road&limit=10&geometry=linestring&access_token=${token}`;
      const response = await fetch(url);
      if (!response.ok) return;
      const body = (await response.json()) as { features?: { properties?: Record<string, unknown> }[] };
      for (const f of body.features ?? []) {
        const name = typeof f.properties?.name === "string" ? f.properties.name : "";
        if (name && NAMED_ROAD_CLASSES.includes(String(f.properties?.class))) seen.set(name, (seen.get(name) ?? 0) + 1);
      }
    })
  );
  return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name);
}

/** Parcel ID labels at each parcel's centre. */
function parcelLabels(layer: MapLayer): mapboxgl.AnyLayer {
  return {
    id: `${sourceId(layer)}-label`,
    type: "symbol",
    source: sourceId(layer),
    filter: ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false],
    layout: {
      visibility: layer.visible ? "visible" : "none",
      "text-field": ["coalesce", ["get", "parcel_id"], ["get", "apn"], ["get", "name"], ""],
      "text-font": ["Open Sans Bold"], // glyph set name only; drawn in Avenir via localFontFamily
      "text-size": 13,
      "symbol-placement": "point",
    },
    paint: { "text-color": "#FFFFFF", "text-halo-color": "#000000", "text-halo-width": 1.5 },
  };
}

// ------------------------------------------------------------------ NLCD classes in view

const NLCD_BY_RGB = new Map(
  NLCD_CLASSES.map((c) => [Number.parseInt(c.color.slice(1), 16), c.code] as const)
);
const nlcdCache = new Map<string, Promise<Map<number, number>>>();

function toMercator([lng, lat]: [number, number]): [number, number] {
  const r = 6378137;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return [(lng * Math.PI * r) / 180, r * Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360))];
}

/**
 * The NLCD classes covering at least ``minShare`` of the map's current view (0.02%: a few
 * pixels in the print picture, so small patches that show on the map are listed too).
 * Asks GeoServer for one small picture of the view in the land-cover style and
 * counts its pixels by colour: each class has its own exact colour, so the
 * legend lists what is actually on the map, as in a hand-made B2.
 */
/**
 * Share of the view (0–1) each NLCD class covers, by class code: EPSA's 2025 map, or the
 * Annual NLCD map of ``year``.
 */
export function nlcdSharesInView(map: mapboxgl.Map, year?: number): Promise<Map<number, number>> {
  const b = map.getBounds();
  if (!b) return Promise.resolve(new Map());
  const [x0, y0] = toMercator([b.getWest(), b.getSouth()]);
  const [x1, y1] = toMercator([b.getEast(), b.getNorth()]);
  const canvas = map.getCanvas();
  const width = 400;
  const height = Math.max(50, Math.round((width * canvas.clientHeight) / Math.max(1, canvas.clientWidth)));
  const bbox = [x0, y0, x1, y1].map((n) => n.toFixed(1)).join(",");
  const key = `${year ?? "epsa"}|${bbox}`;
  let found = nlcdCache.get(key);
  if (!found) {
    found = (async () => {
      const url =
        `${GEOSERVER_BASE_URL}/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.0` +
        "&LAYERS=epsa:Annual_NLCD_LndCov_2025_CU_C1V2&STYLES=epsa:usa_land_cover&FORMAT=image/png&TRANSPARENT=true" +
        `&WIDTH=${width}&HEIGHT=${height}&SRS=EPSG:3857&BBOX=${bbox}`;
      const response = year ? await fetch(nlcdYearImageUrl(year, bbox, width, height)) : await fetchGeoserver(url);
      if (!response.ok) throw new Error(`Land cover service answered ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      const scratch = document.createElement("canvas");
      scratch.width = bitmap.width;
      scratch.height = bitmap.height;
      const g = scratch.getContext("2d", { willReadFrequently: true });
      if (!g) return new Map();
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, scratch.width, scratch.height);
      const counts = new Map<number, number>();
      let opaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue; // no data
        opaque++;
        const code = NLCD_BY_RGB.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (code !== undefined) counts.set(code, (counts.get(code) ?? 0) + 1);
      }
      return new Map([...counts.entries()].map(([code, n]) => [code, opaque ? n / opaque : 0]));
    })();
    found.catch(() => nlcdCache.delete(key));
    nlcdCache.set(key, found);
  }
  return found;
}

/**
 * The NLCD classes covering at least ``minShare`` of the view (0.02%: a few pixels in the print
 * picture, so small patches that show on the map are listed too).
 */
export async function nlcdClassesInView(map: mapboxgl.Map, minShare = 0.0002): Promise<number[]> {
  const shares = await nlcdSharesInView(map);
  return [...shares.entries()].filter(([, share]) => share >= minShare).map(([code]) => code);
}

// ------------------------------------------------------------------ CDL crops in view

const CDL_COLOR_BY_RGB = new Map(CDL_CLASSES.map((c) => [Number.parseInt(c.color.slice(1), 16), c.color] as const));
const cdlCache = new Map<string, Promise<CropShares>>();

/** Share of each CDL class (by colour) of the whole view, of the site, and of the view outside the site. */
export interface CropShares {
  all: Map<string, number>;
  site: Map<string, number>;
  nearby: Map<string, number>;
}

/**
 * The crops on the map's current view: one small picture of the view from the CDL service,
 * counted by class colour (each class has its own exact colour), split into the pixels
 * inside the project boundary and those outside it.
 */
export function cdlSharesInView(map: mapboxgl.Map, boundary: FeatureCollection | null, year: number): Promise<CropShares> {
  const b = map.getBounds();
  const empty: CropShares = { all: new Map(), site: new Map(), nearby: new Map() };
  if (!b) return Promise.resolve(empty);
  const [x0, y0] = toMercator([b.getWest(), b.getSouth()]);
  const [x1, y1] = toMercator([b.getEast(), b.getNorth()]);
  const canvas = map.getCanvas();
  const width = 500;
  const height = Math.max(50, Math.round((width * canvas.clientHeight) / Math.max(1, canvas.clientWidth)));
  const bbox = [x0, y0, x1, y1].map((n) => n.toFixed(1)).join(",");
  const site = boundary ? featureBounds(boundary) : null;
  const key = `${year}|${bbox}|${site?.map((n) => n.toFixed(5)).join(",") ?? ""}`;
  let found = cdlCache.get(key);
  if (!found) {
    found = (async () => {
      const response = await fetch(cdlImageUrl(year, bbox, width, height));
      if (!response.ok) throw new Error(`Cropland Data Layer service answered ${response.status}`);
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) throw new Error("Cropland Data Layer service sent no picture");
      const bitmap = await createImageBitmap(blob);
      const scratch = document.createElement("canvas");
      scratch.width = bitmap.width;
      scratch.height = bitmap.height;
      const g = scratch.getContext("2d", { willReadFrequently: true });
      if (!g) return empty;
      // The site: the boundary drawn in the same pixel grid.
      if (boundary) {
        const toPixel = ([lng, lat]: number[]): [number, number] => {
          const [mx, my] = toMercator([lng, lat]);
          return [((mx - x0) / (x1 - x0)) * scratch.width, ((y1 - my) / (y1 - y0)) * scratch.height];
        };
        const path = new Path2D();
        const ring = (coords: number[][]) =>
          coords.forEach((c, i) => (i ? path.lineTo(...toPixel(c)) : path.moveTo(...toPixel(c))));
        for (const f of boundary.features) {
          const geom = f.geometry;
          if (geom?.type === "Polygon") geom.coordinates.forEach(ring);
          else if (geom?.type === "MultiPolygon") geom.coordinates.forEach((p) => p.forEach(ring));
        }
        g.fillStyle = "#000";
        g.fill(path, "evenodd");
      }
      const mask = g.getImageData(0, 0, scratch.width, scratch.height).data;
      g.clearRect(0, 0, scratch.width, scratch.height);
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, scratch.width, scratch.height);
      const all = new Map<string, number>();
      const inSite = new Map<string, number>();
      const outside = new Map<string, number>();
      let total = 0;
      let siteTotal = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue; // no data
        const color = CDL_COLOR_BY_RGB.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (!color) continue;
        total++;
        all.set(color, (all.get(color) ?? 0) + 1);
        const inside = mask[i + 3] >= 128;
        if (inside) siteTotal++;
        const bucket = inside ? inSite : outside;
        bucket.set(color, (bucket.get(color) ?? 0) + 1);
      }
      const share = (counts: Map<string, number>, of: number) =>
        new Map([...counts.entries()].map(([c, n]) => [c, of ? n / of : 0]));
      return { all: share(all, total), site: share(inSite, siteTotal), nearby: share(outside, total - siteTotal) };
    })();
    found.catch(() => cdlCache.delete(key));
    cdlCache.set(key, found);
  }
  return found;
}

// ------------------------------------------------------------------ high-resolution capture

/** Where the profile chart sits on a map of this size (lower right, above the credit). */
export function profileBox(width: number, height: number, density = 1) {
  const w = Math.round(width * 0.4);
  const h = Math.round(Math.min(height * 0.38, w * 0.55));
  const margin = Math.round(8 * density);
  return { x: width - w - margin, y: height - h - margin - Math.round(16 * density), w, h };
}

/** Target width of the captured map in device pixels (about 200 dpi across the 8.4 in map frame). */
const CAPTURE_PIXELS = 1800;

function waitFor(map: mapboxgl.Map, event: "load" | "idle", timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The map took too long to draw")), timeoutMs);
    map.once(event, () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Draw the figure's map off-screen at print density and return it as PNG.
 * Same size, centre, zoom and bearing as the map on the page, so it shows
 * exactly what the user framed; only the pixel density goes up.
 */
export function captureMapImage(
  figureMap: FigureMap,
  ctx: MapContext,
  view: { center: [number, number]; zoom: number; bearing: number; width: number; height: number }
): Promise<{ blob: Blob; widthM: number | null }> {
  // One capture at a time, and only once the user has paused: each one keeps the page busy for about a second.
  const run = captureQueue.then(async () => {
    await waitForQuiet();
    return captureNow(figureMap, ctx, view);
  });
  captureQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

let captureQueue: Promise<void> = Promise.resolve();
let lastInputAt = 0;
if (typeof window !== "undefined") {
  for (const type of ["pointerdown", "keydown", "wheel"]) {
    window.addEventListener(type, () => void (lastInputAt = Date.now()), { capture: true, passive: true });
  }
}

/** Resolves once there has been no typing, clicking or scrolling for ``quietMs``. */
async function waitForQuiet(quietMs = 2500): Promise<void> {
  for (;;) {
    const wait = lastInputAt + quietMs - Date.now();
    if (wait <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

async function captureNow(
  figureMap: FigureMap,
  ctx: MapContext,
  view: { center: [number, number]; zoom: number; bearing: number; width: number; height: number }
): Promise<{ blob: Blob; widthM: number | null }> {
  const basemap = await loadBasemapStyle(figureMap.view.basemap);
  const holder = document.createElement("div");
  holder.style.cssText = `position:fixed;left:-20000px;top:0;width:${view.width}px;height:${view.height}px;pointer-events:none;`;
  document.body.appendChild(holder);

  const density = Math.min(4, Math.max(1.5, CAPTURE_PIXELS / Math.max(view.width, 1)));
  const descriptor = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: () => density });
  let map: mapboxgl.Map | null = null;
  try {
    map = new mapboxgl.Map({
      container: holder,
      style: basemap.style,
      center: view.center,
      zoom: view.zoom,
      bearing: view.bearing,
      interactive: false,
      attributionControl: false,
      preserveDrawingBuffer: true,
      localFontFamily: MAP_LABEL_FONT,
      fadeDuration: 0,
      transformRequest: mapTransformRequest, // authenticated EPSA layers in the captured picture too
    });
    await waitFor(map, "load", 30000);
    const info = await applyLayers(map, figureMap.layers, ctx);
    // A picture missing a layer must not reach the PDF: report it instead (the page shows the error).
    const failedLayers = Object.keys(info.errors);
    if (failedLayers.length) {
      const names = failedLayers.map((id) => figureMap.layers.find((l) => l.id === id)?.name ?? "Layer");
      throw new Error(`Map picture not saved: ${names.join(", ")} could not be loaded`);
    }
    await waitFor(map, "idle", 45000);
    const widthM = mapWidthMetres(map);
    const usesGoogle =
      (figureMap.view.basemap === "google-satellite" || figureMap.view.basemap === "google-hybrid") && !basemap.fallbackReason;
    const credit = usesGoogle
      ? await googleCopyrightFor(map)
      : figureMap.view.basemap === "none"
        ? ""
        : figureMap.view.basemap === "satellite" || figureMap.view.basemap.startsWith("google")
          ? "© Mapbox © OpenStreetMap © Maxar"
          : "© Mapbox © OpenStreetMap";
    const blob = await withAttribution(map.getCanvas(), credit, info.profile, density);
    return { blob, widthM };
  } finally {
    if (descriptor) Object.defineProperty(window, "devicePixelRatio", descriptor);
    else delete (window as { devicePixelRatio?: number }).devicePixelRatio;
    map?.remove();
    holder.remove();
  }
}

async function googleCopyrightFor(map: mapboxgl.Map): Promise<string> {
  const bounds = map.getBounds();
  if (!bounds) return "Imagery ©Google";
  const { googleCopyright } = await import("./googleTiles");
  return googleCopyright(bounds, map.getZoom());
}

/**
 * PNG of the map with the imagery credit drawn in the bottom-right corner.
 * The on-screen attribution is HTML, so without this the PDF would have none,
 * and Google and Mapbox both require it wherever their imagery is shown.
 */
async function withAttribution(source: HTMLCanvasElement, credit: string, profile?: Profile, density = 1): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("The map image could not be made");
  // White under the map: the picture is a JPEG (no transparency), so the clear parts of a map
  // without a basemap ("None (white)", e.g. F12 radon zones) would otherwise print black.
  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(source, 0, 0);
  if (profile) {
    // The profile chart in the lower right, as on the page (ProfileOverlay).
    await document.fonts.load(`${Math.round(10 * density)}px "Avenir Next LT Pro"`);
    const box = profileBox(canvas.width, canvas.height, density);
    drawProfileChart(g, profile, box.x, box.y, box.w, box.h, density);
  }
  if (credit) {
    // About 5.5 pt on the printed page (the map frame is 605 pt wide).
    const size = Math.max(10, Math.round((canvas.width / 605) * 5.5));
    await document.fonts.load(`${size}px "Avenir Next LT Pro"`); // canvas text needs the web font loaded
    g.font = `${size}px "Avenir Next LT Pro", sans-serif`;
    const pad = Math.round(size * 0.35);
    const textWidth = Math.min(g.measureText(credit).width, canvas.width - 4 * pad);
    const boxW = textWidth + 2 * pad;
    const boxH = size + 2 * pad;
    g.fillStyle = "rgba(255,255,255,0.75)";
    g.fillRect(canvas.width - boxW, canvas.height - boxH, boxW, boxH);
    g.fillStyle = "#333333";
    g.textBaseline = "middle";
    g.fillText(credit, canvas.width - boxW + pad, canvas.height - boxH / 2, textWidth);
  }
  // JPEG at high quality: imagery compresses ~10x better than PNG with no visible loss in print.
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The map image could not be made"))), "image/jpeg", 0.9)
  );
}
