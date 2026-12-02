/**
 * Appendix H "Environmental Concern Register and Findings Maps" (H1–H5): notes composed from
 * the STRUCTURED results of the other layers in the same figure (NWI wetlands, FEMA flood
 * zones, NHD hydrography and edge heights, RRC pipelines and wells, EPA facility records,
 * NLCD tree canopy, EPSA transmission lines and FAA towers), never from their note text.
 *
 * mapRender fills a ``Findings`` object while it prepares the figure's layers, then calls
 * ``concernFacts`` once, which writes:
 *   map_onsite        H1 on-site concerns (NWI acres, tree canopy acres, the streams they follow)
 *   map_offsite       H2 off-site concerns (pipelines, O&G wells, industrial facilities, towers)
 *   map_contaminants  H3 regulated facilities within the search distance + other nearby sources
 *   map_migration     H4 inferred flow direction and a simple screening of each source
 *   map_constraints   H5 combined layout constraints with acres
 *
 * Migration screening rule (H4, inferred from the ground surface, not from groundwater data):
 *   - a source within the site (or a pipeline crossing it)                      -> Moderate
 *   - off site within 0.1 mi of the boundary, and not down-gradient              -> Low–Moderate
 *   - off site within 1/3 mi of the boundary, and up-gradient                    -> Low–Moderate
 *   - anything else                                                              -> Low
 * Up-gradient: the source lies opposite the inferred flow (more than 112.5° from every flow
 * direction); down-gradient: within 67.5° of a flow direction; otherwise cross-gradient. With
 * no inferred flow, every source counts as cross-gradient.
 */
import { booleanIntersects, centroid } from "@turf/turf";
import type { Feature, FeatureCollection, Point, Position } from "geojson";
import type { SiteCanopy } from "./canopy";
import { zoneWords, type FloodPlaced } from "./floodZones";
import type { EdgeHeight, Hydrography } from "./hydrography";
import type { PlacedOilGasWell } from "./oilGas";
import { COMMODITY_STYLE, distanceText, type PipelineGroup } from "./pipelines";
import { orgName, type DatasetId, type PlacedRecord } from "./regulatory";
import { placeOf } from "./structures";
import { and, compass, distanceToSite, fitNote, MILE_M, siteArea, siteAreas, SQ_M_PER_ACRE } from "./surfaceWater";
import { downstreamNamer } from "./waterConstraints";
import type { Wetlands } from "./wetlands";

// ------------------------------------------------------------------ inputs

export interface RecordFinding {
  dataset: DatasetId;
  /** The layer's records, placed against the site, nearest first. */
  placed: PlacedRecord[];
  /** The layer's search distance (m). */
  searchM: number;
}

/** What the figure's layers found, filled by mapRender while preparing them. */
export interface Findings {
  wetlands?: Pick<Wetlands, "within" | "features">;
  flood?: Pick<FloodPlaced, "within" | "siteSqm">;
  hydro?: Hydrography;
  heights?: EdgeHeight[];
  pipelines?: { groups: PipelineGroup[]; withinM: number };
  wells?: { placed: PlacedOilGasWell[]; withinM: number };
  regulatory?: RecordFinding[];
  canopy?: SiteCanopy;
  /** EPSA transmission lines (epsa-features "transmissionLines"). */
  transmission?: FeatureCollection;
  /** EPSA FAA antenna structures (epsa-features "asrTowers") and their search distance. */
  towers?: { data: FeatureCollection; withinM: number };
}

// ------------------------------------------------------------------ small helpers

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const mi1 = (m: number) => (m / MILE_M).toFixed(1);
const radiusText = (m: number) => `${+(m / MILE_M).toFixed(1)} mi`;
const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");

/** "about 24 ac", "about 3 ac", "about 1.6 ac", "<0.1 ac". */
export function acresText(sqm: number): string {
  const ac = sqm / SQ_M_PER_ACRE;
  if (ac < 0.05) return "<0.1 ac";
  return ac >= 2 ? `about ${Math.round(ac)} ac` : `about ${ac.toFixed(1)} ac`;
}

/** "about 1.0–1.5 mi" or "about 1.2 mi". */
function rangeText(metres: number[]): string {
  const lo = mi1(Math.min(...metres));
  const hi = mi1(Math.max(...metres));
  return lo === hi ? `about ${lo} mi` : `about ${lo}–${hi} mi`;
}

/** The most common values first (ties keep first-seen order). */
function byCount(values: string[]): string[] {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

const COMPASS16 = [
  "north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east",
  "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west",
];
/** Bearing (degrees) of a compass word ("west-north-west" → 292.5); NaN when unknown. */
export const bearingOf = (word: string) => {
  const i = COMPASS16.indexOf(word.trim().toLowerCase());
  return i < 0 ? Number.NaN : i * 22.5;
};
const angleBetween = (a: number, b: number) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};

/** A flat metre frame around the site, for many point-to-line distances. */
function frame(boundary: FeatureCollection) {
  const [lng0, lat0] = centroid({ type: "FeatureCollection", features: siteAreas(boundary) }).geometry.coordinates;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const ky = 110_540;
  const xy = ([lng, lat]: Position): [number, number] => [(lng - lng0) * kx, (lat - lat0) * ky];
  return { xy };
}

function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Whether segments ab and cd cross. */
function crosses(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const side = (p: [number, number], q: [number, number], r: [number, number]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** The site's rings in the frame. */
const siteRings = (boundary: FeatureCollection, xy: (p: Position) => [number, number]) =>
  siteAreas(boundary)
    .flatMap((a) => (a.geometry.type === "Polygon" ? a.geometry.coordinates : a.geometry.coordinates.flat()))
    .map((r) => r.map(xy));

/** Inside test in the frame (even-odd over all rings, so holes are outside). */
function insideSite(boundary: FeatureCollection, xy: (p: Position) => [number, number]) {
  const rings = siteRings(boundary, xy);
  const inRing = ([x, y]: [number, number], ring: [number, number][]) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  return (p: [number, number]) => rings.filter((r) => inRing(p, r)).length % 2 === 1;
}

const linesOf = (f: Feature): Position[][] =>
  f.geometry?.type === "LineString" ? [f.geometry.coordinates] : f.geometry?.type === "MultiLineString" ? f.geometry.coordinates : [];

const STREAM_CLASSES = new Set(["perennial", "intermittent", "ephemeral", "canal"]);
const streamName = (f: Feature) => {
  const n = String((f.properties as Record<string, unknown> | null)?.name ?? "").trim();
  return n && n !== "null" ? n : "";
};

/** NHD stream lines (as drawn by the hydrography layer) near the site, in the site frame. */
function streamSegments(hydro: FeatureCollection, boundary: FeatureCollection, reachM: number) {
  const { xy } = frame(boundary);
  const ring = siteAreas(boundary).flatMap((a) => (a.geometry.type === "Polygon" ? a.geometry.coordinates : a.geometry.coordinates.flat())).flat().map(xy);
  const [x0, x1] = [Math.min(...ring.map((p) => p[0])) - reachM, Math.max(...ring.map((p) => p[0])) + reachM];
  const [y0, y1] = [Math.min(...ring.map((p) => p[1])) - reachM, Math.max(...ring.map((p) => p[1])) + reachM];
  const out: { name: string; a: [number, number]; b: [number, number] }[] = [];
  for (const f of hydro.features) {
    if (!STREAM_CLASSES.has(String(f.properties?.cls))) continue;
    const name = streamName(f);
    for (const line of linesOf(f)) {
      const pts = line.map(xy);
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < y0 || Math.min(a[1], b[1]) > y1) continue;
        out.push({ name, a, b });
      }
    }
  }
  return { xy, segments: out };
}

// ------------------------------------------------------------------ streams the features follow

export interface StreamLinks {
  /** "the central drainage", "Cobb Creek" – the streams most of the points lie beside, most first. */
  labels: string[];
  /** Share of the points (0–1) within ``nearM`` of any stream. */
  riparianShare: number;
}

/**
 * NHD streams plus the outlines of NWI riverine polygons as unnamed streams: small on-site
 * drainages are often mapped by NWI but not by NHD.
 */
export function withRiverine(hydro: FeatureCollection, riverine: Feature[]): FeatureCollection {
  const extra: Feature[] = [];
  for (const f of riverine) {
    const g = f.geometry;
    const rings = g?.type === "Polygon" ? g.coordinates : g?.type === "MultiPolygon" ? g.coordinates.flat() : [];
    if (rings.length) extra.push({ type: "Feature", properties: { cls: "intermittent", name: null }, geometry: { type: "MultiLineString", coordinates: rings } });
  }
  return extra.length ? { type: "FeatureCollection", features: [...hydro.features, ...extra] } : hydro;
}

/**
 * Which NHD streams (and NWI riverine features) ``points`` (woodland samples, wetland vertices within the site) lie beside:
 * each point counts for the nearest stream within ``nearM``. Unnamed streams are one group,
 * described by where its points are on the site ("the central drainage"). Pure.
 */
export function corridorStreams(
  points: Position[],
  hydro: FeatureCollection,
  boundary: FeatureCollection,
  nearM = 120,
  riverine: Feature[] = []
): StreamLinks {
  if (!points.length || !siteAreas(boundary).length) return { labels: [], riparianShare: 0 };
  const { xy, segments } = streamSegments(withRiverine(hydro, riverine), boundary, nearM * 2);
  if (!segments.length) return { labels: [], riparianShare: 0 };
  const hits = new Map<string, Position[]>();
  let near = 0;
  for (const p of points) {
    const q = xy(p);
    // A named stream wins unless an unnamed one is clearly nearer (NWI riverine polygons run along named streams too).
    let named = { d: Infinity, name: "" };
    let unnamed = Infinity;
    for (const s of segments) {
      const d = segDist(q, s.a, s.b);
      if (s.name) {
        if (d < named.d) named = { d, name: s.name };
      } else if (d < unnamed) unnamed = d;
    }
    const name = named.d <= nearM && named.d <= unnamed + 30 ? named.name : unnamed <= nearM ? "" : null;
    if (name === null) continue;
    near++;
    hits.set(name, [...(hits.get(name) ?? []), p]);
  }
  // The unnamed drainage itself: its parts within the site, away from the named streams.
  const inside = insideSite(boundary, xy);
  const namedSegs = segments.filter((s) => s.name);
  const mids = segments
    .filter((s) => !s.name)
    .map((s): [number, number] => [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2])
    .filter((m) => inside(m) && !namedSegs.some((n) => segDist(m, n.a, n.b) <= 75));
  const labels = [...hits.entries()]
    .filter(([, pts]) => pts.length >= Math.max(1, near * 0.1))
    .sort((a, b) => b[1].length - a[1].length)
    .map(([name, pts]) => {
      if (name) return name;
      // Where it is on the site: near the middle (within half the site's radius) reads as "central".
      const at = mids.length ? mids : pts.map(xy);
      const [mx, my] = [at.reduce((s, p) => s + p[0], 0) / at.length, at.reduce((s, p) => s + p[1], 0) / at.length];
      const radius = Math.sqrt(siteArea(boundary) / Math.PI);
      return Math.hypot(mx, my) < radius * 0.5 ? "the central drainage" : `the ${compass((Math.atan2(mx, my) * 180) / Math.PI)} drainage`;
    });
  return { labels, riparianShare: near / points.length };
}

/** Named NHD streams that cross the site or run within ``hugM`` of its boundary. Pure. */
export function siteStreams(hydro: FeatureCollection, boundary: FeatureCollection, hugM = 75): { named: string[]; unnamedInside: boolean } {
  const site = siteAreas(boundary);
  if (!site.length) return { named: [], unnamedInside: false };
  const { xy } = frame(boundary);
  const rings = siteRings(boundary, xy);
  const inside = insideSite(boundary, xy);
  const edge = (p: [number, number]) => {
    let best = Infinity;
    for (const r of rings) for (let i = 1; i < r.length; i++) best = Math.min(best, segDist(p, r[i - 1], r[i]));
    return best;
  };
  const named = new Set<string>();
  let unnamedInside = false;
  for (const f of hydro.features) {
    if (!STREAM_CLASSES.has(String(f.properties?.cls))) continue;
    const name = streamName(f);
    const pts = linesOf(f).flat().map(xy);
    if (name) {
      if (named.has(name)) continue;
      // Vertices inside or near the edge, or the boundary's corners near the line (sparse lines), or a crossing.
      const segs = linesOf(f).map((l) => l.map(xy));
      const near =
        pts.some((p) => inside(p) || edge(p) <= hugM) ||
        rings.some((r) => r.some((c) => segs.some((l) => l.some((p, i) => i > 0 && segDist(c, l[i - 1], p) <= hugM)))) ||
        segs.some((l) => l.some((p, i) => i > 0 && rings.some((r) => r.some((c, k) => k > 0 && crosses(l[i - 1], p, r[k - 1], c)))));
      if (near) named.add(name);
    } else if (!unnamedInside && pts.some((p) => inside(p) && edge(p) > hugM)) {
      unnamedInside = true;
    }
  }
  return { named: [...named], unnamedInside };
}

// ------------------------------------------------------------------ inferred flow (H4)

export interface InferredFlow {
  /** Compass directions (8-point) the ground falls toward, most first ([] when nearly level). */
  toward: string[];
  /** The stream the low edge drains to ("" when none is mapped within 400 m of it). */
  receiving: string;
}

/** A stream this close to the lowest edge is where the site drains (as in the E2 note). */
const OUTLET_M = 400;

/**
 * Shallow groundwater / runoff direction inferred from the ground: the sides of the site where
 * the boundary is lowest (3DEP edge heights, lowest 15% of the range), and the NHD stream nearest
 * the lowest point (followed downstream to a name). Pure.
 */
export function inferFlow(hydro: Pick<Hydrography, "network"> | undefined, boundary: FeatureCollection, heights: EdgeHeight[]): InferredFlow | null {
  if (heights.length < 4 || !siteAreas(boundary).length) return null;
  const centre = centroid({ type: "FeatureCollection", features: siteAreas(boundary) });
  const { xy } = frame(boundary);
  const c = xy(centre.geometry.coordinates);
  const zs = heights.map((h) => h.z);
  const [low, high] = [Math.min(...zs), Math.max(...zs)];
  const lowPoints = heights.filter((h) => h.z <= low + (high - low) * 0.15).sort((a, b) => a.z - b.z);
  const sideOf = (p: Position) => {
    const [x, y] = xy(p);
    return compass((Math.atan2(x - c[0], y - c[1]) * 180) / Math.PI);
  };
  const sides = byCount(lowPoints.map((h) => sideOf(h.at)));
  const share = (side: string) => lowPoints.filter((h) => sideOf(h.at) === side).length / lowPoints.length;
  const toward = high - low < 1 ? [] : sides.filter((s) => share(s) >= 0.25).slice(0, 2);
  let receiving = "";
  if (hydro?.network.length) {
    const outlet = xy(lowPoints[0].at);
    let nearest: { d: number; f: Feature } | null = null;
    for (const f of hydro.network) {
      for (const line of linesOf(f)) {
        const pts = line.map(xy);
        for (let i = 1; i < pts.length; i++) {
          const d = segDist(outlet, pts[i - 1], pts[i]);
          if (!nearest || d < nearest.d) nearest = { d, f };
        }
      }
    }
    if (nearest && nearest.d <= OUTLET_M) {
      const p = (nearest.f.properties ?? {}) as Record<string, unknown>;
      const own = String(p.gnis_name ?? p.GNIS_NAME ?? p.name ?? "").trim();
      receiving = own && own !== "null" ? own : downstreamNamer(hydro.network)(nearest.f);
    }
  }
  return { toward, receiving };
}

// ------------------------------------------------------------------ facilities

/** How a note names a record of each dataset ("a RCRA hazardous-waste transporter"). */
export function recordKind(dataset: DatasetId, cls: string): string {
  switch (dataset) {
    case "npl":
      return "a Superfund (NPL) site";
    case "sems":
      return cls === "npl" ? "a Superfund (NPL) site" : "a Superfund (SEMS, non-NPL) site";
    case "rcra_large":
      return cls === "tsd" ? "a RCRA treatment, storage and disposal facility" : cls === "lqg" ? "a RCRA large quantity generator" : "a RCRA hazardous-waste transporter";
    case "rcra":
      return "a RCRA hazardous-waste handler";
    case "tanks":
      return "a petroleum storage tank site";
    case "brownfields":
      return cls === "rcra-ca" ? "a RCRA corrective action site" : "a Brownfields property";
    case "landfills":
      return "a landfill";
    case "tri":
      return "a TRI reporter";
    case "echo":
      return "an EPA ECHO facility";
    case "facilities":
      return "a registered industrial facility";
  }
}

/** Which dataset names a facility listed in several (the most specific first). */
const KIND_ORDER: DatasetId[] = ["npl", "sems", "brownfields", "rcra_large", "landfills", "tri", "tanks", "rcra", "facilities", "echo"];

export interface FacilitySite {
  name: string;
  city: string;
  kind: string;
  dataset: DatasetId;
  inside: boolean;
  adjoining: boolean;
  edgeM: number;
  direction: string;
  /** Within its layer's search distance. */
  within: boolean;
}

const nameKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Records of every regulatory layer as one list of places (one per facility), nearest first. Pure. */
export function facilitySites(found: RecordFinding[]): FacilitySite[] {
  const out: FacilitySite[] = [];
  const rank = (d: DatasetId) => KIND_ORDER.indexOf(d);
  for (const f of found) {
    for (const r of f.placed) {
      const site: FacilitySite = {
        name: r.name ? orgName(r.name) : "",
        city: r.city ? orgName(r.city) : "",
        kind: recordKind(f.dataset, r.cls),
        dataset: f.dataset,
        inside: r.inside,
        adjoining: r.adjoining,
        edgeM: r.edgeM,
        direction: r.direction,
        within: r.inside || r.edgeM <= f.searchM,
      };
      const twin = out.find(
        (o) => (site.name && nameKey(o.name) === nameKey(site.name) && Math.abs(o.edgeM - site.edgeM) < 400) || (Math.abs(o.edgeM - site.edgeM) < 1 && o.direction === site.direction && o.name === site.name)
      );
      if (!twin) out.push(site);
      else {
        if (rank(site.dataset) < rank(twin.dataset)) Object.assign(twin, { kind: site.kind, dataset: site.dataset });
        twin.within ||= site.within;
        if (!twin.city) twin.city = site.city;
      }
    }
  }
  return out.sort((a, b) => a.edgeM - b.edgeM);
}

/** Where a facility is, as a note says it: "adjoining the west boundary", "about 1.0 mi north-west". */
const whereText = (s: Pick<FacilitySite, "inside" | "adjoining" | "edgeM" | "direction">) =>
  s.inside ? "within the site" : s.adjoining ? `adjoining the ${s.direction} boundary` : `${distanceText(s.edgeM)} ${s.direction}`;

/** The nearest group of facilities: those within 1 mi further than the nearest (at most six). */
export function facilityCluster(sites: FacilitySite[]): { sites: FacilitySite[]; city: string; direction: string } | null {
  if (!sites.length) return null;
  const nearest = sites[0].edgeM;
  const group = sites.filter((s) => s.edgeM <= nearest + MILE_M).slice(0, 6);
  return { sites: group, city: byCount(group.map((s) => s.city))[0] ?? "", direction: byCount(group.map((s) => s.direction))[0] ?? "" };
}

// ------------------------------------------------------------------ lines and points from EPSA

/** Transmission lines crossing the site and within 0.1 mi of it. Pure. */
export function transmissionPlace(lines: FeatureCollection, boundary: FeatureCollection): { crossing: number; adjoining: number } {
  const site = siteAreas(boundary);
  let crossing = 0;
  let adjoining = 0;
  for (const f of lines.features) {
    if (f.geometry?.type !== "LineString" && f.geometry?.type !== "MultiLineString") continue;
    if (site.some((a) => booleanIntersects(f, a))) crossing++;
    else if (distanceToSite(f, site).metres <= 0.1 * MILE_M) adjoining++;
  }
  return { crossing, adjoining };
}

/** Tower points placed against the site, nearest first, within ``withinM``. Pure. */
export function placeTowers(points: FeatureCollection, boundary: FeatureCollection, withinM: number) {
  return points.features
    .filter((f): f is Feature<Point> => f.geometry?.type === "Point")
    .map((f) => placeOf(f, boundary))
    .filter((p) => p.inside || p.edgeM <= withinM)
    .sort((a, b) => a.edgeM - b.edgeM);
}

// ------------------------------------------------------------------ phrases

const pipeAdj = (g: Pick<PipelineGroup, "commodity">) => COMMODITY_STYLE[g.commodity].adjective;
const pipeNoun = (g: Pick<PipelineGroup, "commodity">) => `${pipeAdj(g) ? `${pipeAdj(g)} ` : ""}pipeline`;

/** "a refined-products pipeline lies about 80 m west of the site" / "… crosses the site". */
function pipelinePhrase(g: PipelineGroup): string {
  const noun = pipeNoun(g);
  return g.crosses ? `${article(noun)} ${noun} crosses the site` : `${article(noun)} ${noun} lies ${distanceText(g.edgeM)} ${g.direction} of the site`;
}

/** "O&G well records lie about 1.0–1.5 mi south-east" / "an O&G well record (dry hole) lies about 1.2 mi south". */
function wellsPhrase(wells: PlacedOilGasWell[]): string {
  if (wells.length === 1) {
    const w = wells[0];
    const status = w.status ? ` (${w.status.toLowerCase()})` : "";
    return `an O&G well record${status} lies about ${mi1(w.edgeM)} mi ${w.direction}`;
  }
  const dirs = byCount(wells.map((w) => w.direction));
  if (dirs.length <= 2) return `O&G well records lie ${rangeText(wells.map((w) => w.edgeM))} ${and(dirs)}`;
  return `${count(wells.length)} O&G well records lie ${rangeText(wells.map((w) => w.edgeM))} away, the nearest ${wells[0].direction}`;
}

// ------------------------------------------------------------------ H1 on-site concerns

export interface OnSiteInput {
  /** NWI types within the site (undefined when the figure has no NWI layer). */
  wetlands?: { type: string; sqm: number }[];
  /** Woodland within the site (undefined when the figure has no canopy layer). */
  canopySqm?: number;
  /** Most canopy lies beside streams. */
  riparian?: boolean;
  /** The streams the canopy / wetlands follow ("the central drainage", "Cobb Creek"). */
  streams?: string[];
  /** Transmission lines crossing the site (undefined: no transmission layer). */
  transmissionCrossing?: number;
  /** Transmission lines not crossing it but within 0.1 mi of it. */
  transmissionAdjoining?: number;
  /** Pipelines crossing the site and wells within it (when those layers are in the figure). */
  pipelinesCrossing?: PipelineGroup[];
  wellsInside?: PlacedOilGasWell[];
}

/** "riverine", "forested/shrub wetland", "emergent wetland", "pond". */
export const wetlandWords = (type: string) => type.replace(/^Freshwater /, "").replace(/^Freshwater Pond$/, "pond").toLowerCase();

/**
 * The H1 note, e.g. "On site: NWI riverine and forested/shrub wetland features (about 3 ac in
 * total) and riparian tree canopy (about 24 ac) along the central drainage and Cobb Creek."
 */
export function onSiteNote(input: OnSiteInput): string {
  const wet = (input.wetlands ?? []).filter((w) => w.sqm > 0);
  const total = wet.reduce((s, w) => s + w.sqm, 0);
  const canopy = input.canopySqm ?? 0;
  const parts: string[] = [];
  if (wet.length) {
    // Types under 0.05 ac are counted in the total but not named (a sliver at the edge).
    const named = wet.filter((w) => w.sqm >= 0.05 * SQ_M_PER_ACRE);
    const types = (named.length ? named : wet).map((w) => wetlandWords(w.type));
    const one = types.length === 1 && wet.length === 1;
    parts.push(`NWI ${and(types)} feature${one ? "" : "s"} (${acresText(total)}${one ? "" : " in total"})`);
  }
  if (canopy >= 0.05 * SQ_M_PER_ACRE) parts.push(`${input.riparian ? "riparian " : ""}tree canopy (${acresText(canopy)})`);
  const sentences: { text: string; rank: number }[] = [];
  if (parts.length) {
    const along = input.streams?.length ? ` along ${and(input.streams)}` : "";
    sentences.push({ text: `On site: ${and(parts)}${along}.`, rank: 0 });
  } else {
    const none = [input.wetlands !== undefined && "NWI wetlands", input.canopySqm !== undefined && "tree canopy"].filter(Boolean) as string[];
    sentences.push({ text: none.length ? `No ${and(none)} ${none.length > 1 ? "are" : "is"} mapped within the site.` : "No on-site concerns were mapped.", rank: 0 });
  }
  const crossing = input.pipelinesCrossing ?? [];
  if (crossing.length) sentences.push({ text: `${cap(and(crossing.map((g) => `${article(pipeNoun(g))} ${pipeNoun(g)}`)))} cross${crossing.length > 1 ? "" : "es"} the site.`, rank: 0 });
  const inside = input.wellsInside ?? [];
  if (inside.length) sentences.push({ text: `${cap(count(inside.length))} O&G well record${inside.length > 1 ? "s lie" : " lies"} within the site.`, rank: 0 });
  if (input.transmissionCrossing !== undefined) {
    const n = input.transmissionCrossing;
    sentences.push(
      n
        ? { text: `${cap(count(n))} transmission line${n > 1 ? "s cross" : " crosses"} the site.`, rank: 1 }
        : input.transmissionAdjoining
          ? { text: `No transmission lines cross the site; ${input.transmissionAdjoining > 1 ? `${count(input.transmissionAdjoining)} lie` : "one lies"} within 0.1 mi of it.`, rank: 1 }
          : { text: "No transmission lines cross the site.", rank: 2 }
    );
  }
  sentences.push({ text: "NWI and canopy limits are mapped, not field-delineated.", rank: 3 });
  return fitNote(sentences);
}

// ------------------------------------------------------------------ H2 off-site concerns

export interface OffSiteInput {
  pipelines?: { groups: PipelineGroup[]; withinM: number };
  wells?: { placed: PlacedOilGasWell[]; withinM: number };
  /** Registered industrial facilities (EPA FRS) and how far was searched (m). */
  facilities?: { sites: FacilitySite[]; searchedM: number };
  towers?: { placed: { edgeM: number; direction: string; inside: boolean }[]; withinM: number };
}

/**
 * The H2 note, e.g. "A refined-products pipeline lies about 80 m west of the site. O&G well
 * records lie about 1.0–1.5 mi south-east, and industrial facilities are in Hillsboro, about
 * 4.0–4.8 mi north-west."
 */
export function offSiteNote(input: OffSiteInput): string {
  const sentences: { text: string; rank: number }[] = [];
  if (input.pipelines) {
    const { groups, withinM } = input.pipelines;
    if (!groups.length) sentences.push({ text: `No pipelines are mapped within ${radiusText(withinM)} of the site.`, rank: 0 });
    else {
      sentences.push({ text: `${cap(pipelinePhrase(groups[0]))}.`, rank: 0 });
      const more = groups.length - 1;
      if (more) sentences.push({ text: `${cap(count(more))} other pipeline${more > 1 ? "s lie" : " lies"} within ${radiusText(withinM)}.`, rank: 2 });
    }
  }
  const clauses: string[] = [];
  if (input.wells) {
    const off = input.wells.placed.filter((w) => !w.inside);
    clauses.push(off.length ? wellsPhrase(off) : `no O&G well records lie within ${radiusText(input.wells.withinM)}`);
  }
  if (input.facilities) {
    const cluster = facilityCluster(input.facilities.sites.filter((s) => !s.inside));
    if (!cluster) clauses.push(`no registered industrial facility lies within ${radiusText(input.facilities.searchedM)}`);
    else if (cluster.sites.length === 1) {
      const s = cluster.sites[0];
      const label = s.name ? ` (${s.name})` : "";
      clauses.push(`the nearest registered industrial facility${label} is ${s.city ? `in ${s.city}, ` : ""}${whereText(s)}`);
    } else {
      const where = `${rangeText(cluster.sites.map((s) => s.edgeM))} ${cluster.direction}`;
      clauses.push(cluster.city ? `industrial facilities are in ${cluster.city}, ${where}` : `industrial facilities lie ${where}`);
    }
  }
  if (clauses.length) sentences.push({ text: `${cap(clauses.join(", and "))}.`, rank: 0 });
  if (input.towers) {
    const t = input.towers.placed;
    sentences.push(
      t.length
        ? { text: `The nearest FAA-registered tower is ${t[0].inside ? "within the site" : `${distanceText(t[0].edgeM)} ${t[0].direction}`}.`, rank: 1 }
        : { text: `No FAA-registered towers are mapped within ${radiusText(input.towers.withinM)}.`, rank: 2 }
    );
  }
  return sentences.length ? fitNote(sentences) : "";
}

// ------------------------------------------------------------------ H3 facilities and contaminants

export interface ContaminantsInput {
  facilities: FacilitySite[];
  /** The largest search distance of the regulatory layers (m), for "within 1 mi". */
  searchM: number;
  pipelines?: { groups: PipelineGroup[]; withinM: number };
  wells?: { placed: PlacedOilGasWell[]; withinM: number };
}

/**
 * The H3 note, e.g. "One regulated facility lies within 1 mi: Bobcat Contracting LLC, a RCRA
 * hazardous-waste transporter adjoining the west boundary. Other potential off-site sources are
 * the refined-products pipeline about 80 m west and O&G well records about 1.0–1.5 mi south-east."
 */
export function contaminantsNote(input: ContaminantsInput): string {
  const radius = radiusText(input.searchM);
  const within = input.facilities.filter((s) => s.within);
  const item = (s: FacilitySite) => `${s.name ? `${s.name} (${s.kind.replace(/^an? /, "")})` : cap(s.kind)} ${whereText(s)}`;
  const sentences: { text: string; rank: number }[] = [];
  if (!within.length) sentences.push({ text: `No regulated facility lies within ${radius}.`, rank: 0 });
  else if (within.length <= 3) {
    const n = within.length;
    sentences.push({ text: `${cap(count(n))} regulated facilit${n > 1 ? "ies lie" : "y lies"} within ${radius}: ${and(within.map(item))}.`, rank: 0 });
  } else {
    sentences.push({ text: `${cap(count(within.length))} regulated facilities lie within ${radius}; the nearest are ${and(within.slice(0, 2).map(item))}.`, rank: 0 });
  }
  const others: string[] = [];
  const pipe = input.pipelines?.groups[0];
  if (pipe) others.push(pipe.crosses ? `the ${pipeNoun(pipe)} crossing the site` : `the ${pipeNoun(pipe)} ${distanceText(pipe.edgeM)} ${pipe.direction}`);
  const wells = input.wells?.placed ?? [];
  if (wells.length) {
    const inside = wells.filter((w) => w.inside);
    if (inside.length) others.push(`${count(inside.length)} O&G well record${inside.length > 1 ? "s" : ""} within the site`);
    else {
      const dirs = byCount(wells.map((w) => w.direction)).slice(0, 2);
      others.push(`O&G well record${wells.length > 1 ? "s" : ""} ${rangeText(wells.map((w) => w.edgeM))} ${and(dirs)}`);
    }
  }
  if (others.length) sentences.push({ text: `${within.length ? "Other" : "The nearest"} potential off-site sources are ${and(others)}.`, rank: 1 });
  else if (input.pipelines || input.wells) sentences.push({ text: "No pipelines or O&G well records are mapped nearby.", rank: 1 });
  return fitNote(sentences);
}

// ------------------------------------------------------------------ H4 migration pathways

export type Screen = "Moderate" | "Low–Moderate" | "Low";
export type Gradient = "up" | "cross" | "down";

export interface ScreenedSource {
  /** How the note names it: "the refined-products pipeline", "Bobcat Contracting LLC". */
  label: string;
  inside: boolean;
  edgeM: number;
  direction: string;
  gradient: Gradient;
  screen: Screen;
}

/** Up-, cross- or down-gradient of the site for a source lying ``direction`` of it. */
export function gradientOf(direction: string, toward: string[]): Gradient {
  const b = bearingOf(direction);
  if (!toward.length || Number.isNaN(b)) return "cross";
  const nearest = Math.min(...toward.map((t) => angleBetween(b, bearingOf(t))));
  return nearest <= 67.5 ? "down" : nearest >= 112.5 ? "up" : "cross";
}

/** The screening rule (see the module comment). */
export function screenOf(s: { inside: boolean; edgeM: number; gradient: Gradient }): Screen {
  if (s.inside) return "Moderate";
  if (s.edgeM <= 0.1 * MILE_M && s.gradient !== "down") return "Low–Moderate";
  if (s.edgeM <= MILE_M / 3 && s.gradient === "up") return "Low–Moderate";
  return "Low";
}

/** Each potential source of the figure, screened. Pure. */
export function screenSources(
  input: { pipelines?: PipelineGroup[]; wells?: PlacedOilGasWell[]; facilities?: FacilitySite[] },
  flow: InferredFlow | null
): ScreenedSource[] {
  const toward = flow?.toward ?? [];
  const raw: Omit<ScreenedSource, "gradient" | "screen">[] = [
    ...(input.pipelines ?? []).map((g) => ({ label: `the ${pipeNoun(g)}`, inside: g.crosses, edgeM: g.edgeM, direction: g.direction })),
    ...(input.wells ?? []).map((w) => ({ label: "an O&G well record", inside: w.inside, edgeM: w.edgeM, direction: w.direction })),
    ...(input.facilities ?? []).filter((s) => s.within).map((s) => ({ label: s.name || s.kind, inside: s.inside, edgeM: s.edgeM, direction: s.direction })),
  ];
  return raw
    .map((s) => {
      const gradient = gradientOf(s.direction, toward);
      return { ...s, gradient, screen: screenOf({ ...s, gradient }) };
    })
    .sort((a, b) => a.edgeM - b.edgeM);
}

/**
 * The H4 note, e.g. "Shallow groundwater and runoff are inferred to flow east and south toward
 * Cobb Creek. No on-site source was identified. The refined-products pipeline (about 80 m west)
 * and Bobcat Contracting LLC (adjoining, west) screen Low–Moderate; all other mapped features
 * screen Low."
 */
export function migrationNote(flow: InferredFlow | null, sources: ScreenedSource[]): string {
  const sentences: { text: string; rank: number }[] = [];
  if (!flow) sentences.push({ text: "Flow direction could not be inferred (no ground heights).", rank: 0 });
  else if (!flow.toward.length) {
    sentences.push({ text: `The site is nearly level; shallow groundwater and runoff are inferred to move${flow.receiving ? ` toward ${flow.receiving}` : " slowly with no clear direction"}.`, rank: 0 });
  } else {
    sentences.push({ text: `Shallow groundwater and runoff are inferred to flow ${and(flow.toward)}${flow.receiving ? ` toward ${flow.receiving}` : ""}.`, rank: 0 });
  }
  const tag = (s: ScreenedSource) =>
    s.inside ? `${s.label} (on site)` : `${s.label} (${s.edgeM < 30 ? "adjoining to the" : distanceText(s.edgeM)} ${s.direction})`;
  const dedupe = (list: ScreenedSource[]) => {
    // Several well records read as one item.
    const wells = list.filter((s) => s.label === "an O&G well record");
    const rest = list.filter((s) => s.label !== "an O&G well record").map(tag);
    if (wells.length === 1) rest.push(tag(wells[0]));
    else if (wells.length > 1) rest.push(`${count(wells.length)} O&G well records`);
    return rest;
  };
  const moderate = sources.filter((s) => s.screen === "Moderate");
  const lowMod = sources.filter((s) => s.screen === "Low–Moderate");
  sentences.push({ text: moderate.length ? `${cap(and(dedupe(moderate)))} screen${moderate.length > 1 ? "" : "s"} Moderate.` : "No on-site source was identified.", rank: 0 });
  if (lowMod.length) {
    const rest = sources.length > moderate.length + lowMod.length ? "; all other mapped features screen Low" : "";
    sentences.push({ text: `${cap(and(dedupe(lowMod)))} screen${lowMod.length > 1 ? "" : "s"} Low–Moderate${rest}.`, rank: 0 });
  } else if (sources.length > moderate.length) {
    sentences.push({ text: `All mapped ${moderate.length ? "off-site " : ""}features screen Low.`, rank: 0 });
  } else if (!sources.length) {
    sentences.push({ text: "No potential off-site sources were mapped nearby.", rank: 0 });
  }
  return fitNote(sentences);
}

// ------------------------------------------------------------------ H5 combined constraints

export interface ConstraintsInput {
  /** Named streams crossing or along the site. */
  streams: string[];
  /** An unnamed drainage crosses the site (named only when no named stream is listed). */
  drainage?: boolean;
  /** FEMA zones within the site. */
  flood?: { cls: string; zone: string; sqm: number }[];
  wetlandsSqm?: number;
  canopySqm?: number;
  riparian?: boolean;
  /** Pipelines crossing the site or within 0.1 mi of it. */
  pipelines?: PipelineGroup[];
  transmissionCrossing?: number;
  wellsInside?: number;
}

const floodLabel = (cls: string, zone: string) =>
  cls === "1pct" ? `Zone ${zone.trim().toUpperCase()} floodplain` : cls === "0.2pct" ? "0.2% annual chance floodplain" : zoneWords(cls as Parameters<typeof zoneWords>[0], zone);

/**
 * The H5 note, e.g. "Combined constraints for layout screening: Cobb Creek corridor, Zone A
 * floodplain (about 30 ac), NWI features (about 3 ac), riparian tree canopy (about 24 ac) and
 * the adjoining refined-products pipeline (about 80 m west)."
 */
export function constraintsNote(input: ConstraintsInput): string {
  const items: string[] = [];
  if (input.streams.length) items.push(`${and(input.streams)} corridor${input.streams.length > 1 ? "s" : ""}`);
  else if (input.drainage) items.push("the on-site drainage corridor");
  const zones = new Map<string, number>();
  for (const z of input.flood ?? []) {
    const label = floodLabel(z.cls, z.zone);
    zones.set(label, (zones.get(label) ?? 0) + z.sqm);
  }
  for (const [label, sqm] of [...zones.entries()].sort((a, b) => b[1] - a[1])) items.push(`${label} (${acresText(sqm)})`);
  if ((input.wetlandsSqm ?? 0) > 0) items.push(`NWI features (${acresText(input.wetlandsSqm!)})`);
  if ((input.canopySqm ?? 0) >= 0.05 * SQ_M_PER_ACRE) items.push(`${input.riparian ? "riparian " : ""}tree canopy (${acresText(input.canopySqm!)})`);
  for (const g of input.pipelines ?? []) {
    items.push(g.crosses ? `the ${pipeNoun(g)} crossing the site` : `the adjoining ${pipeNoun(g)} (${distanceText(g.edgeM)} ${g.direction})`);
  }
  if (input.transmissionCrossing) items.push(input.transmissionCrossing > 1 ? `${count(input.transmissionCrossing)} transmission lines crossing the site` : "the transmission line crossing the site");
  if (input.wellsInside) items.push(`${count(input.wellsInside)} O&G well record${input.wellsInside > 1 ? "s" : ""} on site`);
  if (!items.length) return "No mapped stream, floodplain, wetland, tree-canopy or pipeline constraints were identified within or adjoining the site.";
  return fitNote([
    { text: `Combined constraints for layout screening: ${and(items)}.`, rank: 0 },
    { text: "Acres are within the site and approximate.", rank: 1 },
  ]);
}

// ------------------------------------------------------------------ all H facts from the findings

const ADJOINING_PIPE_M = 0.1 * MILE_M;

/**
 * The Appendix H facts from what the figure's layers found (pure): each is written only when
 * its inputs are on the figure.
 */
export function concernFacts(f: Findings, boundary: FeatureCollection | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!boundary || !siteAreas(boundary).length) return out;
  const hydro = f.hydro?.features;
  const wetlandsWithin = f.wetlands?.within;
  const wetlandSqm = wetlandsWithin?.reduce((s, w) => s + w.sqm, 0);
  const transmission = f.transmission ? transmissionPlace(f.transmission, boundary) : undefined;

  // Points of the on-site features, for the streams they follow.
  const site = siteAreas(boundary);
  const wetPoints: Position[] = [];
  if (f.wetlands && wetlandsWithin?.length) {
    for (const w of f.wetlands.features.features) {
      if (w.geometry?.type !== "Polygon" && w.geometry?.type !== "MultiPolygon") continue;
      const rings = w.geometry.type === "Polygon" ? w.geometry.coordinates : w.geometry.coordinates.flat();
      for (const p of rings.flat()) if (site.some((a) => booleanIntersects({ type: "Point", coordinates: p }, a))) wetPoints.push(p);
    }
  }
  const riverine = (f.wetlands?.features.features ?? []).filter((w) => w.properties?.type === "Riverine");
  const canopyLinks = hydro && f.canopy ? corridorStreams(f.canopy.points, hydro, boundary, 120, riverine) : null;
  const links = hydro ? (canopyLinks?.labels.length ? canopyLinks : corridorStreams(wetPoints, hydro, boundary, 120, riverine)) : null;
  const riparian = (canopyLinks?.riparianShare ?? 0) >= 0.5;

  // H1
  if (f.wetlands || f.canopy) {
    out.map_onsite = onSiteNote({
      wetlands: wetlandsWithin,
      canopySqm: f.canopy?.sqm,
      riparian,
      streams: links?.labels.slice(0, 3),
      transmissionCrossing: transmission?.crossing,
      transmissionAdjoining: transmission?.adjoining,
      pipelinesCrossing: f.pipelines?.groups.filter((g) => g.crosses),
      wellsInside: f.wells?.placed.filter((w) => w.inside),
    });
  }

  // H2
  const sites = f.regulatory ? facilitySites(f.regulatory) : [];
  const industrial = f.regulatory?.filter((r) => r.dataset === "facilities" || r.dataset === "tri");
  if (f.pipelines || f.wells || industrial?.length) {
    out.map_offsite = offSiteNote({
      pipelines: f.pipelines,
      wells: f.wells,
      facilities: industrial?.length ? { sites: facilitySites(industrial), searchedM: Math.max(...industrial.map((r) => r.searchM)) } : undefined,
      towers: f.towers ? { placed: placeTowers(f.towers.data, boundary, f.towers.withinM), withinM: f.towers.withinM } : undefined,
    });
  }

  // H3
  if (f.regulatory?.length) {
    out.map_contaminants = contaminantsNote({
      facilities: sites,
      searchM: Math.max(...f.regulatory.map((r) => r.searchM)),
      pipelines: f.pipelines,
      wells: f.wells,
    });
  }

  // H4
  if (f.hydro && f.heights) {
    const flow = inferFlow(f.hydro, boundary, f.heights);
    const sources = screenSources({ pipelines: f.pipelines?.groups, wells: f.wells?.placed, facilities: sites }, flow);
    out.map_migration = migrationNote(flow, sources);
  }

  // H5: at least two kinds of constraint layer on the figure.
  const kinds = [f.flood, f.wetlands, f.canopy, f.pipelines].filter(Boolean).length;
  if (kinds >= 2) {
    const along = hydro ? siteStreams(withRiverine(hydro, riverine), boundary) : { named: [], unnamedInside: false };
    const named = new Set(along.named);
    for (const z of f.flood?.within ?? []) if (z.stream) named.add(z.stream);
    out.map_constraints = constraintsNote({
      streams: [...named],
      drainage: along.unnamedInside,
      flood: f.flood?.within.map((z) => ({ cls: z.cls, zone: z.zone, sqm: z.sqm })),
      wetlandsSqm: wetlandSqm,
      canopySqm: f.canopy?.sqm,
      riparian,
      pipelines: f.pipelines?.groups.filter((g) => g.crosses || g.edgeM <= ADJOINING_PIPE_M),
      transmissionCrossing: transmission?.crossing,
      wellsInside: f.wells?.placed.filter((w) => w.inside).length,
    });
  }
  return out;
}
