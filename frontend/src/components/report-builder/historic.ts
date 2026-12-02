/**
 * Historic resources around a site (G5 "Review of Historical Structures and Infrastructures").
 *
 * - Historical Properties: the National Register of Historic Places (National Park Service,
 *   NRHP locations service - points, and polygons for districts), nationwide.
 * - Historical Markers: Texas Historical Commission (THC) Official Texas Historical Markers.
 * - Historical Sites: THC cemeteries and State Historic Sites.
 * The THC layers come from the Texas Historic Sites Atlas service (gis.thc.texas.gov), so
 * markers and sites are only available in Texas. All three services allow browser access.
 */
import { centroid } from "@turf/turf";
import type { AnyLayer } from "mapbox-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { sourceId } from "./mapLayers";
import { fitCount, listMore, memo, milesLabel, overlaps, placeFeature, queryLayer, TEXAS, tidyName, whereText, type BBox, type Placement } from "./appendixG";

export const NRHP = "https://mapservices.nps.gov/arcgis/rest/services/cultural_resources/nrhp_locations/MapServer";
export const THC_ATLAS = "https://gis.thc.texas.gov/arcgis/rest/services/Historical/FeatureServer";

export type HistoricKind = "property" | "marker" | "site";

/** As the deck's legend: navy properties (a star there), green markers, red sites. */
export const HISTORIC_STYLE: Record<HistoricKind, { label: string; color: string }> = {
  property: { label: "Historical Properties", color: "#1F3A93" },
  marker: { label: "Historical Markers", color: "#66CC66" },
  site: { label: "Historical Sites", color: "#E00000" },
};

export interface HistoricResource extends Placement {
  kind: HistoricKind;
  name: string;
  /** "NRHP-listed district", "historical marker", "cemetery", "State Historic Site". */
  what: string;
}

export interface HistoricResources {
  /** Points (and NRHP/cemetery outlines) with ``kind``, ``name``. */
  features: FeatureCollection;
  resources: HistoricResource[];
  /** THC layers were searched (the site is in Texas and the atlas answered). */
  texas: boolean;
}

function describe(kind: HistoricKind, layer: string, p: Record<string, unknown>): { name: string; what: string } {
  if (kind === "property") {
    const type = String(p.ResType ?? "").trim().toLowerCase();
    const nhl = String(p.Is_NHL ?? "").toLowerCase() === "true" || p.Is_NHL === 1;
    return { name: tidyName(p.RESNAME) || "Unnamed property", what: `${nhl ? "National Historic Landmark" : "NRHP-listed"}${type ? ` ${type}` : " property"}` };
  }
  if (kind === "marker") return { name: tidyName(p.NAME) || "Historical marker", what: "historical marker" };
  if (layer === "cemetery") {
    const name = tidyName(p.CEMNAME) || "Unnamed";
    return { name: /cemetery/i.test(name) ? name : `${name} Cemetery`, what: "cemetery" };
  }
  return { name: tidyName(p.title) || "State Historic Site", what: "State Historic Site" };
}

const cache = new Map<string, Promise<HistoricResources>>();

export function historicResources(view: BBox, boundary: FeatureCollection): Promise<HistoricResources> {
  const key = `${view.map((v) => v.toFixed(4)).join(",")}|${JSON.stringify(boundary.features.map((f) => f.geometry)).length}`;
  return memo(cache, key, async () => {
    // The rough Texas box also takes in parts of neighbouring states: ask the atlas whether a
    // Texas county lies in view (and so whether its records apply).
    const inTexas =
      overlaps(view, TEXAS) &&
      (await queryLayer(`${THC_ATLAS}/7`, { bbox: view, fields: "CNTY_NM", noGeometry: true, limit: 1 }, "Texas Historic Sites Atlas").then(
        (counties) => counties.length > 0,
        () => true
      ));
    const thc = (layer: number, fields: string) => queryLayer(`${THC_ATLAS}/${layer}`, { bbox: view, fields }, "Texas Historic Sites Atlas");
    const none = Promise.resolve([] as Feature[]);
    const [points, polygons, markers, cemeteries, stateSites] = await Promise.all([
      queryLayer(`${NRHP}/0`, { bbox: view, fields: "NRIS_Refnum,RESNAME,ResType,Is_NHL" }, "NPS National Register"),
      queryLayer(`${NRHP}/1`, { bbox: view, fields: "NRIS_Refnum,RESNAME,ResType,Is_NHL", offset: (view[2] - view[0]) / 3000 }, "NPS National Register").catch(() => [] as Feature[]),
      inTexas ? thc(2, "NAME,MarkerNum").catch(() => null) : none,
      inTexas ? thc(5, "CEMNAME,CEMTYPE").catch(() => null) : none,
      inTexas ? thc(24, "title").catch(() => null) : none,
    ]);
    const texas = inTexas && markers !== null && cemeteries !== null;
    const resources: HistoricResource[] = [];
    const features: Feature[] = [];
    const seen = new Map<string, number>();
    const add = (kind: HistoricKind, layer: string) => (f: Feature) => {
      if (!f.geometry) return;
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const d = describe(kind, layer, p);
      const place = placeFeature(f, boundary);
      // NRHP properties come as a point and often a polygon too: keep one, at its nearest.
      const ref = kind === "property" ? String(p.NRIS_Refnum ?? "") : "";
      if (ref && seen.has(ref)) {
        const i = seen.get(ref)!;
        if (place.edgeM < resources[i].edgeM) resources[i] = { ...resources[i], ...place };
      } else {
        if (ref) seen.set(ref, resources.length);
        resources.push({ kind, ...d, ...place });
      }
      const props = { kind, name: d.name };
      features.push({ ...f, properties: props });
      if (f.geometry.type !== "Point" && f.geometry.type !== "MultiPoint") features.push({ ...centroid(f), properties: props });
    };
    points.forEach(add("property", "nrhp"));
    polygons.forEach(add("property", "nrhp"));
    (markers ?? []).forEach(add("marker", "marker"));
    (cemeteries ?? []).forEach(add("site", "cemetery"));
    (stateSites ?? []).forEach(add("site", "state-site"));
    return { features: { type: "FeatureCollection", features }, resources: resources.sort((a, b) => a.edgeM - b.edgeM), texas };
  });
}

/** Legend rows: always the deck's three (two outside Texas, where there are no THC records). */
export function historicLegend(texas = true): LegendItem[] {
  const kinds: HistoricKind[] = texas ? ["property", "marker", "site"] : ["property"];
  return kinds.map((k) => ({ label: HISTORIC_STYLE[k].label, kind: "point" as const, color: HISTORIC_STYLE[k].color, fill: HISTORIC_STYLE[k].color }));
}

/**
 * The G5 note, e.g. "No historical properties, markers or sites are recorded on or within
 * 1 mi of the site. The nearest is the Oliver Family Cemetery (cemetery), about 1.3 mi south."
 */
export function historicNote(resources: HistoricResource[], withinM: number, texas: boolean): string {
  const radius = milesLabel(withinM);
  const what = (r: HistoricResource) => `the ${r.name}${r.what === "cemetery" ? "" : ` (${r.what})`}`;
  const on = resources.filter((r) => r.onSite);
  const near = resources.filter((r) => !r.onSite && r.edgeM <= withinM);
  const far = resources.filter((r) => !r.onSite && r.edgeM > withinM);
  const kinds = texas ? "historical properties, markers or sites" : "National Register properties";
  return fitCount((n) => {
    const sentences: string[] = [];
    if (!texas) sentences.push("Texas Historical Commission markers and sites are not available for this location.");
    if (on.length) sentences.push(`On the site: ${listMore(on.map(what), n)}.`);
    if (near.length) sentences.push(`Within ${radius}: ${listMore(near.map((r) => `${what(r)} ${whereText(r)}`), n)}.`);
    if (!on.length && !near.length) {
      sentences.push(`No ${kinds} are recorded on or within ${radius} of the site.`);
      if (far.length) sentences.push(`The nearest is ${what(far[0])}, ${whereText(far[0])}.`);
    }
    return sentences.join(" ");
  }, Math.max(on.length, near.length, 1));
}

/** Points coloured by kind, labelled by name; NRHP districts and cemeteries outlined. */
export function historicLayers(layer: MapLayer): AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  const colour = ["match", ["get", "kind"], "marker", HISTORIC_STYLE.marker.color, "site", HISTORIC_STYLE.site.color, HISTORIC_STYLE.property.color];
  const point = ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false];
  const area = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
  return [
    { id: `${id}-area`, type: "line", source: id, filter: area, layout: { visibility }, paint: { "line-color": colour, "line-width": 1.5, "line-opacity": layer.opacity } },
    {
      id: `${id}-point`,
      type: "circle",
      source: id,
      filter: point,
      layout: { visibility },
      paint: { "circle-color": colour, "circle-radius": Math.max(5, layer.line_width * 2), "circle-stroke-color": "#000000", "circle-stroke-width": 1, "circle-opacity": layer.opacity },
    },
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      filter: point,
      layout: {
        visibility,
        "text-field": ["get", "name"],
        "text-font": ["Open Sans Bold"],
        "text-size": 11,
        "text-variable-anchor": ["left", "right", "bottom", "top"],
        "text-radial-offset": 0.9,
        "text-allow-overlap": false,
      },
      paint: { "text-color": "#FFFFFF", "text-halo-color": "#000000", "text-halo-width": 1.5 },
    },
  ] as unknown as AnyLayer[];
}
