/**
 * Conservation lands around a site (G4 "Conservation Lands").
 *
 * - Conservation easements: the National Conservation Easement Database (NCED, compiled by
 *   Ducks Unlimited and partners), from Esri's Living Atlas copy "USA Conservation
 *   Easements" (NCED's own planning application has no public CORS service).
 * - Other protected areas: the USGS Protected Areas Database of the United States
 *   (PAD-US 4.1, Protection Mechanism Category, USGS Gap Analysis Project), fee-owned and
 *   designated areas only (its easements repeat NCED's; proclamation boundaries are not
 *   protection).
 * Both allow browser access and cover the whole country.
 */
import { clipToBox } from "./clip";
import type { AnyLayer } from "mapbox-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { sourceId } from "./mapLayers";
import { fitCount, known, listMore, memo, milesLabel, placeFeature, queryLayer, tidyName, whereText, type BBox, type Placement } from "./appendixG";

export const NCED = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/nced_DO_NOT_DELETE_240308_view/FeatureServer/0";
export const PADUS = "https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Protection_Mechanism_Category_PADUS/FeatureServer/0";

export const CONSERVATION_STYLE = {
  easement: { label: "Conservation Easements", color: "#00A2E8", fill: "#BDEBFF" },
  protected: { label: "Protected Areas (PAD-US)", color: "#2E7D32", fill: "#A5D6A7" },
} as const;
export type ConservationKind = keyof typeof CONSERVATION_STYLE;

export interface ConservationArea extends Placement {
  kind: ConservationKind;
  name: string;
  /** Holder (easement) or manager (protected area), when known. */
  holder: string;
}

export interface ConservationLands {
  /** Areas cut to the view, with ``kind`` (for styling). */
  features: FeatureCollection;
  /** Every area found, nearest first. */
  areas: ConservationArea[];
}

function describe(kind: ConservationKind, p: Record<string, unknown>): { name: string; holder: string } {
  if (kind === "easement") {
    const name = known(tidyName(p.sitename)) || "unnamed conservation easement";
    return { name, holder: known(tidyName(p.esmthldr)) };
  }
  return { name: known(tidyName(p.Unit_Nm)) || known(tidyName(p.Loc_Nm)) || "unnamed protected area", holder: known(tidyName(p.Loc_Mang)) || known(tidyName(p.Mang_Name)) };
}

const cache = new Map<string, Promise<ConservationLands>>();

export function conservationLands(view: BBox, boundary: FeatureCollection): Promise<ConservationLands> {
  const key = `${view.map((v) => v.toFixed(4)).join(",")}|${JSON.stringify(boundary.features.map((f) => f.geometry)).length}`;
  return memo(cache, key, async () => {
    const offset = (view[2] - view[0]) / 2000;
    const [easements, protectedAreas] = await Promise.all([
      queryLayer(NCED, { bbox: view, fields: "sitename,esmthldr,gis_acres", offset }, "NCED conservation easements"),
      queryLayer(PADUS, { bbox: view, where: "Category IN ('Fee','Designation')", fields: "Unit_Nm,Loc_Nm,Loc_Mang,Mang_Name,Category", offset }, "USGS PAD-US").catch(
        () => [] as Feature[]
      ),
    ]);
    const features: Feature[] = [];
    const areas: ConservationArea[] = [];
    const add = (kind: ConservationKind) => (f: Feature) => {
      if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") return;
      const d = describe(kind, (f.properties ?? {}) as Record<string, unknown>);
      areas.push({ kind, ...d, ...placeFeature(f, boundary) });
      try {
        const clipped = clipToBox(f, view);
        if (!clipped) return;
        features.push({ ...clipped, properties: { kind, name: d.name } });
      } catch {
        /* a geometry turf cannot clip: skip it */
      }
    };
    // Protected areas under easements, so easements draw on top.
    protectedAreas.forEach(add("protected"));
    easements.forEach(add("easement"));
    return { features: { type: "FeatureCollection", features }, areas: dedupe(areas).sort((a, b) => a.edgeM - b.edgeM) };
  });
}

/** One entry per name and kind (multi-part units come as several features), at its nearest. */
export function dedupe(areas: ConservationArea[]): ConservationArea[] {
  const best = new Map<string, ConservationArea>();
  for (const a of areas) {
    const k = `${a.kind}|${a.name.toLowerCase()}`;
    const known = best.get(k);
    if (!known || a.edgeM < known.edgeM) best.set(k, a);
  }
  return [...best.values()];
}

/** Legend rows: easements always (as the deck), protected areas when any are drawn. */
export function conservationLegend(features: FeatureCollection): LegendItem[] {
  const kinds = new Set(features.features.map((f) => f.properties?.kind as ConservationKind));
  const rows: LegendItem[] = [{ label: CONSERVATION_STYLE.easement.label, kind: "fill", color: CONSERVATION_STYLE.easement.color, fill: CONSERVATION_STYLE.easement.fill }];
  if (kinds.has("protected")) rows.push({ label: CONSERVATION_STYLE.protected.label, kind: "fill", color: CONSERVATION_STYLE.protected.color, fill: CONSERVATION_STYLE.protected.fill });
  return rows;
}

/**
 * The G4 note, e.g. "No conservation easements or protected areas are mapped on the site or
 * within 1 mi of it. The nearest is the Wetlands Reserve Program (WRP) easement (U.S. Natural
 * Resources Conservation Service), about 2.4 mi north-east."
 */
export function conservationNote(areas: ConservationArea[], withinM: number): string {
  const what = (a: ConservationArea) =>
    a.kind === "easement"
      ? `the ${a.name}${/easement/i.test(a.name) ? "" : " easement"}${a.holder ? ` (${a.holder})` : ""}`
      : `the ${a.name}${a.holder ? ` (${a.holder})` : ""}`;
  const on = areas.filter((a) => a.onSite);
  const near = areas.filter((a) => !a.onSite && a.edgeM <= withinM);
  const far = areas.filter((a) => !a.onSite && a.edgeM > withinM);
  const radius = milesLabel(withinM);
  return fitCount((n) => {
    const sentences: string[] = [];
    if (on.length) sentences.push(`The site overlaps ${listMore(on.map(what), n)}.`);
    if (near.length) sentences.push(`Within ${radius}: ${listMore(near.map((a) => `${what(a)} ${whereText(a)}`), n)}.`);
    if (!on.length && !near.length) {
      sentences.push(`No conservation easements or protected areas are mapped on the site or within ${radius} of it.`);
      if (far.length) sentences.push(`The nearest is ${what(far[0])}, ${whereText(far[0])}.`);
    }
    return sentences.join(" ");
  }, Math.max(on.length, near.length, 1));
}

/** Easements and protected areas filled and outlined in their colours. */
export function conservationLayers(layer: MapLayer): AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  const by = (key: "color" | "fill") => ["match", ["get", "kind"], "protected", CONSERVATION_STYLE.protected[key], CONSERVATION_STYLE.easement[key]];
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": by("fill"), "fill-opacity": 0.6 * layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": by("color"), "line-width": layer.line_width, "line-opacity": layer.opacity } },
  ] as unknown as AnyLayer[];
}
