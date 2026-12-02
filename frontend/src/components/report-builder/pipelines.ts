/**
 * Pipelines around a site (F13 "Pipelines").
 *
 * Texas: the Railroad Commission of Texas (RRC) public pipeline layer (operator, system,
 * commodity, diameter, status), which allows browser access. PHMSA's National Pipeline
 * Mapping System public viewer does not offer an open query service, so elsewhere the U.S.
 * Energy Information Administration's national pipeline layers are used (natural gas, crude
 * oil, petroleum products, hydrocarbon gas liquids, as hosted for HIFLD on ArcGIS Online);
 * those are national-scale lines and their positions are approximate.
 *
 * A pipeline is drawn as many segments; segments of the same operator, system and commodity
 * are grouped so one pipeline is counted once.
 */
import { bearing, booleanIntersects, booleanPointInPolygon, centroid, lineString, nearestPointOnLine, point, pointToLineDistance } from "@turf/turf";
import type { Feature, FeatureCollection, MultiLineString, MultiPolygon, Polygon, Position } from "geojson";

import type { LegendItem } from "@/services/reportBuilder";
import { and, compass16 } from "./oilGas";
import { clipSentences } from "./noteText";

export const RRC_PIPELINES_SERVICE = "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer/13";
const EIA_BASE = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services";
export const EIA_PIPELINE_LAYERS: { url: string; commodity: Commodity }[] = [
  { url: `${EIA_BASE}/Natural_Gas_Interstate_and_Intrastate_Pipelines_1/FeatureServer/0`, commodity: "natural-gas" },
  { url: `${EIA_BASE}/Crude_Oil_Trunk_Pipelines_1/FeatureServer/0`, commodity: "crude" },
  { url: `${EIA_BASE}/Petroleum_Products_Pipelines_1/FeatureServer/0`, commodity: "refined" },
  { url: `${EIA_BASE}/Hydrocarbon_Gas_Liquids_Pipelines_1/FeatureServer/0`, commodity: "hgl" },
];
const MILE_M = 1609.344;
const NOTE_MAX = 400;

export type Commodity = "refined" | "crude" | "natural-gas" | "hgl" | "co2" | "produced-water" | "other";

/** Map colour, legend label and note words (adjective before "pipeline") per commodity. */
export const COMMODITY_STYLE: Record<Commodity, { label: string; color: string; adjective: string }> = {
  refined: { label: "Pipeline – Refined Products", color: "#C00000", adjective: "refined-products" },
  crude: { label: "Pipeline – Crude Oil", color: "#8B4513", adjective: "crude-oil" },
  "natural-gas": { label: "Pipeline – Natural Gas", color: "#FFC000", adjective: "natural gas" },
  hgl: { label: "Pipeline – Highly Volatile / Gas Liquids", color: "#9C27B0", adjective: "gas-liquids" },
  co2: { label: "Pipeline – Carbon Dioxide", color: "#00B0F0", adjective: "carbon dioxide" },
  "produced-water": { label: "Pipeline – Produced Water", color: "#2F80ED", adjective: "produced-water" },
  other: { label: "Pipeline – Other", color: "#FF00FF", adjective: "" },
};

const COMMODITY_ORDER: Commodity[] = ["natural-gas", "crude", "refined", "hgl", "co2", "produced-water", "other"];

/** The commodity of an RRC COMMODITY_DESCRIPTION ("REFINED LIQUID PRODUCT", "HIGHLY VOLATILE LIQUID (HVL)" …). */
export function commodityOf(description: unknown): Commodity {
  const d = String(description ?? "").toLowerCase();
  if (/refined|product/.test(d)) return "refined";
  if (/crude/.test(d)) return "crude";
  if (/volatile|hvl|ngl|gas liquid|propane|butane|ethane/.test(d)) return "hgl";
  if (/carbon dioxide|co2/.test(d)) return "co2";
  if (/produced water|brine/.test(d)) return "produced-water";
  if (/natural gas|^gas$/.test(d)) return "natural-gas";
  return "other";
}

export type PipelineSource = "rrc" | "eia";

export interface PipelineSegment {
  operator: string;
  system: string;
  commodity: Commodity;
  /** RRC's commodity text ("REFINED LIQUID PRODUCT"), or the EIA layer's. */
  commodityText: string;
  diameterIn: number | null;
  status: string;
  paths: Position[][];
}

interface ArcgisLineBody {
  error?: { message?: string };
  exceededTransferLimit?: boolean;
  features?: { attributes: Record<string, unknown>; geometry?: { paths?: number[][][] } }[];
}

async function queryLines(url: string, bbox: [number, number, number, number], outFields: string, publisher: string): Promise<ArcgisLineBody["features"]> {
  const out: NonNullable<ArcgisLineBody["features"]> = [];
  for (let offset = 0; offset < 5000; offset += 1000) {
    const params = new URLSearchParams({
      where: "1=1",
      geometry: bbox.map((v) => v.toFixed(5)).join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields,
      returnGeometry: "true",
      geometryPrecision: "6",
      resultOffset: String(offset),
      resultRecordCount: "1000",
      f: "json",
    });
    const response = await fetch(`${url}/query?${params}`);
    if (!response.ok) throw new Error(`${publisher} answered ${response.status}`);
    const body = (await response.json()) as ArcgisLineBody;
    if (body.error) throw new Error(`${publisher}: ${body.error.message ?? "pipeline query failed"}`);
    out.push(...(body.features ?? []));
    if (!body.exceededTransferLimit || !(body.features ?? []).length) break;
  }
  return out;
}

const title = (s: unknown) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .replace(/\b(Llc|Lp|L\.p\.|Lc|Inc|Co)\b\.?/g, (m) => m.toUpperCase());

async function fetchRrc(bbox: [number, number, number, number]): Promise<PipelineSegment[]> {
  const features = await queryLines(RRC_PIPELINES_SERVICE, bbox, "OPERATOR,SYSTEM_NAME,COMMODITY_DESCRIPTION,DIAMETER,STATUS,T4PERMIT", "Railroad Commission of Texas");
  return (features ?? [])
    .filter((f) => f.geometry?.paths?.length)
    .map(({ attributes: a, geometry }) => ({
      operator: String(a.OPERATOR ?? "").trim(),
      system: String(a.SYSTEM_NAME ?? a.T4PERMIT ?? "").trim(),
      commodity: commodityOf(a.COMMODITY_DESCRIPTION),
      commodityText: String(a.COMMODITY_DESCRIPTION ?? "").trim(),
      diameterIn: Number(a.DIAMETER) > 0 ? Number(a.DIAMETER) : null,
      status: String(a.STATUS ?? "").trim(),
      paths: geometry!.paths as Position[][],
    }));
}

async function fetchEia(bbox: [number, number, number, number]): Promise<PipelineSegment[]> {
  const layers = await Promise.all(
    EIA_PIPELINE_LAYERS.map(async ({ url, commodity }) => {
      const features = await queryLines(url, bbox, "*", "U.S. EIA pipelines (HIFLD)");
      return (features ?? [])
        .filter((f) => f.geometry?.paths?.length)
        .map(({ attributes: a, geometry }) => ({
          operator: String(a.Opername ?? a.Operator ?? "").trim(),
          system: String(a.Pipename ?? a.TYPEPIPE ?? "").trim(),
          commodity,
          commodityText: COMMODITY_STYLE[commodity].label.replace("Pipeline – ", ""),
          diameterIn: null,
          status: String(a.Status ?? "").trim(),
          paths: geometry!.paths as Position[][],
        }));
    })
  );
  return layers.flat();
}

const cache = new Map<string, Promise<PipelineSegment[]>>();

/** Pipeline segments in ``bbox``: RRC's in Texas, else EIA's national layers (cached per box). */
export function pipelineSegments(bbox: [number, number, number, number], source: PipelineSource): Promise<PipelineSegment[]> {
  const key = `${source}|${bbox.map((v) => v.toFixed(4)).join(",")}`;
  let found = cache.get(key);
  if (!found) {
    found = source === "rrc" ? fetchRrc(bbox) : fetchEia(bbox);
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

export interface PipelineGroup {
  key: string;
  operator: string;
  system: string;
  commodity: Commodity;
  segments: PipelineSegment[];
  crosses: boolean;
  /** Nearest distance to the site boundary, metres (0 when it crosses the site). */
  edgeM: number;
  /** Which way the nearest point lies from the site centre. */
  direction: string;
}

const siteAreas = (boundary: FeatureCollection) =>
  boundary.features.filter((f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon");

const rings = (a: Feature<Polygon | MultiPolygon>): Position[][] => (a.geometry.type === "Polygon" ? a.geometry.coordinates : a.geometry.coordinates.flat());

/** One pipeline's key: operator + system + commodity. */
export const pipelineKey = (s: Pick<PipelineSegment, "operator" | "system" | "commodity">) =>
  `${s.operator.toUpperCase()}|${s.system.toUpperCase()}|${s.commodity}`;

/**
 * Pipelines (segments grouped by operator, system and commodity) within ``withinM`` of the
 * site, nearest first, with whether each crosses the site and how far and which way it lies.
 */
export function groupPipelines(segments: PipelineSegment[], boundary: FeatureCollection, withinM: number): PipelineGroup[] {
  const areas = siteAreas(boundary);
  if (!areas.length) return [];
  const centre = centroid({ type: "FeatureCollection", features: areas });
  const edges = areas.flatMap(rings).filter((r) => r.length > 1).map((r) => lineString(r));
  const vertices = areas.flatMap(rings).flat();
  const groups = new Map<string, PipelineGroup>();
  /** Each group's nearest path, for its direction: the side of the site the line runs on. */
  const nearestPath = new Map<string, Position[]>();
  for (const s of segments) {
    const key = pipelineKey(s);
    let g = groups.get(key);
    if (!g) {
      g = { key, operator: s.operator, system: s.system, commodity: s.commodity, segments: [], crosses: false, edgeM: Infinity, direction: "" };
      groups.set(key, g);
    }
    g.segments.push(s);
    for (const path of s.paths) {
      if (path.length < 2) continue;
      const line = lineString(path);
      if (!g.crosses && (areas.some((a) => booleanIntersects(line, a)) || path.some((p) => areas.some((a) => booleanPointInPolygon(point(p), a))))) {
        g.crosses = true;
      }
      // The nearest distance between two polylines lies at a vertex of one of them.
      let best = Infinity;
      for (const p of path) for (const e of edges) best = Math.min(best, pointToLineDistance(point(p), e, { units: "meters" }));
      for (const v of vertices) best = Math.min(best, pointToLineDistance(point(v), line, { units: "meters" }));
      if (best < g.edgeM) {
        g.edgeM = best;
        nearestPath.set(key, path);
      }
    }
    if (g.crosses) g.edgeM = 0;
  }
  for (const [key, path] of nearestPath) {
    const g = groups.get(key)!;
    g.direction = compass16(bearing(centre, nearestPointOnLine(lineString(path), centre)));
  }
  return [...groups.values()].filter((g) => g.crosses || g.edgeM <= withinM).sort((a, b) => a.edgeM - b.edgeM);
}

/** The lines to draw, coloured by commodity and labelled by it. */
export function pipelineLines(segments: PipelineSegment[]): FeatureCollection<MultiLineString> {
  return {
    type: "FeatureCollection",
    features: segments.map((s) => ({
      type: "Feature",
      properties: {
        commodity: s.commodity,
        color: COMMODITY_STYLE[s.commodity].color,
        label: COMMODITY_STYLE[s.commodity].label.replace("Pipeline – ", ""),
        operator: s.operator,
        system: s.system,
      },
      geometry: { type: "MultiLineString", coordinates: s.paths },
    })),
  };
}

/** Legend rows: one per commodity on the map (all lines drawn, not only those within range). */
export function pipelineLegend(segments: { commodity: Commodity }[]): LegendItem[] {
  const present = new Set(segments.map((s) => s.commodity));
  return COMMODITY_ORDER.filter((c) => present.has(c)).map((c) => ({ label: COMMODITY_STYLE[c].label, kind: "line", color: COMMODITY_STYLE[c].color }));
}

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const radiusText = (withinM: number) => `${+(withinM / MILE_M).toFixed(1)} mi`;

/** "about 80 m" under 0.1 mi, else "about 1.8 mi". */
export function distanceText(m: number): string {
  if (m < 0.1 * MILE_M) return `about ${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `about ${(m / MILE_M).toFixed(1)} mi`;
}

/** "ExxonMobil Pipeline Company LLC" → short operator for the note. */
export function shortOperator(operator: string): string {
  const suffix = /[\s,]+(LLC|L\.?P\.?|LC|Inc\.?|Co\.?|Company|Corporation|Corp\.?|Partners|Operating|Pipeline|Pipe Line|Midstream|Holdings)\s*$/i;
  let t = title(operator).trim();
  while (suffix.test(t)) t = t.replace(suffix, "").trim();
  t = t.replace(/^Exxonmobil/i, "ExxonMobil");
  return t || title(operator);
}

/** "refined-products pipelines" / "pipelines" when they differ. */
function kindWords(groups: PipelineGroup[]): string {
  const commodities = new Set(groups.map((g) => g.commodity));
  const one = groups.length === 1;
  if (commodities.size === 1) {
    const adj = COMMODITY_STYLE[groups[0].commodity].adjective;
    return `${adj ? `${adj} ` : ""}pipeline${one ? "" : "s"}`;
  }
  return one ? "pipeline" : "pipelines";
}

function placeText(g: PipelineGroup): string {
  if (g.crosses) return "crosses the site";
  return g.edgeM < 0.1 * MILE_M ? `passes ${distanceText(g.edgeM)} ${g.direction} of the site` : `is ${distanceText(g.edgeM)} ${g.direction}`;
}

/**
 * The F13 note, e.g. "Two refined-products pipelines lie within 2 mi. One (ExxonMobil) passes
 * about 80 m west of the site; the other (Magellan) is about 1.8 mi east-north-east. Neither
 * crosses the site."
 */
export function pipelinesNote(groups: PipelineGroup[], withinM: number, source: PipelineSource): string {
  const radius = radiusText(withinM);
  const caveat = source === "eia" ? " Lines are national-scale (EIA) and their positions are approximate." : "";
  if (!groups.length) return `No ${source === "rrc" ? "RRC-permitted " : ""}pipelines are mapped within ${radius} of the site.${caveat}`;
  const mixed = new Set(groups.map((g) => g.commodity)).size > 1;
  const who = (g: PipelineGroup, withCommodity: boolean) => {
    const parts = [withCommodity && COMMODITY_STYLE[g.commodity].adjective, shortOperator(g.operator)].filter(Boolean);
    return parts.length ? ` (${parts.join(", ")})` : "";
  };
  const crossing = groups.filter((g) => g.crosses).length;
  const ending =
    crossing === 0
      ? groups.length === 1
        ? " It does not cross the site."
        : groups.length === 2
          ? " Neither crosses the site."
          : " None crosses the site."
      : "";
  let body: string;
  if (groups.length === 1) {
    const g = groups[0];
    body = `One ${kindWords(groups)}${who(g, false)} lies within ${radius}; it ${placeText(g)}.`;
  } else if (groups.length === 2) {
    const [a, b] = groups;
    body = `${cap(count(2))} ${kindWords(groups)} lie within ${radius}. One${who(a, mixed)} ${placeText(a)}; the other${who(b, mixed)} ${placeText(b)}.`;
  } else {
    const shown = groups.slice(0, 3).map((g) => `one${who(g, mixed)} ${placeText(g).replace(/^is /, "")}`);
    const list = groups.length > 3 ? `${shown.join(", ")} and ${count(groups.length - 3)} more further out` : and(shown);
    body = `${cap(count(groups.length))} ${kindWords(groups)} lie within ${radius}: ${list}.`;
  }
  let text = `${body}${ending}${caveat}`;
  if (text.length > NOTE_MAX) text = `${body.replace(/ \([^)]*\)/g, "")}${ending}${caveat}`;
  return clipSentences(text, NOTE_MAX);
}

/** The data-source wording ({{map_pipelines_source}}). */
export function pipelineSourceText(source: PipelineSource): string {
  return source === "rrc"
    ? "Railroad Commission of Texas (RRC) public pipeline layer (T-4 permitted pipelines)"
    : "U.S. Energy Information Administration pipeline layers (natural gas, crude oil, petroleum products, HGL), via HIFLD";
}

