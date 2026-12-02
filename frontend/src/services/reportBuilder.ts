import axios from "axios";
import type { FeatureCollection } from "geojson";

import { api } from "@/lib/api";

/** Mirrors backend app/services/report_builder/models.py */
export type BrandKey = "cir" | "solargistix";
export type LegendKind = "fill" | "line" | "dashed" | "point";

export interface LegendItem {
  label: string;
  kind: LegendKind;
  color: string;
  fill?: string | null;
}

export interface MapInformation {
  assessment_type: string;
  coordinate_system: string;
  coordinate_note?: string | null;
}

export interface TitleBlock {
  project: string;
  client: string;
  date: string;
  revision: string;
  prepared_by: string;
  checked_by: string;
  /** Not printed in the title block; page text can use it as {{location}}. */
  location?: string;
}

/** An extra project-wide value that page text uses as {{key}}. */
export interface Variable {
  key: string;
  label: string;
  value: string;
}

export interface AppendixFigurePage {
  brand: BrandKey;
  figure_id: string;
  title: string;
  appendix_title: string;
  legend: LegendItem[];
  map_information: MapInformation;
  notes: string[];
  title_block: TitleBlock;
  page_number?: number | null;
  /** data:image/png|jpeg or data:application/pdf;base64,... */
  map_image?: string | null;
  map_pdf_page?: number;
  /** Ground width shown by the map image, in metres (draws the scale bar). */
  map_width_m?: number | null;
}

export interface BrandOption {
  key: BrandKey;
  name: string;
  primary: string;
  accent: string;
  has_logo: boolean;
}

const BASE = "/report-builder";

/** Readable message from an axios error whose body was requested as a Blob. */
export async function describeReportBuilderError(error: unknown): Promise<string> {
  if (axios.isAxiosError(error) && error.response) {
    const { status, data } = error.response;
    try {
      const text = data instanceof Blob ? await data.text() : JSON.stringify(data);
      const body = JSON.parse(text) as { detail?: unknown };
      if (typeof body.detail === "string") return body.detail;
      if (body.detail && typeof body.detail === "object" && "message" in body.detail) {
        return String((body.detail as { message: unknown }).message);
      }
      if (Array.isArray(body.detail) && body.detail.length) {
        const first = body.detail[0] as { loc?: unknown[]; msg?: string };
        const field = Array.isArray(first.loc) ? first.loc.slice(1).join(" › ") : "";
        return field ? `${field}: ${first.msg ?? "invalid value"}` : first.msg ?? "Invalid input";
      }
    } catch {
      /* fall through */
    }
    if (status === 403) return "This tool is available to Cleantech Industry Resources users only.";
    return `Request failed (${status})`;
  }
  return error instanceof Error ? error.message : "Something went wrong";
}

// ---------------------------------------------------------------------------
// Appendix report documents (mirrors backend app/services/report_builder/document.py)
// ---------------------------------------------------------------------------

/** project-buffer: a ring around the boundary; project-parcels: the boundary's parcels, labelled. */
export type LayerSourceKind =
  | "project-boundary"
  /** A pin at the centre of the project boundary (A1). */
  | "project-location"
  | "epsa"
  | "kmz"
  | "arcgis"
  | "project-buffer"
  | "project-parcels"
  /** The project's state or county outline from EPSA's PostGIS tables. */
  | "epsa-boundary"
  /** Parcels adjoining the project boundary (surrounding properties), from EPSA's parcel tiles. */
  | "adjoining-parcels"
  /** EPSA points/lines (wells, pipelines …; ``layer_key``) within ``distance_m`` of the site. */
  | "epsa-features"
  /** USDA NASS Cropland Data Layer (crop types) for the year in ``layer_key``. */
  | "cdl"
  /** Buildings around the site (FEMA USA Structures) and EPSA substations, as labelled pins within ``distance_m``. */
  | "site-structures"
  /** Industrial and commercial facilities (US EPA Envirofacts) within ``distance_m``, as labelled pins. */
  | "epa-facilities"
  /** Aerial (USDA NAIP) or satellite (USGS Landsat) imagery of the year in ``layer_key`` (e.g. "1985"). */
  | "historical-imagery"
  /** The USGS topographic map of the year in ``layer_key`` (historical collection or US Topo), cut to the site. */
  | "topo-map"
  /** USGS Annual NLCD land cover of the year in ``layer_key`` (1985–2024), legend by class. */
  | "nlcd-year"
  /** Woodland (NLCD forest and woody wetland of the year in ``layer_key``) as solid colour: "Tree Canopy". */
  | "woodland"
  /** Geologic map units (USGS State Geologic Map Compilation) around the site, legend by unit. */
  | "geology"
  /** Streams and rivers (USGS NHD flowlines) around the site, named ones labelled. */
  | "streams"
  /** Soil map units within the site coloured by hydric rating (USDA Soil Data Access), legend by class. */
  | "hydric-soils"
  | "soil-property"
  | "site-land-cover"
  /** Slope classes within the site (< 10%, 10–15%, > 15%) from USGS 3DEP, legend by class. */
  | "slope-classes"
  /** An elevation profile across the site ("ns" or "ew" in ``layer_key``) from USGS 3DEP, with its chart. */
  | "elevation-profile"
  /** USGS 3DEP's slope map (yellow to red with steepness) over the area, with a terrain note. */
  | "slope-map"
  /** Aquifers around the site (TWDB major aquifers in Texas, USGS principal aquifers elsewhere), legend by aquifer. */
  | "aquifers"
  /** Surface water (USGS NHD): streams by flow, ponds, inundation areas and dams, legend by class. */
  | "hydrography"
  /** Oil and gas wells within ``distance_m`` (RRC in Texas, state records elsewhere), by type; ``layer_key`` "injection" = F11 view. */
  /** USGS WBD HUC-12 subwatersheds around the site (the site's filled, all labelled name + code). */
  | "watershed"
  /** USFWS NWI wetlands by type; acres within the site. layer_key "riverine" = riverine only (E6). */
  | "wetlands"
  /** FEMA NFHL flood hazard zones by zone, legend by zone present. */
  | "flood-zones"
  /** Environmental database records (EPA FRS / ECHO / CIMC, TCEQ in Texas; ``layer_key`` = dataset id: npl, sems, rcra, rcra_large, tanks, brownfields, landfills, tri, echo, facilities) within ``distance_m``, as pins coloured by class. */
  | "regulatory-records"
  /** USFWS designated critical habitat (final and proposed) around the site, legend by species. */
  | "critical-habitat"
  /** EPA Level III ecoregions around the site (Level IV named in the note), legend by ecoregion. */
  | "ecoregions"
  /** Federally listed/proposed species for the site (USFWS IPaC) with their USFWS ranges, legend by species. */
  | "species-ranges"
  /** Conservation easements (NCED) and protected areas (USGS PAD-US) within ``distance_m`` of the site. */
  | "conservation-lands"
  /** Historic resources within ``distance_m``: NRHP properties (NPS), THC markers and sites (Texas). */
  | "historic-resources"
  | "oil-gas-wells"
  /** Pipelines around the site (RRC in Texas, EIA national lines elsewhere), coloured by commodity. */
  | "oil-gas-pipelines"
  /** EPA Map of Radon Zones: the state's counties by zone, the site's county outlined. */
  | "radon-zones"
  /** Groundwater wells within ``distance_m`` (TWDB Groundwater Database in Texas, USGS elsewhere), labelled. */
  | "water-wells"
  /** Road names (Mapbox streets) drawn along the roads. */
  | "road-labels";

export interface LayerSource {
  kind: LayerSourceKind;
  /** EPSA map layer key (kind "epsa"). */
  layer_key?: string | null;
  /** conservation-lands: search this far instead when nothing is within ``distance_m`` (m). */
  fallback_m?: number | null;
  /** Uploaded KMZ/KML (kind "kmz"). */
  file_id?: string | null;
  file_name?: string | null;
  /** ArcGIS REST URL (kind "arcgis"): a MapServer, or a FeatureServer/MapServer layer. */
  url?: string | null;
  arcgis_type?: "map" | "feature" | null;
  /** ArcGIS filter; may use {{variables}}, e.g. STUSAB='{{state}}'. */
  where?: string | null;
  /** Ring width for project-buffer layers, in metres. */
  distance_m?: number | null;
  /** epsa-boundary: which outline. */
  boundary_level?: "state" | "county" | null;
}

export interface MapLayer {
  id: string;
  name: string;
  source: LayerSource;
  visible: boolean;
  color: string;
  fill?: string | null;
  opacity: number;
  line_width: number;
}

/** google-satellite: Google imagery (Map Tiles API), the default. The others are Mapbox styles. */
export type Basemap = "google-satellite" | "google-hybrid" | "satellite" | "streets" | "outdoors" | "light" | "none";

export interface MapViewState {
  center?: [number, number] | null;
  zoom?: number | null;
  bearing: number;
  basemap: Basemap;
  /** What a new map is first framed on: the site (unset) or the layer with this id. */
  fit_to?: string | null;
  /** Ground to show around that frame, in metres (e.g. B1: about a mile around the site). */
  context_m?: number | null;
}

export interface FigureMap {
  mode: "live" | "image";
  view: MapViewState;
  layers: MapLayer[];
  image_file_id?: string | null;
  image_file_name?: string | null;
  image_pdf_page: number;
  snapshot_file_id?: string | null;
  width_m?: number | null;
  /** Fingerprint of the map the export picture shows (see mapStatus.ts). */
  snapshot_key?: string | null;
  /** Layers that failed the last time the map was drawn, e.g. "Elevation Profile (W–E): Failed to fetch". */
  load_errors?: string[];
}

export interface ReportFigure {
  map_facts?: MapFacts;
  uid: string;
  figure_id: string;
  title: string;
  appendix: string;
  include: boolean;
  legend: LegendItem[];
  /** Legend follows the map's layers. Turns off when the legend is edited by hand; null on older reports. */
  legend_auto?: boolean | null;
  notes: string[];
  map_information: MapInformation;
  map: FigureMap;
}

/** Look of the pages; a custom theme makes a report white-label. */
export interface Theme {
  name: string;
  /** Printed in the logo box when there is no logo. */
  wordmark: string;
  primary: string;
  accent: string;
  label_fill: string;
  /** A logo shipped with EPSA. */
  logo_builtin?: "cir" | null;
  /** An uploaded logo (stored with the report or template). */
  logo_file_id?: string | null;
}

/** An appendix: key (A, B, …) and the title printed under each figure heading. */
export interface Section {
  key: string;
  title: string;
}

/** The "Appendices" list printed as the first page, linking to each appendix's first page. */
export interface ContentsPage {
  include: boolean;
  title: string;
  subtitle: string;
  heading: string;
  page_heading: string;
  /** Bottom right, e.g. "Phase I ESA (Desktop Report)". */
  footer: string;
}

/** The kinds of appendix report; a project has at most one of each. */
export type ReportType = "phase1_esa" | "biological" | "cultural" | "wetland";

export const REPORT_TYPES: { key: ReportType; label: string; short: string }[] = [
  { key: "phase1_esa", label: "Phase I Environmental Site Assessment", short: "Phase I ESA" },
  { key: "biological", label: "Biological Resources and T&E Species Assessment", short: "Biological & T&E" },
  { key: "cultural", label: "Cultural Resources Assessment", short: "Cultural Resources" },
  { key: "wetland", label: "Wetland Delineation", short: "Wetland Delineation" },
];

export const isReportType = (value: unknown): value is ReportType => REPORT_TYPES.some((t) => t.key === value);

export const reportTypeInfo = (type: ReportType | null | undefined) =>
  REPORT_TYPES.find((t) => t.key === type) ?? REPORT_TYPES[0];

/** The CIR built-in template a new report of each type starts from. */
export const DEFAULT_TEMPLATE_BY_TYPE: Record<ReportType, string> = {
  phase1_esa: "builtin-cir-esa",
  biological: "builtin-cir-biological",
  cultural: "builtin-cir-cultural",
  wetland: "builtin-cir-wetland",
};

/** Values worked out from a figure's own map, usable in its text as {{key}} (e.g. map_land_cover). */
export type MapFacts = Record<string, string>;

export interface ReportDocument {
  schema_version: number;
  /** Which assessment these appendices belong to (older reports: Phase I ESA). */
  report_type?: ReportType;
  theme: Theme;
  sections: Section[];
  title_block: TitleBlock;
  start_page: number;
  figures: ReportFigure[];
  template_id?: string | null;
  template_name?: string | null;
  /** Extra project variables (the title-block fields and company are built in). */
  variables?: Variable[];
  /** Facts read from the EPSA project (county, state, parcel IDs …), usable as {{county}} etc. */
  facts?: Record<string, string>;
  /** The contents page (filled in by the server; older local copies may lack it). */
  contents?: ContentsPage | null;
}

/** The contents page a report of this type starts with; mirrors backend default_contents. */
export function defaultContents(type: ReportType | null | undefined): ContentsPage {
  const info = reportTypeInfo(type);
  return {
    include: true,
    title: "APPENDICES",
    subtitle: `${info.label} (Desktop Report)`.toUpperCase(),
    heading: "LIST OF APPENDICES",
    page_heading: "PAGE NO.",
    footer: `${info.short} (Desktop Report)`,
  };
}

/** The document's contents page, or the default when it has none yet. */
export const contentsOf = (doc: ReportDocument): ContentsPage => doc.contents ?? defaultContents(doc.report_type);

export interface StoredReport {
  project_id: string;
  report_type?: ReportType;
  version: number;
  updated_at: string | null;
  updated_by: string;
  document: ReportDocument;
}

export interface UploadedFile {
  file_id: string;
  file_name: string;
  size: number;
}

/** The project's state, or a county in it, from EPSA's own boundary tables (GeoJSON). */
export async function fetchBoundary(level: "state" | "county", state: string, county?: string): Promise<FeatureCollection> {
  const res = await api.get<FeatureCollection>(`${BASE}/boundaries`, { params: { level, state, county } });
  return res.data;
}

/** What the backend says about the adjoining parcels, from ReportAll's records. */
export interface AdjoiningSummary {
  count: number;
  acres: number | null;
  /** County land-use classes, e.g. "Residential (5), Commercial (2)"; empty where the county has none. */
  land_use: string;
  /** USGS NLCD land cover across the parcels, e.g. "cropland 43%, grassland 39%". */
  land_cover: string;
  /** The one or two main covers, e.g. "cropland and grassland". */
  main_cover: string;
  /** One short sentence for the A5 notes. */
  text: string;
}

/** One of the project's own parcels as recorded by ReportAll (field names as on ReportAll parcels). */
export type SiteParcel = Record<string, unknown>;

/** Parcels around the project, their summary, and the parcels under the project itself. */
export type AdjoiningParcels = FeatureCollection & { summary?: AdjoiningSummary; site_parcels?: SiteParcel[] };

/** Parcels adjoining the project boundary, excluding the project's own parcels (GeoJSON). */
/** USGS topographic map pictures of a year around a box, placed by their corners. */
export interface TopoMaps {
  year: number;
  /** "USGS US Topo 7.5-minute map, Abbott, TX (2019), 1:24,000". */
  description: string;
  images: { url: string; coordinates: [number, number][] }[];
}

export async function fetchTopoMaps(year: number, bbox: [number, number, number, number]): Promise<TopoMaps> {
  const [west, south, east, north] = bbox;
  try {
    const res = await api.get<TopoMaps>(`${BASE}/topo-maps`, { params: { year, west, south, east, north }, timeout: 300000 });
    return res.data;
  } catch (err) {
    const detail = axios.isAxiosError(err) ? (err.response?.data as { detail?: unknown } | undefined)?.detail : null;
    throw new Error(typeof detail === "string" ? detail : `The USGS topographic map of ${year} could not be loaded`);
  }
}

export async function fetchAdjoiningParcels(boundary: FeatureCollection, excludeIds: string[]): Promise<AdjoiningParcels> {
  const res = await api.post<AdjoiningParcels>(`${BASE}/adjoining-parcels`, { boundary, exclude_ids: excludeIds });
  return res.data;
}

const projectBase = (projectId: string) => `${BASE}/projects/${encodeURIComponent(projectId)}`;
/** One of the project's reports: /projects/{id}/reports/{type}. */
const reportBase = (projectId: string, type: ReportType) => `${projectBase(projectId)}/reports/${type}`;

/** The project's report of this type, or null if none has been created yet. */
export async function fetchReport(projectId: string, type: ReportType): Promise<StoredReport | null> {
  try {
    const res = await api.get<StoredReport>(reportBase(projectId, type));
    return res.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      const detail = (error.response.data as { detail?: string })?.detail ?? "";
      if (/appendix report for this project yet/.test(detail)) return null;
    }
    throw error;
  }
}

export async function createReport(projectId: string, type: ReportType, templateId?: string): Promise<StoredReport> {
  const res = await api.post<StoredReport>(reportBase(projectId, type), templateId ? { template_id: templateId } : undefined);
  return res.data;
}

export class ReportConflictError<T = StoredReport> extends Error {
  constructor(public readonly server: T) {
    super("The report was changed somewhere else");
  }
}

/** Save; `baseVersion` 0 overwrites whatever is stored. Throws ReportConflictError on 409. */
export async function saveReport(
  projectId: string,
  type: ReportType,
  baseVersion: number,
  document: ReportDocument
): Promise<Omit<StoredReport, "document">> {
  try {
    const res = await api.put<Omit<StoredReport, "document">>(reportBase(projectId, type), {
      base_version: baseVersion,
      document,
    });
    return res.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 409) {
      throw new ReportConflictError(error.response.data.detail as StoredReport);
    }
    throw error;
  }
}

/** Only what changed since a saved version: changed top-level fields, changed figures and the order. */
export interface ReportChanges {
  fields: Partial<Omit<ReportDocument, "figures">>;
  figures?: { order?: string[]; changed: Record<string, ReportFigure> };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The changes from ``base`` to ``next``, or null when they are the same report. */
export function reportChanges(base: ReportDocument, next: ReportDocument): ReportChanges | null {
  const fields: Record<string, unknown> = {};
  for (const key of Object.keys(next) as (keyof ReportDocument)[]) {
    if (key !== "figures" && !same(base[key], next[key])) fields[key] = next[key];
  }
  const before = new Map(base.figures.map((f) => [f.uid, f]));
  const changed: Record<string, ReportFigure> = {};
  for (const f of next.figures) if (!same(before.get(f.uid), f)) changed[f.uid] = f;
  const order = next.figures.map((f) => f.uid);
  const orderChanged = !same(order, base.figures.map((f) => f.uid));
  const figures = orderChanged || Object.keys(changed).length ? { ...(orderChanged ? { order } : {}), changed } : undefined;
  if (!Object.keys(fields).length && !figures) return null;
  return { fields: fields as ReportChanges["fields"], ...(figures ? { figures } : {}) };
}

/**
 * Autosave: send only what changed since ``base`` (the copy saved as ``baseVersion``).
 * Nothing is sent when nothing changed; a full save is the fallback.
 */
export async function saveReportChanges(
  projectId: string,
  type: ReportType,
  baseVersion: number,
  base: ReportDocument | null,
  document: ReportDocument
): Promise<{ version: number }> {
  if (!base || baseVersion < 1) return saveReport(projectId, type, baseVersion, document);
  const changes = reportChanges(base, document);
  if (!changes) return { version: baseVersion }; // back to the saved copy: nothing to send
  try {
    const res = await api.patch<Omit<StoredReport, "document">>(reportBase(projectId, type), {
      base_version: baseVersion,
      ...changes,
    });
    return res.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 409) {
      throw new ReportConflictError(error.response.data.detail as StoredReport);
    }
    if (axios.isAxiosError(error) && error.response?.status === 422) {
      return saveReport(projectId, type, baseVersion, document); // e.g. an older server copy: send it whole
    }
    throw error;
  }
}

export async function uploadReportFile(projectId: string, file: Blob, fileName: string): Promise<UploadedFile> {
  const form = new FormData();
  form.append("file", file, fileName);
  const res = await api.post<UploadedFile>(`${projectBase(projectId)}/files`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export async function fetchReportFile(projectId: string, fileId: string): Promise<Blob> {
  const res = await api.get<Blob>(`${projectBase(projectId)}/files/${encodeURIComponent(fileId)}`, {
    responseType: "blob",
  });
  return res.data;
}

/** Render the current document (or one figure) as PDF, or as a Word file with format "docx". */
export async function renderReport(
  projectId: string,
  type: ReportType,
  document: ReportDocument,
  options: {
    figureUid?: string;
    download?: boolean;
    signal?: AbortSignal;
    format?: "pdf" | "docx";
    /** Only these appendix sections ("A", "B" …); pages keep their numbers in the whole report. */
    sections?: string[];
  } = {}
): Promise<Blob> {
  const res = await api.post<Blob>(
    `${reportBase(projectId, type)}/render`,
    { document, figure_uid: options.figureUid ?? null, sections: options.sections ?? null },
    {
      params: { download: options.download ?? false, format: options.format ?? "pdf" },
      responseType: "blob",
      signal: options.signal,
    }
  );
  return res.data;
}

export interface ReportSummary {
  project_id: string;
  report_type: ReportType;
  version: number;
  updated_at: string | null;
}

/** The organization's appendix reports (one row per project and report type). */
export async function fetchReportList(): Promise<ReportSummary[]> {
  const res = await api.get<{ reports: ReportSummary[] }>(`${BASE}/reports`);
  return res.data.reports;
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface TemplateSummary {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  version: number;
  updated_at: string | null;
  theme: Theme;
  /** The kind of report this template makes. */
  report_type: ReportType;
  section_count: number;
  figure_count: number;
}

export interface StoredTemplate extends TemplateSummary {
  body: ReportDocument;
}

export const DEFAULT_TEMPLATE_ID = "builtin-cir-esa";

export async function fetchTemplates(): Promise<TemplateSummary[]> {
  const res = await api.get<{ templates: TemplateSummary[] }>(`${BASE}/templates`);
  return res.data.templates;
}

export async function fetchTemplate(templateId: string): Promise<StoredTemplate> {
  const res = await api.get<StoredTemplate>(`${BASE}/templates/${encodeURIComponent(templateId)}`);
  return res.data;
}

/**
 * Copy a template (`cloneFrom`), save a project's report as a template (`fromProjectId` and
 * its `reportType`), or start blank (`reportType`: the kind of report the template makes).
 */
export async function createTemplate(input: {
  name: string;
  description?: string;
  cloneFrom?: string;
  fromProjectId?: string;
  reportType?: ReportType;
}): Promise<StoredTemplate> {
  const res = await api.post<StoredTemplate>(`${BASE}/templates`, {
    name: input.name,
    description: input.description ?? "",
    clone_from: input.cloneFrom ?? null,
    from_project_id: input.fromProjectId ?? null,
    report_type: input.reportType ?? null,
  });
  return res.data;
}

export async function saveTemplate(
  templateId: string,
  baseVersion: number,
  draft: { name: string; description: string; body: ReportDocument }
): Promise<TemplateSummary> {
  try {
    const res = await api.put<TemplateSummary>(`${BASE}/templates/${encodeURIComponent(templateId)}`, {
      base_version: baseVersion,
      ...draft,
    });
    return res.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 409) {
      throw new ReportConflictError(error.response.data.detail as StoredTemplate);
    }
    throw error;
  }
}

export async function deleteTemplate(templateId: string): Promise<void> {
  await api.delete(`${BASE}/templates/${encodeURIComponent(templateId)}`);
}

export async function uploadTemplateFile(templateId: string, file: Blob, fileName: string): Promise<UploadedFile> {
  const form = new FormData();
  form.append("file", file, fileName);
  const res = await api.post<UploadedFile>(`${BASE}/templates/${encodeURIComponent(templateId)}/files`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return res.data;
}

export async function fetchTemplateFile(templateId: string, fileId: string): Promise<Blob> {
  const res = await api.get<Blob>(
    `${BASE}/templates/${encodeURIComponent(templateId)}/files/${encodeURIComponent(fileId)}`,
    { responseType: "blob" }
  );
  return res.data;
}

/** Where a document's files (logo, maps) live: a project's report or a template. */
export type FileScope = { kind: "project"; id: string } | { kind: "template"; id: string };

export function uploadScopedFile(scope: FileScope, file: Blob, fileName: string): Promise<UploadedFile> {
  return scope.kind === "project" ? uploadReportFile(scope.id, file, fileName) : uploadTemplateFile(scope.id, file, fileName);
}

export function fetchScopedFile(scope: FileScope, fileId: string): Promise<Blob> {
  return scope.kind === "project" ? fetchReportFile(scope.id, fileId) : fetchTemplateFile(scope.id, fileId);
}
