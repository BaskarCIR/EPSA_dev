/**
 * Designated critical habitat around a site (G1 "Critical Habitat Screening").
 *
 * USFWS's national critical habitat service (FWS HQ Ecological Services, the data behind
 * ECOS and IPaC; updated as rules are published): layer 0 holds final designations and layer
 * 2 proposed ones. Line designations (streams) are published as narrow polygons in this
 * service. It allows browser access. ECOS's own ArcGIS server (ecos.fws.gov/arcgis) is not
 * reliably reachable, so this hosted copy is used.
 */
import { clipToBox } from "./clip";
import type { AnyLayer } from "mapbox-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { sourceId } from "./mapLayers";
import { fitCount, listMore, MILE_M, memo, milesLabel, placeFeature, queryLayer, sentenceCase, whereText, type BBox, type Placement } from "./appendixG";

export const CRITICAL_HABITAT = "https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/USFWS_Critical_Habitat/FeatureServer";
const FINAL = `${CRITICAL_HABITAT}/0`;
const PROPOSED = `${CRITICAL_HABITAT}/2`;
const FIELDS = "comname,sciname,listing_status,unitname";

/** Outline colours by species, in the order species are met; the first is the deck's red. */
const COLOURS = ["#E00000", "#7030A0", "#0070C0", "#C55A11", "#00B050", "#BF8F00", "#FF66CC", "#404040"];

export interface HabitatArea {
  species: string;
  /** "Endangered", "Threatened" … as USFWS lists the species. */
  listing: string;
  status: "final" | "proposed";
  feature: Feature;
}

export interface HabitatPlace extends Placement {
  species: string;
  listing: string;
  status: "final" | "proposed";
}

const speciesName = (p: Record<string, unknown>) => {
  const name = String(p.comname ?? "").trim();
  return name ? sentenceCase(name) : String(p.sciname ?? "Unnamed species").trim();
};

async function habitatIn(bbox: BBox, offset: number): Promise<HabitatArea[]> {
  const [final, proposed] = await Promise.all([
    queryLayer(FINAL, { bbox, fields: FIELDS, offset }, "USFWS critical habitat"),
    queryLayer(PROPOSED, { bbox, fields: FIELDS, offset }, "USFWS proposed critical habitat").catch(() => [] as Feature[]),
  ]);
  const wrap = (status: HabitatArea["status"]) => (f: Feature): HabitatArea => {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    return { species: speciesName(p), listing: String(p.listing_status ?? "").trim(), status, feature: f };
  };
  return [...final.map(wrap("final")), ...proposed.map(wrap("proposed"))];
}

export interface CriticalHabitat {
  /** Areas in view, clipped to it, with ``species``, ``status``, ``label`` and ``color``. */
  features: FeatureCollection;
  /** Each species/status in view or within the search distance, nearest first. */
  places: HabitatPlace[];
  viewM: number;
  searchM: number;
}

const cache = new Map<string, Promise<CriticalHabitat>>();

/** Each species and status once, at its nearest. */
export function nearestBySpecies(areas: HabitatArea[], boundary: FeatureCollection): HabitatPlace[] {
  const best = new Map<string, HabitatPlace>();
  for (const a of areas) {
    const place = placeFeature(a.feature, boundary);
    const key = `${a.species}|${a.status}`;
    const known = best.get(key);
    if (!known || place.edgeM < known.edgeM) best.set(key, { ...place, species: a.species, listing: a.listing, status: a.status });
  }
  return [...best.values()].sort((a, b) => a.edgeM - b.edgeM);
}

/** Legend label and colour for each species/status, in a stable order. */
function styleRows(areas: { species: string; status: HabitatArea["status"] }[]): Map<string, { label: string; color: string; status: HabitatArea["status"] }> {
  const species = [...new Set(areas.map((a) => a.species))].sort();
  const rows = new Map<string, { label: string; color: string; status: HabitatArea["status"] }>();
  for (const a of [...areas].sort((x, y) => x.species.localeCompare(y.species) || x.status.localeCompare(y.status))) {
    const key = `${a.species}|${a.status}`;
    if (rows.has(key)) continue;
    const color = COLOURS[species.indexOf(a.species) % COLOURS.length];
    rows.set(key, { label: `${a.species} Critical Habitat${a.status === "proposed" ? " (Proposed)" : ""}`, color, status: a.status });
  }
  return rows;
}

/**
 * Critical habitat in ``view`` (drawn), and the nearest designations within ``searchM`` of the
 * site for the note.
 */
export function criticalHabitat(view: BBox, site: BBox, boundary: FeatureCollection, viewM: number, searchM = 25 * MILE_M): Promise<CriticalHabitat> {
  const key = `${view.map((v) => v.toFixed(4)).join(",")}|${site.map((v) => v.toFixed(5)).join(",")}|${searchM}`;
  return memo(cache, key, async () => {
    const inView = await habitatIn(view, (view[2] - view[0]) / 1500);
    // Wider search only for the note (simplified harder: distances to 0.1 mi).
    const dLat = searchM / 111_320;
    const dLng = dLat / Math.cos((((site[1] + site[3]) / 2) * Math.PI) / 180);
    const wide: BBox = [site[0] - dLng, site[1] - dLat, site[2] + dLng, site[3] + dLat];
    const around = searchM > viewM ? await habitatIn(wide, (wide[2] - wide[0]) / 3000).catch(() => inView) : inView;
    const places = nearestBySpecies(around, boundary).filter((p) => p.onSite || p.edgeM <= searchM);
    const rows = styleRows(inView);
    const features: Feature[] = [];
    for (const a of inView) {
      const g = a.feature.geometry;
      if (g?.type !== "Polygon" && g?.type !== "MultiPolygon") continue;
      try {
        const clipped = clipToBox(a.feature, view);
        if (!clipped) continue;
        const row = rows.get(`${a.species}|${a.status}`)!;
        features.push({ ...clipped, properties: { species: a.species, status: a.status, label: row.label, color: row.color } });
      } catch {
        /* a geometry turf cannot clip: skip it */
      }
    }
    return { features: { type: "FeatureCollection", features }, places, viewM, searchM };
  });
}

/** Legend rows: each species (and status) in view; "Critical Habitat Features" when there are none. */
export function habitatLegend(features: FeatureCollection): LegendItem[] {
  const rows = new Map<string, LegendItem>();
  for (const f of features.features) {
    const p = (f.properties ?? {}) as Record<string, string>;
    if (!p.label || rows.has(p.label)) continue;
    rows.set(p.label, { label: p.label, kind: p.status === "proposed" ? "dashed" : "fill", color: p.color, fill: null });
  }
  if (!rows.size) return [{ label: "Critical Habitat Features", kind: "fill", color: "#E00000", fill: null }];
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const listingWord = (listing: string) => (listing ? listing.toLowerCase() : "listed");

/**
 * The G1 note, e.g. "No designated critical habitat is mapped on the site or within 5 mi of
 * it, and none within 25 mi." / "The site lies within final critical habitat for the
 * Houston toad (endangered)." / "Final critical habitat for the Texas fawnsfoot
 * (threatened) lies about 3.2 mi west of the site; the nearest proposed …".
 */
export function habitatNote(places: HabitatPlace[], viewM: number, searchM: number): string {
  const describe = (p: HabitatPlace) =>
    `${p.status} critical habitat for the ${p.species} (${listingWord(p.listing)})`;
  const on = places.filter((p) => p.onSite);
  const near = places.filter((p) => !p.onSite && p.edgeM <= viewM);
  const far = places.filter((p) => !p.onSite && p.edgeM > viewM && p.edgeM <= searchM);
  return fitCount((n) => {
    const sentences: string[] = [];
    if (on.length) sentences.push(`The site lies within ${listMore(on.map(describe), n)}.`);
    if (near.length) sentences.push(`Within ${milesLabel(viewM)}: ${listMore(near.map((p) => `${describe(p)} ${whereText(p)}`), n)}.`);
    if (!on.length && !near.length) {
      sentences.push(`No designated critical habitat is mapped on the site or within ${milesLabel(viewM)} of it.`);
      sentences.push(far.length ? `The nearest is ${describe(far[0])}, ${whereText(far[0])}.` : `None is mapped within ${milesLabel(searchM)}.`);
    }
    return sentences.join(" ");
  }, Math.max(on.length, near.length, 1));
}

/** Habitat outlined (dashed when proposed) in its species colour, lightly filled. */
export function habitatLayers(layer: MapLayer): AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  const proposed = ["==", ["get", "status"], "proposed"];
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": 0.2 * layer.opacity } },
    { id: `${id}-final`, type: "line", source: id, filter: ["!", proposed], layout: { visibility }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": layer.opacity } },
    { id: `${id}-proposed`, type: "line", source: id, filter: proposed, layout: { visibility }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": layer.opacity, "line-dasharray": [3, 2] } },
  ] as unknown as AnyLayer[];
}
