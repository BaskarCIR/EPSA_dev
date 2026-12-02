/**
 * Federally listed and proposed species whose ranges include a site (G3 "Endangered Species
 * Review").
 *
 * The list comes from USFWS IPaC (Information for Planning and Consultation): its location
 * API takes the site footprint and returns the listed and proposed species USFWS expects
 * there - the official federal screening list, with statewide placeholder ranges already
 * resolved by USFWS. It allows browser access (POST, JSON). The map draws the same species'
 * current ranges from USFWS's range shapefiles as published for ESA consultation by EPA
 * (EPA_GEO "Endangered Species Range Areas", diced layer, refreshed with ECOS). When IPaC
 * does not answer, the note is built from those ranges instead.
 *
 * The CIR deck used IUCN Red List ranges (via a Texas viewer) - those include species with no
 * federal status (e.g. American elm) and have no public CORS service, so they are not used.
 */
import { area as turfArea, bboxPolygon, booleanIntersects } from "@turf/turf";
import { clipToBox } from "./clip";
import type { AnyLayer } from "mapbox-gl";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { sourceId } from "./mapLayers";
import { fit, fitList, memo, queryLayer, siteAreas, type BBox } from "./appendixG";

export const IPAC_RESOURCES = "https://ipac.ecosphere.fws.gov/location/api/resources";
/** IPaC asks callers to identify themselves (X-Organization / X-Project; both allowed by its CORS). */
export const IPAC_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
  "X-Organization": "Report Builder",
  "X-Project": "Phase I ESA species screening",
};
export const SPECIES_RANGES = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Species_Ranges/FeatureServer/3";

/** Ranges larger than the map: one wash over the whole map (as the deck's range viewer shows it). */
const WHOLE = { color: "#C55A11", fill: "#F4B183" };

/** Legend label for the ranges that cover the whole map. */
export function wholeLabel(labels: string[]): string {
  const named =
    labels.length === 1
      ? `${labels[0]} – range covers whole map`
      : labels.length <= 3
        ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]} – ranges cover whole map`
        : "";
  // Legend labels are saved with at most 80 characters; longer lists are counted instead.
  if (named && named.length <= 80) return named;
  return labels.length === 1 ? `${labels[0].slice(0, 55)} – range covers whole map` : `Ranges of ${labels.length} listed species – cover whole map`;
}

const COLOURS = ["#C55A11", "#7030A0", "#0070C0", "#00B050", "#E00000", "#BF8F00", "#FF66CC", "#404040", "#00B0F0", "#843C0C"];

export interface ListedSpecies {
  name: string;
  /** "Endangered", "Threatened", "Proposed Threatened", "Experimental Population" … */
  status: string;
  /** "Birds", "Clams" … */
  group: string;
  /** ECOS population id, to match ranges. */
  id: string;
}

export interface SpeciesFound {
  species: ListedSpecies[];
  source: "ipac" | "ranges";
  /**
   * Ranges in view, cut to it, with ``name``, ``label``, ``color``. Ranges that cover the
   * whole view are merged into one ``whole`` wash (USFWS ranges are often multi-state).
   */
  features: FeatureCollection;
}

/** Rank: endangered, threatened, then proposed and other statuses. */
const rank = (status: string) => {
  const s = status.toLowerCase();
  if (s.startsWith("endangered")) return 0;
  if (s.startsWith("threatened")) return 1;
  if (s.includes("experimental")) return 2;
  if (s.startsWith("proposed endangered")) return 3;
  if (s.startsWith("proposed")) return 4;
  return 5;
};

export function sortSpecies(list: ListedSpecies[]): ListedSpecies[] {
  const seen = new Set<string>();
  return [...list]
    .sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name))
    .filter((s) => {
      const k = s.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** Species from an IPaC location response (``resources.populationsBySid``). */
export function ipacSpecies(body: unknown): ListedSpecies[] {
  const resources = (body as { resources?: { populationsBySid?: Record<string, { population?: Record<string, unknown> }> } })?.resources;
  const list: ListedSpecies[] = [];
  for (const [sid, entry] of Object.entries(resources?.populationsBySid ?? {})) {
    const p = entry?.population ?? {};
    const name = String(p.optionalCommonName ?? p.shortName ?? p.optionalScientificName ?? "").trim();
    if (!name) continue;
    const id = String((p.sid as { id?: unknown } | undefined)?.id ?? sid);
    list.push({ name, status: String(p.listingStatusName ?? "").trim(), group: String(p.groupName ?? "").trim(), id });
  }
  return sortSpecies(list);
}

async function fromIpac(boundary: FeatureCollection): Promise<ListedSpecies[]> {
  const site = siteAreas(boundary);
  if (!site.length) return [];
  const geometry: Geometry =
    site.length === 1
      ? site[0].geometry
      : { type: "MultiPolygon", coordinates: site.flatMap((s) => (s.geometry.type === "Polygon" ? [s.geometry.coordinates] : s.geometry.coordinates)) };
  const response = await fetch(IPAC_RESOURCES, {
    method: "POST",
    headers: IPAC_HEADERS,
    body: JSON.stringify({
      "location.footprint": JSON.stringify(geometry),
      timeout: 2,
      apiVersion: "1.0.0",
      includeOtherFwsResources: false,
      includeCrithabGeometry: false,
    }),
  });
  if (!response.ok) throw new Error(`USFWS IPaC answered ${response.status}`);
  return ipacSpecies(await response.json());
}

const rangeSpecies = (p: Record<string, unknown>): ListedSpecies => ({
  name: String(p.Common_Name ?? p.Scientific_Name ?? "").trim(),
  status: String(p.ESA_Listing_Status ?? "").trim(),
  group: String(p.Species_Group ?? "").trim(),
  id: String(p.ECOS_Listed_Species_ID ?? "").trim(),
});

/** Statuses as the note writes them ("proposed threatened"). */
export const statusWord = (status: string) => status.toLowerCase().replace(/\s+/g, " ").trim() || "listed";

/** "Whooping crane (E)" style legend labels. */
const SHORT: [RegExp, string][] = [
  [/^endangered/i, "E"],
  [/^threatened/i, "T"],
  [/^proposed endangered/i, "PE"],
  [/^proposed threatened/i, "PT"],
  [/experimental/i, "XN"],
];
export const shortStatus = (status: string) => SHORT.find(([re]) => re.test(status))?.[1] ?? status;

/** Words kept capitalised in common names: places, people and regions. */
const PROPER =
  /^(Texas|American|Mexican|Mexico|Houston|Florida|Indiana|Pacific|Atlantic|Gulf|California|Kemp's|Arogos|Plains|Rio|Grande|Guadalupe|Brazos|Colorado|Edwards|Comal|San|Marcos|Barton|Austin|Bexar|Ozark|Navasota|Tobusch|Johnston's|Franklin's|Suckley's|Virginia|Hawaiian|Mariana|Attwater's|Sprague's)$/;

/** Common names as the deck writes them: lower case except proper nouns ("Texas fawnsfoot", "whooping crane"). */
export function displayName(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => (PROPER.test(w) ? w : w.toLowerCase()))
    .join(" ");
}

const cache = new Map<string, Promise<SpeciesFound>>();

export function listedSpecies(view: BBox, boundary: FeatureCollection): Promise<SpeciesFound> {
  const key = `${view.map((v) => v.toFixed(4)).join(",")}|${JSON.stringify(siteAreas(boundary).map((a) => a.geometry))}`;
  return memo(cache, key, async () => {
    const [ipac, ranges] = await Promise.all([
      fromIpac(boundary).then(
        (list) => list,
        () => null
      ),
      queryLayer(
        SPECIES_RANGES,
        { bbox: view, where: "Lead_Agency='FWS'", fields: "Common_Name,Scientific_Name,ESA_Listing_Status,ECOS_Listed_Species_ID,Species_Group", offset: (view[2] - view[0]) / 800 },
        "USFWS species ranges"
      ).catch(() => [] as Feature[]),
    ]);
    const site = siteAreas(boundary);
    let species: ListedSpecies[];
    let source: SpeciesFound["source"];
    if (ipac) {
      species = ipac;
      source = "ipac";
    } else {
      if (!ranges.length) throw new Error("Neither USFWS IPaC nor the USFWS species ranges answered");
      species = sortSpecies(ranges.filter((f) => site.some((s) => booleanIntersects(f, s))).map((f) => rangeSpecies(f.properties ?? {})));
      source = "ranges";
    }
    // Draw the ranges of the species listed for the site.
    const wanted = new Map(species.map((s, i) => [s.id, i]));
    const byName = new Map(species.map((s, i) => [s.name.toLowerCase(), i]));
    const features: Feature[] = [];
    const viewArea = turfArea(bboxPolygon(view));
    const whole: string[] = [];
    for (const f of ranges) {
      const r = rangeSpecies(f.properties ?? {});
      const i = wanted.get(r.id) ?? byName.get(r.name.toLowerCase());
      if (i === undefined || (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon")) continue;
      const s = species[i];
      try {
        const clipped = clipToBox(f, view);
        if (!clipped) continue;
        const label = `${displayName(s.name)} (${shortStatus(s.status)})`;
        if (turfArea(clipped) >= 0.98 * viewArea) {
          if (!whole.includes(label)) whole.push(label);
          continue;
        }
        features.push({ ...clipped, properties: { name: s.name, label, color: COLOURS[i % COLOURS.length], order: i + 1 } });
      } catch {
        /* a geometry turf cannot clip: skip it */
      }
    }
    if (whole.length) {
      // Drawn well past the view so no edge shows when the map's frame is wider than the view.
      const [w, s, e, n] = view;
      const padX = e - w;
      const padY = n - s;
      const wash = bboxPolygon([w - padX, s - padY, e + padX, n + padY]);
      features.unshift({ ...wash, properties: { label: wholeLabel(whole), ...WHOLE, whole: true, fillOpacity: 0.45, order: 0 } });
    }
    return { species, source, features: { type: "FeatureCollection", features } };
  });
}

/** Legend rows: one per species range drawn, in the note's order; "Species Ranges" when none. */
export function speciesLegend(features: FeatureCollection): LegendItem[] {
  const rows = new Map<string, { color: string; fill: string; order: number }>();
  for (const f of features.features) {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const label = String(p.label ?? "");
    if (label && !rows.has(label)) rows.set(label, { color: String(p.color), fill: String(p.fill ?? p.color), order: Number(p.order) });
  }
  if (!rows.size) return [{ label: "Species Ranges (USFWS)", kind: "fill", color: "#C55A11", fill: "#F4B183" }];
  return [...rows.entries()].sort((a, b) => a[1].order - b[1].order).map(([label, { color, fill }]) => ({ label, kind: "fill" as const, color, fill }));
}

/**
 * The G3 note, e.g. "USFWS IPaC lists 5 federally listed or proposed species whose ranges
 * include the site: whooping crane (endangered), piping plover (threatened) … Ranges are
 * county-scale and do not confirm presence."
 */
export function speciesNote(species: ListedSpecies[], source: SpeciesFound["source"]): string {
  const caveat = "Ranges are broad (county-scale or larger) and do not confirm presence.";
  const who = source === "ipac" ? "USFWS IPaC lists" : "USFWS current ranges include";
  if (!species.length) {
    return source === "ipac"
      ? `USFWS IPaC lists no federally listed or proposed species for the site. ${caveat}`
      : `No USFWS current range of a federally listed or proposed species includes the site. ${caveat}`;
  }
  const n = species.length;
  const items = species.map((s) => `${displayName(s.name)} (${statusWord(s.status)})`);
  const head =
    source === "ipac"
      ? `${who} ${n} federally listed or proposed species for the site: `
      : `${who} the site for ${n} federally listed or proposed species: `;
  return fitList(items, (list) => fit(`${head}${list}. ${caveat}`, 10_000));
}

/** Ranges filled lightly in their species colour and outlined; a whole-map range is one wash, no outline. */
export function speciesLayers(layer: MapLayer): AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["coalesce", ["get", "fill"], ["get", "color"]], "fill-opacity": ["*", ["coalesce", ["get", "fillOpacity"], 0.2], layer.opacity] } },
    { id: `${id}-line`, type: "line", source: id, filter: ["!=", ["get", "whole"], true], layout: { visibility }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": layer.opacity } },
  ] as unknown as AnyLayer[];
}
