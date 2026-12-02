/**
 * Shared helpers for the Appendix G figures (threatened and endangered species screening):
 * ArcGIS queries, where a mapped feature lies relative to the site, and note wording.
 * Used by habitat.ts (G1), ecoregions.ts (G2), species.ts (G3), conservation.ts (G4) and
 * historic.ts (G5).
 */
import { bearing, booleanIntersects, centroid, nearestPointOnLine, point, pointToLineDistance, polygonToLine } from "@turf/turf";
import type { Feature, FeatureCollection, Geometry, LineString, MultiPolygon, Point, Polygon, Position } from "geojson";
import { clipSentences } from "./noteText";

export const MILE_M = 1609.344;
export type BBox = [number, number, number, number];

/** Notes print up to this many characters. */
export const NOTE_MAX = 400;

/** Texas, roughly (as in mapRender.ts), for the Texas-only sources. */
export const TEXAS: BBox = [-106.7, 25.8, -93.5, 36.6];

export const overlaps = (a: BBox, b: BBox) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

export interface QueryOptions {
  /** Envelope to search (EPSG:4326). */
  bbox?: BBox;
  where?: string;
  fields: string;
  /** Simplify geometries to this many degrees (maxAllowableOffset); 0/undefined keeps them. */
  offset?: number;
  /** Ask for attributes only. */
  noGeometry?: boolean;
  /** Most features to fetch (resultRecordCount). */
  limit?: number;
}

/** Features of one ArcGIS layer as GeoJSON (EPSG:4326). ``label`` names the service in errors. */
export async function queryLayer(layerUrl: string, options: QueryOptions, label: string): Promise<Feature[]> {
  const params = new URLSearchParams({
    where: options.where ?? "1=1",
    outFields: options.fields,
    outSR: "4326",
    returnGeometry: options.noGeometry ? "false" : "true",
    f: "geojson",
  });
  if (options.bbox) {
    params.set("geometry", options.bbox.map((v) => v.toFixed(5)).join(","));
    params.set("geometryType", "esriGeometryEnvelope");
    params.set("inSR", "4326");
    params.set("spatialRel", "esriSpatialRelIntersects");
  }
  if (options.offset) params.set("maxAllowableOffset", options.offset.toFixed(6));
  if (!options.noGeometry) params.set("geometryPrecision", "6");
  if (options.limit) params.set("resultRecordCount", String(options.limit));
  const response = await fetch(`${layerUrl}/query?${params}`);
  if (!response.ok) throw new Error(`${label} answered ${response.status}`);
  const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
  if (body.error) throw new Error(`${label}: ${body.error.message ?? "query failed"}`);
  return body.features ?? [];
}

/** A promise cache keyed by string; failed loads are forgotten so they can be retried. */
export function memo<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let found = cache.get(key);
  if (!found) {
    found = load();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

type Area = Feature<Polygon | MultiPolygon>;

/** The site's polygons. */
export function siteAreas(boundary: FeatureCollection): Area[] {
  return boundary.features.filter(
    (f): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass8 = (degrees: number) => COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** Every vertex of a geometry. */
function vertices(g: Geometry | null): Position[] {
  if (!g) return [];
  switch (g.type) {
    case "Point":
      return [g.coordinates];
    case "MultiPoint":
    case "LineString":
      return g.coordinates;
    case "MultiLineString":
    case "Polygon":
      return g.coordinates.flat();
    case "MultiPolygon":
      return g.coordinates.flat(2);
    case "GeometryCollection":
      return g.geometries.flatMap(vertices);
  }
}

/** The outline segments of a geometry as lines (rings of polygons, lines as they are). */
function outlines(g: Geometry | null): Feature<LineString>[] {
  if (!g) return [];
  const line = (coordinates: Position[]): Feature<LineString> => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
  switch (g.type) {
    case "LineString":
      return g.coordinates.length > 1 ? [line(g.coordinates)] : [];
    case "MultiLineString":
      return g.coordinates.filter((c) => c.length > 1).map(line);
    case "Polygon":
    case "MultiPolygon": {
      const lines = polygonToLine(g as Polygon | MultiPolygon);
      const parts: Feature<LineString>[] = [];
      const add = (f: Feature) => {
        if (f.geometry.type === "LineString") parts.push(f as Feature<LineString>);
        else if (f.geometry.type === "MultiLineString") (f.geometry.coordinates as Position[][]).forEach((c) => parts.push(line(c)));
      };
      if (lines.type === "FeatureCollection") lines.features.forEach(add);
      else add(lines as Feature);
      return parts;
    }
    case "GeometryCollection":
      return g.geometries.flatMap(outlines);
    default:
      return [];
  }
}

export interface Placement {
  /** The feature touches or overlaps the site. */
  onSite: boolean;
  /** Gap between the feature and the site boundary (0 when on site), metres. */
  edgeM: number;
  /** Which way the feature lies from the site centre ("north-east"). */
  direction: string;
}

/** Where a mapped feature (point, line or area) lies relative to the site. */
export function placeFeature(feature: Feature, boundary: FeatureCollection): Placement {
  const site = siteAreas(boundary);
  const centre = centroid({ type: "FeatureCollection", features: site });
  const own = vertices(feature.geometry);
  if (!own.length || !site.length) return { onSite: false, edgeM: Infinity, direction: "" };
  const onSite = site.some((s) => booleanIntersects(feature, s));
  // Nearest point pair between the feature and the site edge, both ways round.
  let best = Infinity;
  let at: Position = own[0];
  const siteEdges = site.flatMap((s) => outlines(s.geometry));
  for (const v of own) {
    for (const edge of siteEdges) {
      const d = pointToLineDistance(point(v), edge, { units: "meters" });
      if (d < best) {
        best = d;
        at = v;
      }
    }
  }
  const featureEdges = outlines(feature.geometry);
  for (const v of site.flatMap((s) => vertices(s.geometry))) {
    for (const edge of featureEdges) {
      const d = pointToLineDistance(point(v), edge, { units: "meters" });
      if (d < best) {
        best = d;
        at = nearestPointOnLine(edge, point(v)).geometry.coordinates;
      }
    }
  }
  // For an area around the site, point the direction at the area's own centre instead.
  const target = feature.geometry.type === "Point" ? point(own[0]) : onSite ? centroid(feature) : point(at);
  return { onSite, edgeM: onSite ? 0 : best, direction: compass8(bearing(centre as Feature<Point>, target)) };
}

/** Features this close to the boundary are described as adjoining it. */
export const ADJOINING_M = 30;

/** "about 1.3 mi south", "adjoining the site to the west". */
export function whereText(p: Placement): string {
  if (p.onSite) return "on the site";
  if (p.edgeM <= ADJOINING_M) return `adjoining the site to the ${p.direction}`;
  const miles = Math.max(0.1, p.edgeM / MILE_M);
  return `about ${miles.toFixed(1)} mi ${p.direction}`;
}

/** "1 mi", "0.5 mi", "5 mi". */
export const milesLabel = (metres: number) => `${+(metres / MILE_M).toFixed(1)} mi`;

/** "a, b and c". */
export const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));

/**
 * Join ``items`` into "a, b and c", dropping the last ones as "and N others" until ``build``
 * of the list fits ``max`` characters.
 */
export function fitList(items: string[], build: (list: string) => string, max = NOTE_MAX): string {
  for (let shown = items.length; shown >= 1; shown--) {
    const rest = items.length - shown;
    const list = rest ? `${items.slice(0, shown).join(", ")} and ${rest} other${rest > 1 ? "s" : ""}` : and(items);
    const text = build(list);
    if (text.length <= max) return text;
  }
  const text = build(items.length ? `${items[0]} and ${items.length - 1} others` : "");
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
}

/** Cut a note to fit the page. */
export const fit = (text: string, max = NOTE_MAX) => clipSentences(text, max);

/** "Southern Plains bumble bee": first letter upper case, the rest as published. */
export const sentenceCase = (s: string) => s.trim().replace(/^./, (c) => c.toUpperCase());

/** Upper-case words to Title Case ("OLIVER FAMILY" → "Oliver Family"); mixed case is kept. */
export function tidyName(raw: unknown): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s || /[a-z]/.test(s)) return s;
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** The first ``shown`` items as "a, b and c", or "a, b, c and 4 more" when some are left out. */
export function listMore(items: string[], shown: number): string {
  const rest = items.length - shown;
  return rest > 0 ? `${items.slice(0, shown).join(", ")} and ${rest} more` : and(items);
}

/** ``build(n)`` with the largest ``n`` (≤ ``most``) whose text fits the page. */
export function fitCount(build: (n: number) => string, most: number, max = NOTE_MAX): string {
  for (let n = Math.max(1, most); n >= 1; n--) {
    const text = build(n);
    if (text.length <= max) return text;
  }
  return fit(build(1), max);
}

/** Placeholder names publishers use for unknown values. */
export const known = (s: string) => (/^(unknown|unk|none|n\/a|null)\b/i.test(s.trim()) ? "" : s.trim());
