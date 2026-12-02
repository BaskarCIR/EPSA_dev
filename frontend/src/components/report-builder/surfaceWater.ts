/**
 * Shared pieces for the Appendix E surface-water figures (E3 watershed, E4 wetlands, E5 flood
 * zones, E6 constraints): ArcGIS REST queries, the site's polygons, the part of a polygon that
 * falls within the site, and where something lies relative to the site.
 */
import { area, bearing, bboxClip, booleanIntersects, centroid, distance, featureCollection, intersect, pointOnFeature } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon, Position } from "geojson";
import { clipSentences } from "./noteText";

export const MILE_M = 1609.344;
export const SQ_M_PER_ACRE = 4046.8564224;
/** Notes print up to this many characters. */
export const NOTE_MAX = 400;

export type Bbox = [number, number, number, number];
export type Area = Feature<Polygon | MultiPolygon>;

/** One ArcGIS REST query by envelope, as GeoJSON in WGS84; pages through large answers. */
export async function arcgisQuery(
  layerUrl: string,
  bbox: Bbox,
  opts: { where?: string; fields: string; offset?: number; publisher: string; pageSize?: number; maxPages?: number; signal?: AbortSignal }
): Promise<Feature[]> {
  const out: Feature[] = [];
  const pageSize = opts.pageSize ?? 0;
  for (let page = 0; page < (opts.maxPages ?? 1); page++) {
    const params = new URLSearchParams({
      where: opts.where ?? "1=1",
      geometry: bbox.map((v) => v.toFixed(5)).join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: opts.fields,
      outSR: "4326",
      geometryPrecision: "6",
      f: "geojson",
    });
    if (opts.offset) params.set("maxAllowableOffset", opts.offset.toFixed(6));
    if (pageSize) {
      params.set("resultOffset", String(page * pageSize));
      params.set("resultRecordCount", String(pageSize));
      params.set("orderByFields", "OBJECTID");
    }
    const response = await fetch(`${layerUrl}/query?${params}`, { signal: opts.signal });
    if (!response.ok) throw new Error(`${opts.publisher} answered ${response.status}`);
    const body = (await response.json()) as FeatureCollection & { error?: { message?: string }; exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean } };
    if (body.error) throw new Error(`${opts.publisher}: ${body.error.message ?? "query failed"}`);
    out.push(...(body.features ?? []));
    const more = body.exceededTransferLimit || body.properties?.exceededTransferLimit;
    if (!pageSize || !more || (body.features ?? []).length < pageSize) break;
  }
  return out;
}

/** The polygons of the project boundary. */
export function siteAreas(boundary: FeatureCollection | null): Area[] {
  return (boundary?.features ?? []).filter(
    (f): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
}

/** Square metres of the site. */
export function siteArea(boundary: FeatureCollection): number {
  return siteAreas(boundary).reduce((s, a) => s + area(a), 0);
}

const isArea = (f: Feature): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon";

/** The part of ``f`` within the site (null when they don't overlap). */
export function clipToSite(f: Feature, site: Area[]): Area | null {
  if (!isArea(f)) return null;
  const pieces: Area[] = [];
  for (const s of site) {
    if (!booleanIntersects(f, s)) continue;
    try {
      const cut = intersect(featureCollection([f, s]));
      if (cut) pieces.push(cut as Area);
    } catch {
      // Invalid geometry from the service: skip this piece rather than fail the figure.
    }
  }
  if (!pieces.length) return null;
  if (pieces.length === 1) return pieces[0];
  const coords = pieces.flatMap((p) => (p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates));
  return { type: "Feature", properties: {}, geometry: { type: "MultiPolygon", coordinates: coords } };
}

/** Square metres of ``f`` within the site. */
export function areaWithin(f: Feature, site: Area[]): number {
  const cut = clipToSite(f, site);
  return cut ? area(cut) : 0;
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const compass = (degrees: number) => COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** Which way ``point`` lies from the site's centre. */
export function directionFrom(boundary: FeatureCollection, point: Feature<Point> | Position): string {
  return compass(bearing(centroid(boundary), point as Feature<Point>));
}

/** Which side of the site an area within it is on ("the east side", "the centre"). */
export function sideOfSite(boundary: FeatureCollection, part: Feature): string {
  const site = centroid(boundary);
  const at = centroid(part);
  const metres = Math.sqrt(siteArea(boundary) / Math.PI);
  const off = (() => {
    const [x0, y0] = site.geometry.coordinates;
    const [x1, y1] = at.geometry.coordinates;
    const kx = Math.cos((y0 * Math.PI) / 180) * 111320;
    return Math.hypot((x1 - x0) * kx, (y1 - y0) * 110540);
  })();
  return off < metres * 0.25 ? "the centre" : `the ${compass(bearing(site, at))} side`;
}

/**
 * Shortest distance (metres) between a feature and the site's edge, and the point on the
 * feature nearest the site (both ways round, so a long straight edge facing the site counts).
 */
export function distanceToSite(f: Feature, site: Area[]): { metres: number; at: Position } {
  // Worked in flat local metres around the site (equirectangular): over the mile or two these
  // distances cover the error is far below a tenth of a percent, and plain arithmetic is
  // hundreds of times faster than turf's spherical maths. That matters: an NWI river polygon can
  // have 150,000 points (Colorado River at Grand Junction), which froze the page for 25 s.
  const best = { metres: Infinity, at: [0, 0] as Position };
  const siteRings = site.flatMap(ringsOf);
  const featureVertices = coordsOf(f);
  if (!siteRings.length || !featureVertices.length) return best;
  const [lng0, lat0] = siteRings[0][0];
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  const toXY = (p: Position): [number, number] => [(p[0] - lng0) * kx, (p[1] - lat0) * ky];
  const toLngLat = (x: number, y: number): Position => [lng0 + x / kx, lat0 + y / ky];
  const siteXY = siteRings.map((ring) => ring.map(toXY));
  const featureXY = featureVertices.map(toXY);
  const featureLines = outlineCoords(f).map((line) => line.map(toXY));

  // Squared distance from (px, py) to segment a–b, and where on the segment it is closest.
  const nearestOnSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
    const x = ax + t * dx;
    const y = ay + t * dy;
    return { d2: (px - x) ** 2 + (py - y) ** 2, x, y };
  };

  let bestD2 = Infinity;
  // The feature's points against the site's edges …
  for (const [px, py] of featureXY) {
    for (const ring of siteXY) {
      for (let i = 1; i < ring.length; i++) {
        const n = nearestOnSegment(px, py, ring[i - 1][0], ring[i - 1][1], ring[i][0], ring[i][1]);
        if (n.d2 < bestD2) {
          bestD2 = n.d2;
          best.at = toLngLat(px, py);
        }
      }
    }
  }
  // … and the site's corners against the feature's edges (a long straight edge facing the site).
  for (const ring of siteXY) {
    for (const [px, py] of ring) {
      for (const line of featureLines) {
        for (let i = 1; i < line.length; i++) {
          const n = nearestOnSegment(px, py, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
          if (n.d2 < bestD2) {
            bestD2 = n.d2;
            best.at = toLngLat(n.x, n.y);
          }
        }
      }
    }
  }
  best.metres = Math.sqrt(bestD2);
  return best;
}

/** The rings of a polygon feature (outer and holes). */
function ringsOf(f: Area): Position[][] {
  const g = f.geometry;
  return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
}

/** A feature's outline as lists of points: polygon rings or lines (points have none). */
function outlineCoords(f: Feature): Position[][] {
  const g = f.geometry;
  if (!g) return [];
  switch (g.type) {
    case "LineString":
      return [g.coordinates];
    case "MultiLineString":
    case "Polygon":
      return g.coordinates;
    case "MultiPolygon":
      return g.coordinates.flat();
    default:
      return [];
  }
}

/** Points every ``stepM`` metres along a line (for testing which parts lie within the site). */
export function densify(line: Position[], stepM = 20): Position[] {
  const out: Position[] = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.max(1, Math.ceil(distance(a, b, { units: "meters" }) / stepM));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (line.length) out.push(line[line.length - 1]);
  return out;
}

function coordsOf(f: Feature): Position[] {
  const g = f.geometry;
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
    default:
      return [];
  }
}

/** "about 0.3 mi" / "under 0.1 mi". */
export const miles = (m: number) => (m < 0.1 * MILE_M ? "under 0.1 mi" : `about ${(m / MILE_M).toFixed(1)} mi`);

export const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** Acres as the CIR figures print them: "1.56 ac", "<0.01 ac". */
export const acres = (sqm: number) => {
  const ac = sqm / SQ_M_PER_ACRE;
  return ac < 0.005 ? "<0.01 ac" : `${ac.toFixed(2)} ac`;
};

/** A point inside the part of ``f`` within ``bbox``, for a label (null when outside it). */
export function labelPoint(f: Feature, bbox: Bbox): Position | null {
  if (!isArea(f)) return null;
  try {
    const clipped = bboxClip(f, bbox);
    const g = clipped.geometry;
    const rings: Position[][] = g.type === "Polygon" ? (g.coordinates as Position[][]) : (g.coordinates as Position[][][]).flat();
    if (!rings.some((r) => r.length >= 4)) return null;
    return pointOnFeature(clipped).geometry.coordinates;
  } catch {
    return null;
  }
}

/** Fit sentences into a note, dropping the optional ones (highest rank first). */
export function fitNote(sentences: { text: string; rank: number }[]): string {
  let kept = sentences;
  for (let rank = Math.max(0, ...sentences.map((s) => s.rank)); rank >= 1; rank--) {
    if (kept.map((s) => s.text).join(" ").length <= NOTE_MAX) break;
    kept = kept.filter((s) => s.rank < rank);
  }
  const text = kept.map((s) => s.text).join(" ");
  return clipSentences(text, NOTE_MAX);
}
