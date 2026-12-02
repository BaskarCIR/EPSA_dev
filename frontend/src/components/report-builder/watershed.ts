/**
 * Watersheds around a site (E3 "Watershed and Hydrologic Unit Code (HUC) Map"), from the USGS
 * Watershed Boundary Dataset (WBD) on The National Map: the HUC-12 subwatersheds in view,
 * outlined and labelled with name and code, the ones the site lies in filled. The note names
 * the site's HUC-12 (with each one's share when the site straddles a divide) and the HUC-10
 * and HUC-8 units it drains through. The service allows browser access (CORS *).
 */
import type { Feature, FeatureCollection } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import { and, arcgisQuery, areaWithin, labelPoint, siteArea, siteAreas, fitNote, type Bbox } from "./surfaceWater";

export const WBD_SERVICE = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer";
const HUC8 = `${WBD_SERVICE}/4`;
const HUC10 = `${WBD_SERVICE}/5`;
const HUC12 = `${WBD_SERVICE}/6`;

/** The site's HUC-12 filled pink and outlined magenta, others outlined only (as the CIR figure). */
export const HUC_STYLE = {
  site: { color: "#C03BC0", fill: "#F5B3F0" },
  other: { color: "#8E6A9E" },
};

/**
 * Fill and outline of each HUC-12 the site lies in, in order: the first is the layer's own colour
 * (pink by default); a site straddling a divide gets a different colour per watershed.
 */
export const SITE_HUC_COLOURS: { color: string; fill: string }[] = [
  HUC_STYLE.site,
  { color: "#1F78B4", fill: "#A6CEE3" },
  { color: "#33A02C", fill: "#B2DF8A" },
  { color: "#E66101", fill: "#FDB863" },
];
const hucColours = (index: number, first: { color: string; fill?: string | null }) =>
  index === 0 ? { color: first.color, fill: first.fill ?? HUC_STYLE.site.fill } : SITE_HUC_COLOURS[index % SITE_HUC_COLOURS.length];

export interface HucUnit {
  huc: string;
  name: string;
}

export interface SiteHuc extends HucUnit {
  /** Share of the site within this unit (0–1). */
  share: number;
}

export interface Watersheds {
  /** HUC-12 polygons (``cls`` "huc", ``site`` true for the site's) and label points (``cls`` "label"). */
  features: FeatureCollection;
  /** HUC-12 units the site lies in, largest share first. */
  atSite: SiteHuc[];
  /** The HUC-10 and HUC-8 units holding the site's HUC-12s. */
  huc10: HucUnit[];
  huc8: HucUnit[];
  /** WBD load date of the site's HUC-12 (epoch ms), for the data-source note. */
  loaded: number | null;
}

const prop = (f: Feature, key: string): unknown => {
  const p = (f.properties ?? {}) as Record<string, unknown>;
  return p[key] ?? p[key.toUpperCase()] ?? p[key.charAt(0).toUpperCase() + key.slice(1)];
};

/** Names of HUC-10 / HUC-8 units by code (attributes only). */
async function unitsByCode(url: string, field: string, codes: string[]): Promise<HucUnit[]> {
  if (!codes.length) return [];
  const params = new URLSearchParams({
    where: `${field} IN (${codes.map((c) => `'${c.replace(/[^0-9]/g, "")}'`).join(",")})`,
    outFields: `${field},name`,
    returnGeometry: "false",
    f: "json",
  });
  const response = await fetch(`${url}/query?${params}`);
  if (!response.ok) throw new Error(`USGS WBD answered ${response.status}`);
  const body = (await response.json()) as { features?: { attributes: Record<string, unknown> }[]; error?: { message?: string } };
  if (body.error) throw new Error(`USGS WBD: ${body.error.message ?? "query failed"}`);
  return (body.features ?? [])
    .map((f) => ({ huc: String(f.attributes[field] ?? ""), name: String(f.attributes.name ?? f.attributes.NAME ?? "").trim() }))
    .sort((a, b) => codes.indexOf(a.huc) - codes.indexOf(b.huc));
}

/** HUC-12 polygons plus the shares of the site in each (pure: from already-fetched polygons). */
export function placeWatersheds(polygons: Feature[], boundary: FeatureCollection, view: Bbox): Pick<Watersheds, "features" | "atSite" | "loaded"> {
  const site = siteAreas(boundary);
  const total = siteArea(boundary);
  const within = polygons.map((f) => ({ f, sqm: total ? areaWithin(f, site) : 0 }));
  const sum = within.reduce((s, w) => s + w.sqm, 0);
  // Slivers under 0.5% are digitising noise along the divide, not a real straddle.
  const atSite = within
    .filter((w) => sum > 0 && w.sqm / sum >= 0.005)
    .map((w) => ({ huc: String(prop(w.f, "huc12") ?? ""), name: String(prop(w.f, "name") ?? "").trim(), share: w.sqm / sum, f: w.f }))
    .sort((a, b) => b.share - a.share);
  const siteCodes = new Set(atSite.map((u) => u.huc));
  // Which of the site's HUC-12s a polygon is (0 = the largest share), for its colour; -1 for others.
  const siteIndex = (huc: string) => atSite.findIndex((u) => u.huc === huc);
  const features: Feature[] = [];
  for (const f of polygons) {
    const huc = String(prop(f, "huc12") ?? "");
    const name = String(prop(f, "name") ?? "").trim();
    const label = `${name}\nHUC ${huc}`;
    const index = siteIndex(huc);
    features.push({ type: "Feature", geometry: f.geometry, properties: { cls: "huc", huc, name, site: siteCodes.has(huc), site_index: index, label } });
    const at = labelPoint(f, view);
    if (at) features.push({ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { cls: "label", huc, site: siteCodes.has(huc), site_index: index, label } });
  }
  const loadedRaw = atSite.length ? Number(prop(atSite[0].f, "loaddate")) : NaN;
  return {
    features: { type: "FeatureCollection", features },
    atSite: atSite.map(({ huc, name, share }) => ({ huc, name, share })),
    loaded: Number.isFinite(loadedRaw) && loadedRaw > 0 ? loadedRaw : null,
  };
}

const cache = new Map<string, Promise<Watersheds>>();

/** WBD HUC-12 units in ``view`` and the HUC-10 / HUC-8 units the site drains through. */
export function watersheds(view: Bbox, boundary: FeatureCollection): Promise<Watersheds> {
  const key = view.map((v) => v.toFixed(4)).join(",") + JSON.stringify(boundary.features.map((f) => f.geometry));
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const polygons = await arcgisQuery(HUC12, view, {
        fields: "huc12,name,loaddate",
        offset: (view[2] - view[0]) / 3000,
        publisher: "USGS WBD",
      });
      const placed = placeWatersheds(polygons, boundary, view);
      const codes12 = placed.atSite.map((u) => u.huc);
      const codes10 = [...new Set(codes12.map((c) => c.slice(0, 10)))];
      const codes8 = [...new Set(codes12.map((c) => c.slice(0, 8)))];
      const [huc10, huc8] = await Promise.all([
        unitsByCode(HUC10, "huc10", codes10).catch(() => [] as HucUnit[]),
        unitsByCode(HUC8, "huc8", codes8).catch(() => [] as HucUnit[]),
      ]);
      return { ...placed, huc10, huc8 };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Legend: one filled row per HUC-12 the site lies in ("Cobb Creek HUC 120602020506"), then other boundaries. */
export function watershedLegend(
  found: Pick<Watersheds, "features" | "atSite">,
  style: { color: string; fill?: string | null } = HUC_STYLE.site
): LegendItem[] {
  const rows: LegendItem[] = found.atSite.map((u, i) => ({
    label: `${u.name} HUC ${u.huc}`,
    kind: "fill",
    ...hucColours(i, style),
  }));
  const others = found.features.features.some((f) => f.properties?.cls === "huc" && !f.properties?.site);
  if (others) rows.push({ label: "Other HUC-12 Boundaries", kind: "line", color: HUC_STYLE.other.color });
  return rows;
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six"];
const pct = (share: number) => (share >= 0.995 ? "nearly all" : share < 0.01 ? "under 1%" : `about ${Math.round(share * 100)}%`);

/**
 * The E3 note, e.g. "The assessment area lies within the Cobb Creek HUC-12 (120602020506), part of
 * the Aquilla Creek HUC-10 (1206020205) and Middle Brazos-Lake Whitney HUC-8 (12060202)."
 */
export function watershedNote(found: Pick<Watersheds, "atSite" | "huc10" | "huc8">): string {
  const units = found.atSite;
  if (!units.length) return "No USGS Watershed Boundary Dataset HUC-12 unit was found at the site.";
  const sentences: { text: string; rank: number }[] = [];
  if (units.length === 1) {
    sentences.push({ text: `The assessment area lies within the ${units[0].name} HUC-12 (${units[0].huc}).`, rank: 0 });
  } else {
    const list = units.map((u, i) => `${u.name} (${u.huc}), ${pct(u.share)}${i === 0 ? " of the site" : ""}`);
    const count = NUMBER_WORDS[units.length] ?? String(units.length);
    sentences.push({ text: `The assessment area straddles ${count} HUC-12 subwatersheds: ${and(list)}.`, rank: 0 });
  }
  const parent = (level: string, list: HucUnit[]) => list.map((u) => `${u.name} HUC-${level} (${u.huc})`);
  const parents = [...parent("10", found.huc10), ...parent("8", found.huc8)];
  if (parents.length) sentences.push({ text: `${units.length === 1 ? "It is" : "They are"} part of the ${and(parents)}.`, rank: 1 });
  return fitNote(sentences);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The data source line: "USGS Watershed Boundary Dataset (WBD), HUC-12, loaded Aug 2024". */
export function watershedSource(loaded: number | null): string {
  const base = "USGS Watershed Boundary Dataset (WBD), HUC-12";
  if (!loaded) return base;
  const d = new Date(loaded);
  return `${base}, loaded ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Map layers for a ``watershed`` source with id ``id``: the site's HUC-12s filled, every HUC-12
 * outlined, and a name + code label in each. ``layer.color`` / ``layer.opacity`` set the site fill.
 */
export function watershedLayers(id: string, layer: MapLayer): mapboxgl.AnyLayer[] {
  const visibility = layer.visible ? "visible" : "none";
  const huc = ["==", ["get", "cls"], "huc"];
  const site = ["==", ["get", "site"], true];
  const label = ["==", ["get", "cls"], "label"];
  // Each of the site's HUC-12s in its own colour (the legend lists the same colours).
  const byIndex = (key: "color" | "fill") => {
    const first = hucColours(0, { color: layer.color, fill: layer.fill });
    const expr: unknown[] = ["match", ["get", "site_index"], 0, first[key]];
    SITE_HUC_COLOURS.slice(1).forEach((c, i) => expr.push(i + 1, c[key]));
    expr.push(key === "fill" ? first.fill : HUC_STYLE.other.color);
    return expr;
  };
  const labelLayout = { visibility, "text-field": ["get", "label"], "text-font": ["Open Sans Bold"], "text-size": 12 };
  return [
    { id: `${id}-fill`, type: "fill", source: id, filter: ["all", huc, site], layout: { visibility }, paint: { "fill-color": byIndex("fill"), "fill-opacity": layer.opacity } },
    {
      id: `${id}-line`,
      type: "line",
      source: id,
      filter: huc,
      layout: { visibility },
      paint: { "line-color": ["case", site, byIndex("color"), HUC_STYLE.other.color], "line-width": ["case", site, layer.line_width, 1.5], "line-opacity": 0.9 },
    },
    // Other watersheds' labels give way when crowded ...
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      filter: ["all", label, ["!", site]],
      layout: { ...labelLayout, "text-allow-overlap": false },
      paint: { "text-color": "#5B1A5B", "text-halo-color": "#FFFFFF", "text-halo-width": 1.5 },
    },
    // ... but every watershed the site lies in is named, with its code: placed first (largest
    // share first), and moved above, below or beside its point rather than dropped when two
    // labels would collide by the divide.
    {
      id: `${id}-site-label`,
      type: "symbol",
      source: id,
      filter: ["all", label, site],
      layout: {
        ...labelLayout,
        "symbol-sort-key": ["get", "site_index"],
        "text-variable-anchor": ["center", "bottom", "top", "right", "left"],
        "text-radial-offset": 1.4,
        "text-justify": "auto",
        "text-allow-overlap": false,
        "text-padding": 2,
      },
      paint: { "text-color": "#3A0F3A", "text-halo-color": "#FFFFFF", "text-halo-width": 1.8 },
    },
  ] as unknown as mapboxgl.AnyLayer[];
}
