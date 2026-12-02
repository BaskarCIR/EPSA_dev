/**
 * Wetlands around a site (E4 "National Wetlands Inventory (NWI) Map"), from the USFWS National
 * Wetlands Inventory (Wetlands Mapper service, which allows browser access): polygons coloured
 * with the NWI Mapper's wetland-type colours, a legend by type with the NWI codes and acres
 * within the site, and a note of the acreage within the site by type (polygons cut to the site
 * boundary). E6 uses the riverine features only.
 */
import { area } from "@turf/turf";
import type { Feature, FeatureCollection } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { acres, and, arcgisQuery, clipToSite, directionFrom, distanceToSite, fitNote, MILE_M, miles, siteAreas, type Bbox } from "./surfaceWater";

export const NWI_SERVICE = "https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0";

/** NWI Wetlands Mapper colours by wetland type, in the Mapper's legend order. */
export const NWI_STYLE: Record<string, { color: string; fill: string }> = {
  "Estuarine and Marine Deepwater": { color: "#005A63", fill: "#007C88" },
  "Estuarine and Marine Wetland": { color: "#3E9A7E", fill: "#66C2A5" },
  "Freshwater Emergent Wetland": { color: "#5E9214", fill: "#7FC31C" },
  "Freshwater Forested/Shrub Wetland": { color: "#005F26", fill: "#008837" },
  "Freshwater Pond": { color: "#4A6A9A", fill: "#688CC0" },
  Lake: { color: "#0C0055", fill: "#13007C" },
  Other: { color: "#8A6640", fill: "#B28653" },
  Riverine: { color: "#016C91", fill: "#0190BF" },
};
const ORDER = Object.keys(NWI_STYLE);
const styleOf = (type: string) => NWI_STYLE[type] ?? NWI_STYLE.Other;

/** The type as a note writes it: "freshwater forested/shrub wetland", "lake". */
const lowerType = (type: string) => type.toLowerCase();

export interface WetlandType {
  type: string;
  /** NWI codes of the polygons within the site, largest first. */
  codes: string[];
  /** Square metres within the site. */
  sqm: number;
}

export interface NearestWetland {
  type: string;
  code: string;
  metres: number;
  direction: string;
}

export interface Wetlands {
  /** NWI polygons, each with ``type``, ``code``, ``color`` and ``fill``. */
  features: FeatureCollection;
  /** Wetland types within the site, largest first. */
  within: WetlandType[];
  /** The nearest polygon (within 1 mi) when none lies within the site. */
  nearest: NearestWetland | null;
}

const text = (f: Feature, key: string) => String((f.properties as Record<string, unknown> | null)?.[key] ?? "").trim();

/** Styles NWI polygons and measures what lies within the site (pure). */
export function placeWetlands(raw: Feature[], boundary: FeatureCollection, onlyTypes?: string[]): Wetlands {
  const site = siteAreas(boundary);
  const kept = raw.filter((f) => !onlyTypes || onlyTypes.includes(text(f, "WETLAND_TYPE") || "Other"));
  const features: Feature[] = kept.map((f) => {
    const type = text(f, "WETLAND_TYPE") || "Other";
    const s = styleOf(type);
    return { type: "Feature", geometry: f.geometry, properties: { type, code: text(f, "ATTRIBUTE"), color: s.color, fill: s.fill } };
  });
  const byType = new Map<string, { sqm: number; codes: Map<string, number> }>();
  for (const f of features) {
    const cut = site.length ? clipToSite(f, site) : null;
    const sqm = cut ? area(cut) : 0;
    if (sqm <= 0) continue;
    const type = String(f.properties?.type);
    const entry = byType.get(type) ?? { sqm: 0, codes: new Map() };
    entry.sqm += sqm;
    const code = String(f.properties?.code);
    if (code) entry.codes.set(code, (entry.codes.get(code) ?? 0) + sqm);
    byType.set(type, entry);
  }
  const within = [...byType.entries()]
    .map(([type, e]) => ({ type, sqm: e.sqm, codes: [...e.codes.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c) }))
    .sort((a, b) => b.sqm - a.sqm);
  let nearest: NearestWetland | null = null;
  if (!within.length && site.length) {
    for (const f of features) {
      const d = distanceToSite(f, site);
      if (d.metres <= MILE_M && (!nearest || d.metres < nearest.metres)) {
        nearest = { type: String(f.properties?.type), code: String(f.properties?.code), metres: d.metres, direction: directionFrom(boundary, d.at) };
      }
    }
  }
  return { features: { type: "FeatureCollection", features }, within, nearest };
}

const cache = new Map<string, Promise<Feature[]>>();

/** NWI polygons in ``bbox`` (all wetland types). */
export function nwiPolygons(bbox: Bbox): Promise<Feature[]> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = cache.get(key);
  if (!found) {
    found = arcgisQuery(NWI_SERVICE, bbox, { fields: "OBJECTID,ATTRIBUTE,WETLAND_TYPE", publisher: "USFWS NWI", pageSize: 500, maxPages: 8 });
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** NWI wetlands in ``bbox`` measured against the site; ``onlyTypes`` keeps some types (E6: ["Riverine"]). */
export async function wetlands(bbox: Bbox, boundary: FeatureCollection, onlyTypes?: string[]): Promise<Wetlands> {
  return placeWetlands(await nwiPolygons(bbox), boundary, onlyTypes);
}

const codeList = (codes: string[]) => (codes.length > 3 ? `${codes.slice(0, 3).join(", ")} …` : codes.join(", "));

/** Legend rows by wetland type in view: "Riverine – R4SBA | 1.56 ac" for types within the site. */
export function wetlandLegend(found: Pick<Wetlands, "features" | "within">): LegendItem[] {
  const present = new Set(found.features.features.map((f) => String(f.properties?.type)));
  const inside = new Map(found.within.map((w) => [w.type, w]));
  const types = [...found.within.map((w) => w.type), ...ORDER.filter((t) => present.has(t) && !inside.has(t))];
  for (const t of present) if (!types.includes(t)) types.push(t);
  return types.map((type) => {
    const w = inside.get(type);
    const s = styleOf(type);
    return { label: w ? `${type} – ${codeList(w.codes)} | ${acres(w.sqm)}` : type, kind: "fill", color: s.color, fill: s.fill };
  });
}

/**
 * The E4 note, e.g. "NWI features within the site: riverine (R4SBA) 1.56 ac, freshwater
 * forested/shrub wetland (PFO1A, PSS1A) 1.50 ac and freshwater emergent wetland (PEM1A) <0.01 ac.
 * These are not field-delineated."
 */
export function wetlandsNote(found: Pick<Wetlands, "within" | "nearest">): string {
  const caveat = { text: "These are not field-delineated.", rank: 1 };
  if (!found.within.length) {
    const sentences = [{ text: "No NWI wetlands or deepwater habitats are mapped within the site.", rank: 0 }];
    const n = found.nearest;
    if (n) sentences.push({ text: `The nearest is ${lowerType(n.type)} (${n.code}), ${miles(n.metres)} ${n.direction} of the site.`, rank: 1 });
    else sentences.push({ text: "None is mapped within 1 mi.", rank: 1 });
    sentences.push({ ...caveat, text: "NWI mapping is not field-delineated.", rank: 2 });
    return fitNote(sentences);
  }
  const items = found.within.map((w) => `${lowerType(w.type)} (${codeList(w.codes)}) ${acres(w.sqm)}`);
  return fitNote([{ text: `NWI features within the site: ${and(items)}.`, rank: 0 }, caveat]);
}

/** Map layers for a ``wetlands`` source with id ``id``: polygons filled and outlined in their NWI colours. */
export function wetlandLayers(id: string, layer: MapLayer): mapboxgl.AnyLayer[] {
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "fill"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": 0.9 } },
  ] as unknown as mapboxgl.AnyLayer[];
}
