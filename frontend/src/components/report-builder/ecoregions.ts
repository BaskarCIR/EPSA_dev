/**
 * Ecoregions around a site (G2 "Eco Regions Screening").
 *
 * US EPA's Level III and IV Ecoregions of the Continental United States (EPA Office of
 * Research and Development, geodata.epa.gov), which carries for each region the CEC
 * North American Level III code and name the deck quotes ("9.4.7 Texas Blackland
 * Prairies"). Layer 11 holds the Level III polygons (drawn) and layer 7 the Level IV ones
 * (named in the note). The service allows browser access.
 */
import { area, booleanIntersects, featureCollection, intersect } from "@turf/turf";
import { clipToBox } from "./clip";
import type { AnyLayer } from "mapbox-gl";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { sourceId } from "./mapLayers";
import { and, fit, memo, queryLayer, siteAreas, type BBox } from "./appendixG";

export const ECOREGIONS = "https://geodata.epa.gov/arcgis/rest/services/ORD/USEPA_Ecoregions_Level_III_and_IV/MapServer";
const LEVEL3 = `${ECOREGIONS}/11`;
const LEVEL4 = `${ECOREGIONS}/7`;

/** The region(s) the site is in get the deck's blue; others a soft palette by code. */
const SITE_COLOURS = ["#8080FF", "#5B9BD5", "#A9A9F5"];
const OTHER_COLOURS = ["#F4B183", "#A9D18E", "#FFD966", "#C9A0DC", "#F8CBAD", "#9DC3E6", "#D9D9D9", "#E2F0D9"];

export interface EcoregionShare {
  /** CEC North American Level III code ("9.4.7"), or the US code when there is none. */
  code: string;
  name: string;
  /** Share of the site, 0–1. */
  share: number;
  /** Level IV regions within it at the site ("32a Northern Blackland Prairie"). */
  level4: { code: string; name: string; share: number }[];
}

export interface EcoregionMap {
  /** Level III polygons cut to the view, with ``code``, ``label`` and ``color``. */
  features: FeatureCollection;
  atSite: EcoregionShare[];
}

const regionCode = (p: Record<string, unknown>) => String(p.NA_L3CODE ?? p.US_L3CODE ?? "").trim();
const regionName = (p: Record<string, unknown>) => String(p.NA_L3NAME ?? p.US_L3NAME ?? "").trim();
export const regionLabel = (code: string, name: string) => (code ? `${code} ${name}` : name);

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** A region's fill: blue for those at the site (in order), else a stable palette colour. */
export function regionColour(code: string, siteCodes: string[]): string {
  const i = siteCodes.indexOf(code);
  return i >= 0 ? SITE_COLOURS[i % SITE_COLOURS.length] : OTHER_COLOURS[hash(code) % OTHER_COLOURS.length];
}

/** How much of the site each feature covers (by key), shares of the whole site. */
export function siteShares(features: Feature[], boundary: FeatureCollection, keyOf: (f: Feature) => string): Map<string, number> {
  const site = siteAreas(boundary);
  const total = site.reduce((s, a) => s + area(a), 0);
  const shares = new Map<string, number>();
  if (!total) return shares;
  for (const f of features) {
    if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") continue;
    for (const s of site) {
      if (!booleanIntersects(f, s)) continue;
      let part = 0;
      try {
        const cut = intersect(featureCollection([f as Feature<Polygon | MultiPolygon>, s]));
        part = cut ? area(cut) : 0;
      } catch {
        /* a geometry turf cannot intersect: skip it */
      }
      if (part > 0) shares.set(keyOf(f), (shares.get(keyOf(f)) ?? 0) + part / total);
    }
  }
  return shares;
}

const cache = new Map<string, Promise<EcoregionMap>>();

export function ecoregionMap(view: BBox, site: BBox, boundary: FeatureCollection): Promise<EcoregionMap> {
  const key = `${view.map((v) => v.toFixed(4)).join(",")}|${site.map((v) => v.toFixed(5)).join(",")}`;
  return memo(cache, key, async () => {
    const [level3, level4] = await Promise.all([
      queryLayer(LEVEL3, { bbox: view, fields: "US_L3CODE,US_L3NAME,NA_L3CODE,NA_L3NAME", offset: (view[2] - view[0]) / 1500 }, "EPA ecoregions"),
      // Only around the site, at full detail, for the note.
      queryLayer(LEVEL4, { bbox: site, fields: "US_L4CODE,US_L4NAME,US_L3CODE,NA_L3CODE,NA_L3NAME" }, "EPA Level IV ecoregions").catch(() => [] as Feature[]),
    ]);
    const atSite = ecoregionsAtSite(level3, level4, boundary);
    const siteCodes = atSite.map((r) => r.code);
    const features: Feature[] = [];
    for (const f of level3) {
      if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") continue;
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const code = regionCode(p);
      try {
        const clipped = clipToBox(f, view);
        if (!clipped) continue;
        features.push({ ...clipped, properties: { code, label: regionLabel(code, regionName(p)), color: regionColour(code, siteCodes) } });
      } catch {
        /* a geometry turf cannot clip: skip it */
      }
    }
    return { features: { type: "FeatureCollection", features }, atSite };
  });
}

/** The Level III regions (with their Level IV parts) the site lies in, largest share first. */
export function ecoregionsAtSite(level3: Feature[], level4: Feature[], boundary: FeatureCollection): EcoregionShare[] {
  const props = (f: Feature) => (f.properties ?? {}) as Record<string, unknown>;
  const names = new Map(level3.map((f) => [regionCode(props(f)), regionName(props(f))]));
  // Level IV pieces are detailed; prefer them for the shares and fall back to Level III.
  const l4Shares = siteShares(level4, boundary, (f) => `${regionCode(props(f))}|${String(props(f).US_L4CODE ?? "")}|${String(props(f).US_L4NAME ?? "")}`);
  const regions = new Map<string, EcoregionShare>();
  for (const [k, share] of l4Shares) {
    const [code, l4code, l4name] = k.split("|");
    const r = regions.get(code) ?? { code, name: names.get(code) ?? "", share: 0, level4: [] };
    if (!r.name) r.name = String(level4.map(props).find((p) => regionCode(p) === code)?.NA_L3NAME ?? "");
    r.share += share;
    r.level4.push({ code: l4code, name: l4name, share });
    regions.set(code, r);
  }
  if (!regions.size) {
    for (const [code, share] of siteShares(level3, boundary, (f) => regionCode(props(f)))) {
      regions.set(code, { code, name: names.get(code) ?? "", share, level4: [] });
    }
  }
  const list = [...regions.values()].filter((r) => r.share >= 0.005);
  const total = list.reduce((s, r) => s + r.share, 0) || 1;
  // Shares of the part of the site that is mapped (slivers at the coast or border aside).
  for (const r of list) {
    r.share /= total;
    r.level4.sort((a, b) => b.share - a.share);
  }
  return list.sort((a, b) => b.share - a.share);
}

/** Legend rows: each Level III region in view, the site's first. */
export function ecoregionLegend(features: FeatureCollection, atSite: EcoregionShare[] = []): LegendItem[] {
  const rows = new Map<string, { color: string; code: string }>();
  for (const f of features.features) {
    const p = (f.properties ?? {}) as Record<string, string>;
    if (p.label && !rows.has(p.label)) rows.set(p.label, { color: p.color, code: p.code });
  }
  const order = (code: string) => {
    const i = atSite.findIndex((r) => r.code === code);
    return i < 0 ? 99 : i;
  };
  return [...rows.entries()]
    .sort((a, b) => order(a[1].code) - order(b[1].code) || a[0].localeCompare(b[0]))
    .map(([label, { color }]) => ({ label, kind: "fill" as const, color: color === SITE_COLOURS[0] ? "#0000FF" : "#666666", fill: color }));
}

const pct = (share: number) => `${Math.max(1, Math.round(share * 100))}%`;

/**
 * The G2 note, e.g. "The site lies entirely within the 9.4.7 Texas Blackland Prairies
 * ecoregion (Level IV 32a Northern Blackland Prairie)." or, across a boundary, "The site lies
 * mainly within the … ecoregion (about 70%), with the rest in the … ecoregion (about 30%)."
 */
export function ecoregionNote(atSite: EcoregionShare[]): string {
  if (!atSite.length) return "No EPA Level III ecoregion is mapped at the site.";
  const l4 = (r: EcoregionShare) => {
    const parts = r.level4.filter((x) => x.share >= 0.01).map((x) => `${x.code} ${x.name}`);
    return parts.length ? ` (Level IV ${and(parts)})` : "";
  };
  const [first, ...rest] = atSite;
  if (!rest.length || first.share >= 0.99) {
    return fit(`The site lies entirely within the ${regionLabel(first.code, first.name)} ecoregion${l4(first)}.`);
  }
  const others = rest.map((r) => `the ${regionLabel(r.code, r.name)} ecoregion (about ${pct(r.share)})`);
  return fit(
    `The site lies mainly within the ${regionLabel(first.code, first.name)} ecoregion (about ${pct(first.share)}), ` +
      `with the rest in ${and(others)}.`
  );
}

/** Regions filled by their colour and outlined, with their labels. */
export function ecoregionLayers(layer: MapLayer): AnyLayer[] {
  const id = sourceId(layer);
  const visibility = layer.visible ? "visible" : "none";
  return [
    { id: `${id}-fill`, type: "fill", source: id, layout: { visibility }, paint: { "fill-color": ["get", "color"], "fill-opacity": 0.45 * layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, layout: { visibility }, paint: { "line-color": "#3333AA", "line-width": layer.line_width, "line-opacity": layer.opacity } },
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      layout: { visibility, "text-field": ["get", "label"], "text-font": ["Open Sans Bold"], "text-size": 12 },
      paint: { "text-color": "#FFFFFF", "text-halo-color": "#1F1F7A", "text-halo-width": 1.5 },
    },
  ] as unknown as AnyLayer[];
}
