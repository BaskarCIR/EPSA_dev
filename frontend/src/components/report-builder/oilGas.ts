/**
 * Oil and gas wells around a site (F10 "Oil and Gas Wells", F11 "Injection Wells").
 *
 * Texas: the Railroad Commission of Texas (RRC) public GIS well locations, with each well's
 * symbol ("Dry Hole", "Plugged Oil", "Injection / Disposal from Gas" …) decoded into a few
 * classes. The RRC service allows browser access. Elsewhere the caller passes the state
 * regulator records it has (EPSA's oil and gas well layer) through ``wellsFromFeatures``.
 */
import { bearing, booleanPointInPolygon, centroid, point } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";

import type { LegendItem } from "@/services/reportBuilder";
import { placeOf } from "./structures";
import { clipSentences } from "./noteText";

export const RRC_WELLS_SERVICE = "https://gis.rrc.texas.gov/server/rest/services/rrc_public/RRC_Public_Viewer_Srvs/MapServer/1";
const MILE_M = 1609.344;
const NOTE_MAX = 400;

/** Texas, roughly (west, south, east, north). */
export const TEXAS_BOX: [number, number, number, number] = [-106.7, 25.8, -93.5, 36.6];

export const inTexasBox = ([w, s, e, n]: [number, number, number, number]) =>
  w < TEXAS_BOX[2] && e > TEXAS_BOX[0] && s < TEXAS_BOX[3] && n > TEXAS_BOX[1];

export type WellClass =
  | "oil"
  | "gas"
  | "oil-gas"
  | "shut-in"
  | "injection"
  | "service-storage"
  | "dry"
  | "plugged"
  | "permitted"
  | "cancelled"
  | "other";

/** Map colour, legend label and the words a note uses for each class (singular, plural). */
export const WELL_STYLE: Record<WellClass, { label: string; color: string; one: string; many: string }> = {
  oil: { label: "Oil Well", color: "#1B9E3E", one: "oil well", many: "oil wells" },
  gas: { label: "Gas Well", color: "#F2C200", one: "gas well", many: "gas wells" },
  "oil-gas": { label: "Oil / Gas Well", color: "#7CB342", one: "oil/gas well", many: "oil/gas wells" },
  "shut-in": { label: "Shut-In Well", color: "#FF8C00", one: "shut-in well", many: "shut-in wells" },
  injection: { label: "Injection / Disposal Well", color: "#00B0F0", one: "injection/disposal well", many: "injection/disposal wells" },
  "service-storage": { label: "Service / Storage Well", color: "#8E44AD", one: "service or storage well", many: "service or storage wells" },
  dry: { label: "Dry Hole", color: "#E02020", one: "dry hole", many: "dry holes" },
  plugged: { label: "Plugged Well", color: "#7F7F7F", one: "plugged well", many: "plugged wells" },
  permitted: { label: "Permitted Location", color: "#FF3FD0", one: "permitted location", many: "permitted locations" },
  cancelled: { label: "Cancelled / Abandoned Location", color: "#BDBDBD", one: "cancelled location", many: "cancelled locations" },
  other: { label: "Other Well Record", color: "#FFFFFF", one: "other well record", many: "other well records" },
};

/** Legend and map order: what matters most first. */
const CLASS_ORDER: WellClass[] = ["injection", "service-storage", "oil", "gas", "oil-gas", "shut-in", "plugged", "dry", "permitted", "cancelled", "other"];

/** Injection, disposal, service and storage wells (F11). */
export const isInjectionClass = (cls: WellClass) => cls === "injection" || cls === "service-storage";

/**
 * The class of an RRC well symbol description ("Plugged Oil", "Injection / Disposal from
 * Storage / Gas", "Permitted Location" …), or of a state record's status/type text.
 */
export function wellClass(description: unknown): WellClass {
  const d = String(description ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!d) return "other";
  if (/plugged|\bp ?& ?a\b|abandoned well/.test(d)) return "plugged";
  if (/cancel|abandoned location/.test(d)) return "cancelled";
  if (/inject|disposal|\bswd\b|\buic\b|enhanced recovery|water ?flood/.test(d)) return "injection";
  if (/^service|^storage|storage from|gas storage/.test(d)) return "service-storage";
  if (/dry/.test(d)) return "dry";
  if (/permit/.test(d)) return "permitted";
  if (/shut.?in/.test(d)) return "shut-in";
  if (/observation|water supply|core test|sulfur|geothermal|brine|monitor|strat/.test(d)) return "other";
  const oil = /\boil\b/.test(d);
  const gas = /\bgas\b/.test(d);
  if (oil && gas) return "oil-gas";
  if (oil) return "oil";
  if (gas) return "gas";
  return "other";
}

export interface OilGasWell {
  id: string;
  lng: number;
  lat: number;
  cls: WellClass;
  /** The record's own status text ("Dry Hole"). */
  status: string;
  /** Map label, e.g. "42217 Well No 1" (RRC: 42 + API + well number). */
  label: string;
}

/** The RRC well label used in the CIR figures: "42217 Well No 2". */
export function rrcWellLabel(api: unknown, wellNumber: unknown): string {
  const a = String(api ?? "").trim();
  const n = String(wellNumber ?? "").trim();
  const apiText = a ? `42${a}` : "";
  return [apiText, n ? `Well No ${n}` : ""].filter(Boolean).join(" ");
}

interface ArcgisPointBody {
  error?: { message?: string };
  exceededTransferLimit?: boolean;
  features?: { attributes: Record<string, unknown>; geometry?: { x: number; y: number } }[];
}

async function fetchRrcWells(bbox: [number, number, number, number]): Promise<OilGasWell[]> {
  const wells: OilGasWell[] = [];
  // The service returns at most 1,000 records a page; dense fields need several pages.
  for (let offset = 0; offset < 10_000; offset += 1000) {
    const params = new URLSearchParams({
      where: "1=1",
      geometry: bbox.map((v) => v.toFixed(5)).join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "API,GIS_WELL_NUMBER,SYMNUM,GIS_SYMBOL_DESCRIPTION",
      returnGeometry: "true",
      orderByFields: "OBJECTID",
      resultOffset: String(offset),
      resultRecordCount: "1000",
      f: "json",
    });
    const response = await fetch(`${RRC_WELLS_SERVICE}/query?${params}`);
    if (!response.ok) throw new Error(`Railroad Commission of Texas answered ${response.status}`);
    const body = (await response.json()) as ArcgisPointBody;
    if (body.error) throw new Error(`Railroad Commission of Texas: ${body.error.message ?? "well query failed"}`);
    for (const f of body.features ?? []) {
      const g = f.geometry;
      if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
      const a = f.attributes;
      const status = String(a.GIS_SYMBOL_DESCRIPTION ?? "").trim();
      wells.push({
        id: `${a.API ?? ""}-${a.GIS_WELL_NUMBER ?? ""}-${g.x.toFixed(5)},${g.y.toFixed(5)}`,
        lng: g.x,
        lat: g.y,
        cls: wellClass(status),
        status,
        label: rrcWellLabel(a.API, a.GIS_WELL_NUMBER),
      });
    }
    if (!body.exceededTransferLimit || !(body.features ?? []).length) break;
  }
  return wells;
}

const cache = new Map<string, Promise<OilGasWell[]>>();

/** Railroad Commission of Texas well records in ``bbox`` (cached per box). */
export function rrcOilGasWells(bbox: [number, number, number, number]): Promise<OilGasWell[]> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = cache.get(key);
  if (!found) {
    found = fetchRrcWells(bbox);
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Property names state well records use for the well's type or status. */
const STATUS_KEYS = ["status", "GIS_SYMBOL_DESCRIPTION", "well_status", "WELL_STATUS", "well_type", "WELL_TYPE", "welltype", "type", "TYPE", "Status", "Type", "wl_status", "statuscode"];
const NAME_KEYS = ["label", "well_name", "WELL_NAME", "name", "NAME", "lease_name", "api", "API", "api_number", "API_NUMBER"];

/** Wells from other point records (EPSA's state well layer), their class read from status/type text. */
export function wellsFromFeatures(collection: FeatureCollection): OilGasWell[] {
  const pick = (p: Record<string, unknown>, keys: string[]) => {
    for (const k of keys) {
      const v = p[k];
      if (v !== null && v !== undefined && String(v).trim()) return String(v).trim();
    }
    return "";
  };
  return collection.features
    .filter((f): f is Feature<Point> => f.geometry?.type === "Point")
    .map((f, i) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const [lng, lat] = f.geometry.coordinates;
      // RRC records already merged in by the EPSA fallback keep the RRC label style.
      const status = pick(p, STATUS_KEYS);
      const label = p.source === "RRC" ? rrcWellLabel(p.api, p.well_number) : pick(p, NAME_KEYS);
      return { id: String(f.id ?? `${i}-${lng},${lat}`), lng, lat, cls: wellClass(status), status, label };
    })
    .filter((w) => Number.isFinite(w.lng) && Number.isFinite(w.lat));
}

const COMPASS16 = [
  "north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east",
  "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west",
];
export const compass16 = (deg: number) => COMPASS16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

export interface PlacedOilGasWell extends OilGasWell {
  inside: boolean;
  /** Distance to the site boundary in metres (0 within the site). */
  edgeM: number;
  direction: string;
}

const siteAreas = (boundary: FeatureCollection) =>
  boundary.features.filter((f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon");

/** The wells within the site or within ``withinM`` of it, nearest first. */
export function placeOilGasWells(wells: OilGasWell[], boundary: FeatureCollection, withinM: number): PlacedOilGasWell[] {
  const areas = siteAreas(boundary);
  if (!areas.length) return [];
  const site: FeatureCollection = { type: "FeatureCollection", features: areas };
  const centre = centroid(site);
  const seen = new Set<string>();
  return wells
    .filter((w) => {
      // The same record twice (state layer plus RRC) counts once.
      const key = `${w.lng.toFixed(5)},${w.lat.toFixed(5)}|${w.cls}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((w) => {
      const p = point([w.lng, w.lat]);
      const inside = areas.some((a) => booleanPointInPolygon(p, a));
      const edgeM = inside ? 0 : placeOf(p, site).edgeM;
      return { ...w, inside, edgeM, direction: compass16(bearing(centre, p)) };
    })
    .filter((w) => w.inside || w.edgeM <= withinM)
    .sort((a, b) => a.edgeM - b.edgeM);
}

/** F11's map shows the wells as the Texas Oil and Gas Viewer groups them. */
export type WellView = "all" | "injection";

const VIEWER_GROUPS: { label: string; color: string; classes: WellClass[] }[] = [
  { label: "Service / Storage / Injection Wells", color: "#FFFF00", classes: ["injection", "service-storage"] },
  { label: "Production Wells", color: "#C49A45", classes: ["oil", "gas", "oil-gas", "shut-in"] },
  { label: "Permitted Locations", color: "#FF3FD0", classes: ["permitted"] },
  { label: "Dry Holes, Plugged and Other Records", color: "#9E9E9E", classes: ["dry", "plugged", "cancelled", "other"] },
];

const viewerGroup = (cls: WellClass) => VIEWER_GROUPS.find((g) => g.classes.includes(cls)) ?? VIEWER_GROUPS[3];

/** Colour of a well on the map for a view. */
export const wellColor = (cls: WellClass, view: WellView = "all") => (view === "injection" ? viewerGroup(cls).color : WELL_STYLE[cls].color);

/** Map pins: colour by class, labelled ("42217 Well No 1"). */
export function oilGasPins(wells: PlacedOilGasWell[] | OilGasWell[], view: WellView = "all"): FeatureCollection<Point> {
  return {
    type: "FeatureCollection",
    features: wells.map((w) => ({
      type: "Feature",
      properties: { label: w.label, cls: w.cls, status: w.status, color: wellColor(w.cls, view) },
      geometry: { type: "Point", coordinates: [w.lng, w.lat] },
    })),
  };
}

/** Legend rows: one per class present (F10), or per viewer group present (F11). */
export function oilGasLegend(wells: { cls: WellClass }[], view: WellView = "all"): LegendItem[] {
  const present = new Set(wells.map((w) => w.cls));
  if (view === "injection") {
    // The injection row is always shown: the figure is about them, found or not.
    return VIEWER_GROUPS.filter((g, i) => i === 0 || g.classes.some((c) => present.has(c))).map((g) => ({ label: g.label, kind: "point", color: g.color }));
  }
  return CLASS_ORDER.filter((c) => present.has(c)).map((c) => ({ label: WELL_STYLE[c].label, kind: "point", color: WELL_STYLE[c].color }));
}

/** Placeholder legend rows before the wells load. */
export function oilGasPlaceholderLegend(view: WellView = "all"): LegendItem[] {
  return view === "injection"
    ? [{ label: VIEWER_GROUPS[0].label, kind: "point", color: VIEWER_GROUPS[0].color }]
    : [{ label: "Oil and Gas Wells", kind: "point", color: WELL_STYLE.oil.color }];
}

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const miles = (m: number) => (m / MILE_M).toFixed(1);
const radiusText = (withinM: number) => `${+(withinM / MILE_M).toFixed(1)} mi`;
const article = (word: string) => (/^[aeiou]/.test(word) ? "an" : "a");

export const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** "about 1.0–1.5 mi" or "about 1.2 mi". */
function distanceRange(wells: PlacedOilGasWell[]): string {
  const values = wells.map((w) => miles(w.edgeM));
  const lo = values[0];
  const hi = values[values.length - 1];
  return lo === hi ? `about ${lo} mi` : `about ${lo}–${hi} mi`;
}

/** "two dry holes and a permitted location" (most common first). */
function classList(wells: { cls: WellClass }[]): string {
  const counts = new Map<WellClass, number>();
  for (const w of wells) counts.set(w.cls, (counts.get(w.cls) ?? 0) + 1);
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || CLASS_ORDER.indexOf(a[0]) - CLASS_ORDER.indexOf(b[0]))
    .map(([c, n]) => (n === 1 ? `${article(WELL_STYLE[c].one)} ${WELL_STYLE[c].one}` : `${count(n)} ${WELL_STYLE[c].many}`));
  return and(parts);
}

const fit = (text: string) => clipSentences(text, NOTE_MAX);

/** Where the wells' records come from: RRC, a state regulator's records (via EPSA), or none for this state. */
export type WellSource = "rrc" | "state" | "none";

/**
 * The F10 note, e.g. "No wells lie within the site. Two well records lie about 1.0–1.5 mi
 * south-east, within 2 mi: a dry hole and a permitted location."
 */
export function oilGasNote(placed: PlacedOilGasWell[], withinM: number, source: WellSource, state = ""): string {
  if (source === "none") {
    return fit(
      `Railroad Commission of Texas well records cover Texas only, and no state well records were available for ${state || "this state"}; ` +
        "the state oil and gas regulator's records should be reviewed."
    );
  }
  const radius = radiusText(withinM);
  const inside = placed.filter((w) => w.inside);
  const near = placed.filter((w) => !w.inside);
  const sentences: string[] = [];
  sentences.push(
    inside.length
      ? `${cap(count(inside.length))} well record${inside.length > 1 ? "s lie" : " lies"} within the site: ${classList(inside)}.`
      : "No wells lie within the site."
  );
  if (!near.length) {
    sentences.push(`No ${inside.length ? "other " : ""}well records lie within ${radius} of the site.`);
  } else {
    const directions = [...new Set(near.map((w) => w.direction))];
    const records = `${cap(count(near.length))} ${inside.length ? "other " : ""}well record${near.length > 1 ? "s lie" : " lies"}`;
    if (near.length === 1) {
      const w = near[0];
      sentences.push(`${records} within ${radius}: ${article(WELL_STYLE[w.cls].one)} ${WELL_STYLE[w.cls].one} about ${miles(w.edgeM)} mi ${w.direction}.`);
    } else if (directions.length === 1) {
      sentences.push(`${records} ${distanceRange(near)} ${directions[0]}, within ${radius}: ${classList(near)}.`);
    } else if (near.length <= 3) {
      const list = near.map((w) => `${article(WELL_STYLE[w.cls].one)} ${WELL_STYLE[w.cls].one} about ${miles(w.edgeM)} mi ${w.direction}`);
      sentences.push(`${records} within ${radius}: ${and(list)}.`);
    } else {
      const nearest = near[0];
      sentences.push(
        `${records} within ${radius} (${classList(near)}); the nearest, ${article(WELL_STYLE[nearest.cls].one)} ${WELL_STYLE[nearest.cls].one}, is about ${miles(nearest.edgeM)} mi ${nearest.direction}.`
      );
    }
  }
  return fit(sentences.join(" "));
}

/** Wells this close to the boundary are described as adjoining the site. */
const ADJOINING_M = 100;

/**
 * The F11 note, e.g. "No injection, disposal, service or storage wells are mapped on or
 * adjoining the site, or within 2 mi of it."
 */
export function injectionNote(placed: PlacedOilGasWell[], withinM: number, source: WellSource, state = ""): string {
  if (source === "none") {
    return fit(
      `Railroad Commission of Texas injection and disposal well records cover Texas only, and no state well records were available for ${state || "this state"}; ` +
        "the state's Underground Injection Control records should be reviewed."
    );
  }
  const radius = radiusText(withinM);
  const wells = placed.filter((w) => isInjectionClass(w.cls));
  if (!wells.length) return `No injection, disposal, service or storage wells are mapped on or adjoining the site, or within ${radius} of it.`;
  const inside = wells.filter((w) => w.inside);
  const adjoining = wells.filter((w) => !w.inside && w.edgeM <= ADJOINING_M);
  const near = wells.filter((w) => !w.inside && w.edgeM > ADJOINING_M);
  const sentences: string[] = [];
  if (inside.length) sentences.push(`${cap(classList(inside))} ${inside.length > 1 ? "are" : "is"} mapped within the site.`);
  if (adjoining.length) sentences.push(`${cap(classList(adjoining))} ${adjoining.length > 1 ? "adjoin" : "adjoins"} the site.`);
  if (!inside.length && !adjoining.length) sentences.push("No injection, disposal, service or storage wells are mapped on or adjoining the site.");
  if (near.length) {
    const shown = near.slice(0, 3).map((w) => `${article(WELL_STYLE[w.cls].one)} ${WELL_STYLE[w.cls].one} about ${miles(w.edgeM)} mi ${w.direction}`);
    const more = near.length > 3 ? ` and ${near.length - 3} more` : "";
    sentences.push(`Within ${radius} ${near.length > 1 ? "are" : "is"} ${and(shown)}${more}.`);
  }
  return fit(sentences.join(" "));
}

/** The data-source wording for the notes ({{map_wells_og_source}}). */
export function wellSourceText(source: WellSource): string {
  return source === "rrc"
    ? "Railroad Commission of Texas (RRC) public GIS well locations"
    : source === "state"
      ? "State oil and gas regulator well records"
      : "Railroad Commission of Texas (Texas only; not available for this state)";
}
