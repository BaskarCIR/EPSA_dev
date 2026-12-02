/**
 * Surface water around a site (E1 "Surface-Water and Hydrography Map"), from the USGS National
 * Hydrography Dataset (NHD, large scale): streams split by flow (perennial, intermittent,
 * ephemeral), canals, ponds and lakes, swamps, inundation areas and dams.
 *
 * NHD flowlines are drawn in the direction the water flows, so the note can say which way a
 * stream runs, and an unnamed tributary can be followed downstream to the stream it joins.
 */
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";
import { ELEVATION_SERVICE } from "./slope";

const NHD = "https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer";
const FLOWLINES = `${NHD}/6`;
const WATERBODIES = `${NHD}/12`;
const AREAS = `${NHD}/9`;
const LINES = `${NHD}/2`;
const POINTS = `${NHD}/0`;
const MILE_M = 1609.344;

export type HydroClass = "perennial" | "intermittent" | "ephemeral" | "canal" | "waterbody" | "swamp" | "inundation" | "dam";

/** Symbols, in legend order. ``dashed`` lines are drawn dashed on the map. */
export const HYDRO_STYLE: Record<HydroClass, { label: string; kind: LegendItem["kind"]; color: string; fill?: string }> = {
  perennial: { label: "Perennial Stream / River", kind: "line", color: "#2F80ED" },
  intermittent: { label: "Intermittent Stream", kind: "dashed", color: "#2F80ED" },
  ephemeral: { label: "Ephemeral Stream", kind: "dashed", color: "#7FB3F0" },
  canal: { label: "Canal / Ditch", kind: "line", color: "#17A2B8" },
  waterbody: { label: "Waterbody (Pond / Lake)", kind: "fill", color: "#3D7CC9", fill: "#8FBDF2" },
  swamp: { label: "Swamp / Marsh", kind: "fill", color: "#3D9C8C", fill: "#A8DCCF" },
  inundation: { label: "Inundation Area", kind: "fill", color: "#A06CC9", fill: "#E3CCF5" },
  dam: { label: "Dam / Weir", kind: "line", color: "#8E2C8E" },
};

/** NHD flowline FCode → class (46006 perennial, 46003 intermittent, 46007 ephemeral). */
function flowClass(ftype: number, fcode: number): HydroClass | null {
  if (ftype === 460) return fcode === 46006 || fcode === 46000 ? "perennial" : fcode === 46007 ? "ephemeral" : "intermittent";
  if (ftype === 336) return "canal";
  if (ftype === 334) return "intermittent"; // connector
  return null; // artificial paths (through lakes), pipelines …
}

async function query(url: string, bbox: [number, number, number, number], where: string, fields: string): Promise<Feature[]> {
  const params = new URLSearchParams({
    where,
    geometry: bbox.map((v) => v.toFixed(5)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: fields,
    outSR: "4326",
    geometryPrecision: "6",
    f: "geojson",
  });
  const response = await fetch(`${url}/query?${params}`);
  if (!response.ok) throw new Error(`USGS NHD answered ${response.status}`);
  const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
  if (body.error) throw new Error(`USGS NHD: ${body.error.message ?? "query failed"}`);
  return body.features ?? [];
}

const lower = (props: Record<string, unknown> | null, key: string) => (props ?? {})[key] ?? (props ?? {})[key.toUpperCase()];
const nameOf = (f: Feature) => {
  const n = String(lower(f.properties as Record<string, unknown>, "gnis_name") ?? "").trim();
  return n && n !== "null" ? n : "";
};

export interface Hydrography {
  /** Everything to draw, each feature with ``cls`` (a HydroClass) and ``name``. */
  features: FeatureCollection;
  /** All flowlines, artificial paths included, for following water downstream. */
  network: Feature[];
}

const cache = new Map<string, Promise<Hydrography>>();

/** NHD streams, waterbodies, inundation areas and dams in ``bbox``. */
export function hydrography(bbox: [number, number, number, number]): Promise<Hydrography> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const [flowlines, waterbodies, areas, lines, points] = await Promise.all([
        query(FLOWLINES, bbox, "ftype IN (460, 558, 336, 334)", "gnis_name,ftype,fcode"),
        query(WATERBODIES, bbox, "FTYPE IN (390, 436, 466)", "GNIS_NAME,FTYPE,FCODE,AREASQKM"),
        query(AREAS, bbox, "FTYPE IN (403, 343)", "GNIS_NAME,FTYPE").catch(() => [] as Feature[]),
        query(LINES, bbox, "FTYPE = 343", "GNIS_NAME,FTYPE").catch(() => [] as Feature[]),
        query(POINTS, bbox, "FTYPE = 343", "GNIS_NAME,FTYPE").catch(() => [] as Feature[]),
      ]);
      const shown: Feature[] = [];
      const add = (f: Feature, cls: HydroClass) => {
        const area = Number(lower(f.properties as Record<string, unknown>, "areasqkm"));
        shown.push({ ...f, properties: { cls, name: nameOf(f) || null, ...(area > 0 ? { area_km2: area } : {}) } });
      };
      for (const f of waterbodies) add(f, Number(lower(f.properties as Record<string, unknown>, "ftype")) === 466 ? "swamp" : "waterbody");
      for (const f of areas) add(f, Number(lower(f.properties as Record<string, unknown>, "ftype")) === 343 ? "dam" : "inundation");
      for (const f of flowlines) {
        const p = f.properties as Record<string, unknown>;
        const cls = flowClass(Number(lower(p, "ftype")), Number(lower(p, "fcode")));
        if (cls) add(f, cls);
      }
      for (const f of [...lines, ...points]) add(f, "dam");
      return { features: { type: "FeatureCollection", features: shown }, network: flowlines };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Legend rows for the classes drawn, in a fixed order. */
export function hydroLegend(features: FeatureCollection): LegendItem[] {
  const present = new Set(features.features.map((f) => f.properties?.cls as HydroClass));
  return (Object.keys(HYDRO_STYLE) as HydroClass[])
    .filter((c) => present.has(c))
    .map((c) => {
      const s = HYDRO_STYLE[c];
      return { label: s.label, kind: s.kind, color: s.color, fill: s.fill ?? null };
    });
}

// ----------------------------------------------------------------------------- the note

type XY = [number, number];

/** A flat x/y (metres) frame around the site, plenty accurate over a few miles. */
function frame(origin: Position) {
  const kx = Math.cos((origin[1] * Math.PI) / 180) * 111320;
  const ky = 110540;
  return (p: Position): XY => [(p[0] - origin[0]) * kx, (p[1] - origin[1]) * ky];
}

function segDist([px, py]: XY, [ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function inRing([x, y]: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const compass = ([x, y]: XY) => COMPASS[Math.round((((Math.atan2(x, y) * 180) / Math.PI + 360) % 360) / 45) % 8];
const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const and = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const miles = (m: number) => `${m < 0.1 * MILE_M ? "under 0.1" : `about ${(m / MILE_M).toFixed(1)}`} mi`;

/** Streams this close to the boundary run "along" it. */
const ALONG_M = 150;
/** A stream inside the site but never further than this from its edge follows the boundary. */
const HUG_M = 75;
const STEP_M = 20;

interface Sample {
  xy: XY;
  inside: boolean;
  /** Distance to the boundary, inside or out. */
  edge: number;
}

/** The site in a flat metre frame: inside / edge-distance tests and where a point lies on it. */
function siteFrame(boundary: FeatureCollection) {
  const polys: XY[][][] = [];
  const areas = boundary.features.filter(
    (f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
  if (!areas.length) return null;
  const all = areas.flatMap((a) => (a.geometry.type === "Polygon" ? [a.geometry.coordinates] : a.geometry.coordinates));
  const lngs = all.flat(2).map((p) => p[0]);
  const lats = all.flat(2).map((p) => p[1]);
  const toXY = frame([(Math.min(...lngs) + Math.max(...lngs)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2]);
  for (const poly of all) polys.push(poly.map((ring) => ring.map(toXY)));
  // The site's centre (area-weighted) and size.
  let cx = 0, cy = 0, area = 0;
  for (const ring of polys.map((p) => p[0])) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const c = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      area += c / 2;
      cx += ((ring[j][0] + ring[i][0]) * c) / 6;
      cy += ((ring[j][1] + ring[i][1]) * c) / 6;
    }
  }
  const centre: XY = area ? [cx / area, cy / area] : [0, 0];
  const radius = Math.sqrt(Math.abs(area) / Math.PI);
  const inside = (p: XY) => polys.some((poly) => inRing(p, poly[0]) && !poly.slice(1).some((hole) => inRing(p, hole)));
  const edge = (p: XY) => {
    let best = Infinity;
    for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) best = Math.min(best, segDist(p, ring[i - 1], ring[i]));
    return best;
  };
  const sample = (p: XY): Sample => {
    const isIn = inside(p);
    return { xy: p, inside: isIn, edge: edge(p) };
  };
  /** Points every STEP_M along a line, in flow order. */
  const along = (line: Position[]): XY[] => {
    const out: XY[] = [];
    const pts = line.map(toXY);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP_M));
      for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    if (pts.length) out.push(pts[pts.length - 1]);
    return out;
  };
  const mean = (pts: XY[]): XY => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  const offCentre = (p: XY): XY => [p[0] - centre[0], p[1] - centre[1]];
  const partOfSite = (p: XY) => (Math.hypot(...offCentre(p)) < radius * 0.35 ? "the centre" : `the ${compass(offCentre(p))}`);

  return { toXY, inside, edge, sample, along, mean, offCentre, partOfSite };
}

const parts = (g: Geometry | null): Position[][] =>
  g?.type === "LineString" ? [g.coordinates] : g?.type === "MultiLineString" ? g.coordinates : [];

/** Follows a flowline downstream (NHD lines run with the flow) to the first named stream. */
function downstreamName(network: Feature[]): (f: Feature) => string {
  const startAt = new Map<string, Feature[]>();
  const keyOf = (p: Position) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  for (const f of network) for (const line of parts(f.geometry)) if (line.length) {
    const k = keyOf(line[0]);
    startAt.set(k, [...(startAt.get(k) ?? []), f]);
  }
  return (f: Feature): string => {
    const seen = new Set<Feature>([f]);
    let ends = parts(f.geometry).map((l) => l[l.length - 1]).filter(Boolean);
    for (let step = 0; step < 200 && ends.length; step++) {
      const next = ends.flatMap((p) => startAt.get(keyOf(p)) ?? []).filter((g) => !seen.has(g));
      const hit = next.find((g) => nameOf(g));
      if (hit) return nameOf(hit);
      next.forEach((g) => seen.add(g));
      ends = next.flatMap((g) => parts(g.geometry).map((l) => l[l.length - 1]).filter(Boolean));
    }
    return "";
  };
}

/**
 * The E1 note, e.g. "Cobb Creek (intermittent) runs along the east boundary and flows south.
 * An intermittent tributary drains the centre of the site to Cobb Creek. Two ponds lie within
 * the site."
 */
export function hydroNote(found: Hydrography, boundary: FeatureCollection): string {
  const site = siteFrame(boundary);
  if (!site) return "";
  const { toXY, inside, edge, sample, along, mean, offCentre, partOfSite } = site;

  const streams = found.features.features.filter((f) => ["perennial", "intermittent", "ephemeral", "canal"].includes(String(f.properties?.cls)));
  const sentences: { text: string; rank: number }[] = [];

  // Named streams by name: where they run relative to the site, and which way they flow.
  type Named = { cls: Map<string, number>; near: Sample[]; flow: XY; nearest: Sample | null };
  const named = new Map<string, Named>();
  for (const f of streams) {
    const name = String(f.properties?.name ?? "");
    if (!name) continue;
    const entry: Named = named.get(name) ?? { cls: new Map(), near: [], flow: [0, 0], nearest: null };
    named.set(name, entry);
    for (const line of parts(f.geometry)) {
      const pts = along(line).map(sample);
      const cls = String(f.properties?.cls);
      entry.cls.set(cls, (entry.cls.get(cls) ?? 0) + pts.length);
      const near = pts.filter((s) => s.inside || s.edge <= ALONG_M);
      entry.near.push(...near);
      if (near.length > 1) {
        entry.flow[0] += near[near.length - 1].xy[0] - near[0].xy[0];
        entry.flow[1] += near[near.length - 1].xy[1] - near[0].xy[1];
      }
      for (const s of pts) if (!entry.nearest || s.edge < entry.nearest.edge) entry.nearest = s;
    }
  }
  const majority = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "intermittent";
  const flowWord = (cls: string) => (cls === "canal" ? "canal" : cls);
  const nearNames: string[] = [];
  for (const [name, s] of [...named.entries()].sort((a, b) => (a[1].nearest?.edge ?? 1e9) - (b[1].nearest?.edge ?? 1e9))) {
    if (!s.near.length) continue;
    nearNames.push(name);
    const insideShare = s.near.filter((p) => p.inside).length / s.near.length;
    // Well into the site, rather than hugging its edge.
    const deepShare = s.near.filter((p) => p.inside && p.edge > HUG_M).length / s.near.length;
    const where = mean(s.near.map((p) => p.xy));
    const flows = Math.hypot(...s.flow) > 60 ? ` and flows ${compass(s.flow)}` : "";
    const verb =
      deepShare >= 0.25
        ? `crosses ${partOfSite(where)} of the site`
        : insideShare > 0.05
          ? `runs along the ${compass(offCentre(where))} boundary, partly within the site,`
          : `runs along the ${compass(offCentre(where))} boundary`;
    sentences.push({ text: `${name} (${flowWord(majority(s.cls))}) ${verb}${flows}.`.replace(",.", ".").replace(", and", " and"), rank: 0 });
  }
  if (!nearNames.length) {
    const nearest = [...named.entries()]
      .filter(([, s]) => s.nearest && s.nearest.edge <= MILE_M)
      .sort((a, b) => a[1].nearest!.edge - b[1].nearest!.edge)[0];
    if (nearest) {
      const [name, s] = nearest;
      sentences.push({ text: `The nearest named stream is ${name} (${flowWord(majority(s.cls))}), ${miles(s.nearest!.edge)} ${compass(offCentre(s.nearest!.xy))} of the site.`, rank: 1 });
    }
  }

  // Unnamed streams within the site, grouped where they join, followed downstream to a named stream.
  const receiving = downstreamName(found.network);
  type Tributary = { cls: string; inside: XY[]; to: string };
  const tributaries: Tributary[] = [];
  for (const f of streams) {
    if (f.properties?.name) continue;
    const pts = parts(f.geometry).flatMap(along).map(sample).filter((s) => s.inside);
    if (pts.length < 3) continue;
    tributaries.push({ cls: String(f.properties?.cls), inside: pts.map((s) => s.xy), to: receiving(f) });
  }
  // One tributary per receiving stream and part of the site (NHD splits streams at every junction).
  const byTarget = new Map<string, { cls: Set<string>; parts: Map<string, number> }>();
  for (const t of tributaries) {
    const entry = byTarget.get(t.to) ?? { cls: new Set(), parts: new Map() };
    byTarget.set(t.to, entry);
    entry.cls.add(t.cls);
    const part = partOfSite(mean(t.inside));
    entry.parts.set(part, (entry.parts.get(part) ?? 0) + t.inside.length);
  }
  for (const [to, t] of byTarget) {
    const places = [...t.parts.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p).slice(0, 3);
    const kind = t.cls.size === 1 ? `${flowWord([...t.cls][0])} ` : "";
    const many = places.length > 1;
    const target = to ? ` to ${to}` : "";
    sentences.push({
      text: many
        ? `Unnamed ${kind}tributaries drain ${and(places)} of the site${target}.`
        : `An ${kind ? kind : "unnamed "}tributary drains ${places[0]} of the site${target}.`.replace(/^An ([^aeiou])/, "A $1"),
      rank: 1,
    });
  }
  if (!nearNames.length && !tributaries.length) sentences.unshift({ text: "No NHD streams cross the site.", rank: 0 });

  // Waterbodies, inundation areas and dams on the site; named lakes nearby.
  const polysOf = (f: Feature): XY[][] =>
    f.geometry?.type === "Polygon" ? [f.geometry.coordinates[0].map(toXY)] : f.geometry?.type === "MultiPolygon" ? f.geometry.coordinates.map((p) => p[0].map(toXY)) : [];
  const touches = (f: Feature) => polysOf(f).some((ring) => ring.some(inside) || inside(mean(ring)));
  const ofClass = (c: HydroClass) => found.features.features.filter((f) => f.properties?.cls === c);
  const ponds = ofClass("waterbody").filter(touches);
  const swamps = ofClass("swamp").filter(touches);
  const flooded = ofClass("inundation").filter(touches);
  const dams = ofClass("dam").filter((f) => {
    if (f.geometry?.type === "Point") return inside(toXY(f.geometry.coordinates));
    return touches(f) || parts(f.geometry).some((l) => l.map(toXY).some(inside));
  });
  const onSite: string[] = [];
  if (ponds.length) onSite.push(`${count(ponds.length)} pond${ponds.length > 1 ? "s" : ""}`);
  if (swamps.length) onSite.push(`${count(swamps.length)} swamp or marsh area${swamps.length > 1 ? "s" : ""}`);
  if (flooded.length) onSite.push(`${count(flooded.length)} inundation area${flooded.length > 1 ? "s" : ""}`);
  if (dams.length) onSite.push(`${count(dams.length)} dam${dams.length > 1 ? "s" : ""}`);
  if (onSite.length) {
    const total = ponds.length + swamps.length + flooded.length + dams.length;
    sentences.push({ text: `${cap(and(onSite))} ${total > 1 ? "lie" : "lies"} within the site.`, rank: 2 });
  } else {
    sentences.push({ text: "No ponds or other waterbodies are mapped within the site.", rank: 2 });
  }
  const lake = ofClass("waterbody")
    .filter((f) => f.properties?.name && !touches(f))
    .map((f) => {
      const ring = polysOf(f)[0] ?? [];
      let best = Infinity;
      let at: XY = [0, 0];
      for (const p of ring) {
        const d = edge(p);
        if (d < best) [best, at] = [d, p];
      }
      return { name: String(f.properties?.name), d: best, at };
    })
    .filter((l) => l.d <= MILE_M)
    .sort((a, b) => a.d - b.d)[0];
  if (lake) sentences.push({ text: `${lake.name} lies ${miles(lake.d)} ${compass(offCentre(lake.at))} of the site.`, rank: 3 });

  // Fit the page: drop the least important sentences first.
  let kept = sentences;
  for (let rank = 3; rank >= 1; rank--) {
    if (kept.map((s) => s.text).join(" ").length <= 400) break;
    kept = kept.filter((s) => s.rank < rank);
  }
  const text = kept.map((s) => s.text).join(" ");
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}

// ----------------------------------------------------------------------------- drainage (E2)

export interface EdgeHeight {
  at: [number, number];
  /** Ground height in metres (USGS 3DEP). */
  z: number;
}

const heightsCache = new Map<string, Promise<EdgeHeight[]>>();

/** Ground heights (USGS 3DEP) at points around the boundary, in one request. */
export function edgeHeights(points: [number, number][]): Promise<EdgeHeight[]> {
  const key = points.map((p) => p.map((v) => v.toFixed(5)).join(",")).join(";");
  let found = heightsCache.get(key);
  if (!found) {
    found = (async () => {
      const params = new URLSearchParams({
        geometry: JSON.stringify({ points, spatialReference: { wkid: 4326 } }),
        geometryType: "esriGeometryMultipoint",
        returnFirstValueOnly: "true",
        f: "json",
      });
      const response = await fetch(`${ELEVATION_SERVICE}/getSamples?${params}`);
      if (!response.ok) throw new Error(`USGS 3DEP elevation answered ${response.status}`);
      const body = (await response.json()) as { error?: { message?: string }; samples?: { locationId: number; value: string }[] };
      if (body.error) throw new Error(`USGS 3DEP elevation: ${body.error.message ?? "sampling failed"}`);
      return (body.samples ?? [])
        .map((s) => ({ at: points[s.locationId], z: Number(s.value) }))
        .filter((h) => h.at && Number.isFinite(h.z));
    })();
    found.catch(() => heightsCache.delete(key));
    heightsCache.set(key, found);
  }
  return found;
}

/** Ponds smaller than this (km², about 5 acres) are described as small. */
const SMALL_POND_KM2 = 0.02;
/** A stream this close to the lowest edge is where the site drains. */
const OUTLET_M = 400;
const M_TO_FT = 3.28084;

/**
 * The E2 note, e.g. "The site falls about 45 ft from the north-west to the east and south and
 * drains east and south to Cobb Creek. There are 23 small ponds within 1 mi of the site, none
 * within it."
 */
export function drainageNote(found: Hydrography, boundary: FeatureCollection, heights: EdgeHeight[]): string {
  const site = siteFrame(boundary);
  if (!site) return "";
  const { toXY, inside, edge, along, offCentre } = site;
  const sentences: string[] = [];

  if (heights.length >= 4) {
    const zs = heights.map((h) => h.z);
    const [low, high] = [Math.min(...zs), Math.max(...zs)];
    const relief = (high - low) * M_TO_FT;
    // The low edge: the points in the lowest 15% of the range, and which sides of the site they are on.
    const lowPoints = heights.filter((h) => h.z <= low + (high - low) * 0.15).sort((a, b) => a.z - b.z);
    const sides = new Map<string, number>();
    for (const h of lowPoints) {
      const side = compass(offCentre(toXY(h.at)));
      sides.set(side, (sides.get(side) ?? 0) + 1);
    }
    const lowSides = [...sides.entries()]
      .filter(([, n]) => n >= lowPoints.length * 0.25)
      .sort((a, b) => b[1] - a[1])
      .map(([side]) => side)
      .slice(0, 2);
    const highSide = compass(offCentre(toXY(heights.find((h) => h.z === high)!.at)));
    const toward = and(lowSides);

    // The stream nearest the lowest point, followed downstream to a name if it has none.
    const outlet = toXY(lowPoints[0].at);
    let nearest: { d: number; f: Feature } | null = null;
    for (const f of found.network) {
      for (const line of parts(f.geometry)) {
        for (const p of along(line)) {
          const d = Math.hypot(p[0] - outlet[0], p[1] - outlet[1]);
          if (!nearest || d < nearest.d) nearest = { d, f };
        }
      }
    }
    const receiving = nearest && nearest.d <= OUTLET_M ? nameOf(nearest.f) || downstreamName(found.network)(nearest.f) : "";
    if (relief < 3) {
      sentences.push(`The site is nearly level (about ${Math.max(1, Math.round(relief))} ft of relief)${receiving ? ` and drains to ${receiving}` : ""}.`);
    } else {
      const fall = `The site falls about ${Math.round(relief / 5) * 5 || Math.round(relief)} ft from the ${highSide} to the ${toward}`;
      sentences.push(receiving ? `${fall} and drains ${toward} to ${receiving}.` : `${fall}.`);
    }
  }

  // Ponds and lakes on and around the site.
  const ponds = found.features.features.filter((f) => f.properties?.cls === "waterbody");
  const outline = (f: Feature): XY[] =>
    f.geometry?.type === "Polygon"
      ? f.geometry.coordinates[0].map(toXY)
      : f.geometry?.type === "MultiPolygon"
        ? f.geometry.coordinates.flatMap((p) => p[0].map(toXY))
        : [];
  const placed = ponds.map((f) => {
    const ring = outline(f);
    const isIn = ring.some(inside);
    let d = Infinity;
    let at: XY = [0, 0];
    for (const p of ring) {
      const e = edge(p);
      if (e < d) [d, at] = [e, p];
    }
    // Area from the outline (NHD leaves it out for many ponds).
    let twice = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) twice += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return { f, inside: isIn, d: isIn ? 0 : d, at, small: Math.abs(twice) / 2 / 1e6 < SMALL_POND_KM2 };
  });
  const within = placed.filter((p) => p.inside);
  const near = placed.filter((p) => !p.inside && p.d <= MILE_M);
  const size = (list: typeof placed) => (list.length && list.every((p) => p.small) ? "small " : "");
  const mostlySmall = (list: typeof placed) =>
    list.length > 2 && !list.every((p) => p.small) && list.filter((p) => p.small).length >= list.length * 0.75;
  const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? "" : "s"}`;
  if (within.length) {
    const verb = within.length === 1 ? "lies" : "lie";
    const more = near.length ? `, and ${count(near.length)} more within 1 mi` : "";
    sentences.push(`${cap(plural(within.length, `${size(within)}pond`))} ${verb} within the site${more}.`);
  } else if (near.length) {
    const most = mostlySmall(near) ? ", mostly small," : "";
    sentences.push(`There ${near.length === 1 ? "is" : "are"} ${plural(near.length, `${size(near)}pond`)}${most} within 1 mi of the site, none within it.`);
  } else {
    sentences.push("No ponds or lakes are mapped within 1 mi of the site.");
  }
  const lake = placed.filter((p) => !p.inside && p.d <= MILE_M && p.f.properties?.name).sort((a, b) => a.d - b.d)[0];
  if (lake) sentences.push(`The nearest named waterbody is ${lake.f.properties?.name}, ${miles(lake.d)} ${compass(offCentre(lake.at))} of the site.`);

  const text = sentences.join(" ");
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
