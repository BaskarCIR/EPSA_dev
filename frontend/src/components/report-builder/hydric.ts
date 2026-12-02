/**
 * Hydric soil rating by map unit within a site (D4 "Hydric Soil Rating Map"), as Web Soil
 * Survey's "Hydric Rating by Map Unit": each SSURGO map unit, cut to the site boundary, rated
 * by the percentage of its components that are hydric soils (muaggatt.hydclprs), from USDA
 * NRCS Soil Data Access.
 */
import type { Feature, FeatureCollection, MultiPolygon, Position } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";
import { boundaryWkt } from "./soils";

const SDA = "https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest";

/** Web Soil Survey's hydric rating classes, wettest first. */
export const HYDRIC_CLASSES = [
  { label: "Hydric (100%)", min: 100, max: 100, color: "#1F4E9E" },
  { label: "Hydric (66 to 99%)", min: 66, max: 99, color: "#4A90D9" },
  { label: "Hydric (33 to 65%)", min: 33, max: 65, color: "#9EC9F0" },
  { label: "Hydric (1 to 32%)", min: 1, max: 32, color: "#F2E394" },
  { label: "Not hydric (0%)", min: 0, max: 0, color: "#73C95A" },
];
export const hydricClass = (pct: number) => HYDRIC_CLASSES.find((c) => pct >= c.min && pct <= c.max) ?? HYDRIC_CLASSES[4];

// ------------------------------------------------------------------ WKT

function parseRings(text: string): Position[][] {
  // "(x y, x y), (x y, ...)" -> rings
  return [...text.matchAll(/\(([^()]+)\)/g)].map((m) =>
    m[1].split(",").map((pair) => pair.trim().split(/\s+/).slice(0, 2).map(Number) as Position)
  );
}

/** Polygons from SQL Server WKT: POLYGON, MULTIPOLYGON, or the polygons of a GEOMETRYCOLLECTION. */
export function wktPolygons(wkt: string): Position[][][] {
  const out: Position[][][] = [];
  const re = /(MULTIPOLYGON|POLYGON)\s*\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g;
  for (const m of wkt.matchAll(re)) {
    if (m[1] === "POLYGON") out.push(parseRings(m[2]));
    else for (const poly of m[2].matchAll(/\(((?:\([^()]*\)\s*,?\s*)+)\)/g)) out.push(parseRings(poly[1]));
  }
  return out.filter((p) => p.length && p[0].length >= 4);
}

// ------------------------------------------------------------------ query

export interface HydricResult {
  /** Units cut to the site, with symbol, name, rating, class and colour. */
  features: FeatureCollection<MultiPolygon>;
  /** Per map unit: share of the site (0–1) and hydric rating (%). */
  units: { symbol: string; name: string; hydric: number; share: number }[];
}

const cache = new Map<string, Promise<HydricResult>>();

export function hydricUnits(boundary: FeatureCollection): Promise<HydricResult> {
  const wkt = boundaryWkt(boundary);
  if (!wkt) return Promise.resolve({ features: { type: "FeatureCollection", features: [] }, units: [] });
  let found = cache.get(wkt);
  if (!found) {
    found = (async () => {
      const site = `geometry::STGeomFromText('${wkt}', 4326).MakeValid()`;
      const query =
        `SELECT mu.musym, mu.muname, ma.hydclprs, P.mupolygongeo.STIntersection(${site}).STArea() AS a, ` +
        `P.mupolygongeo.STIntersection(${site}).Reduce(0.000002).STAsText() AS wkt ` +
        "FROM mupolygon P INNER JOIN mapunit mu ON P.mukey = mu.mukey LEFT JOIN muaggatt ma ON ma.mukey = mu.mukey " +
        `WHERE P.mupolygongeo.STIntersects(${site}) = 1`;
      const response = await fetch(SDA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, format: "JSON+COLUMNNAME" }),
      });
      if (!response.ok) throw new Error(`USDA Soil Data Access answered ${response.status}`);
      const rows = ((await response.json()) as { Table?: string[][] }).Table ?? [];
      const features: Feature<MultiPolygon>[] = [];
      const byUnit = new Map<string, { symbol: string; name: string; hydric: number; area: number }>();
      let total = 0;
      for (const [symbol, name, hyd, a, text] of rows.slice(1)) {
        const hydric = Number(hyd) || 0;
        const area = Number(a) || 0;
        const polygons = wktPolygons(text ?? "");
        if (!polygons.length || area <= 0) continue;
        total += area;
        const cls = hydricClass(hydric);
        features.push({ type: "Feature", properties: { musym: symbol, muname: name, hydric, class: cls.label, color: cls.color }, geometry: { type: "MultiPolygon", coordinates: polygons } });
        const key = `${symbol}|${name}`;
        const unit = byUnit.get(key) ?? { symbol, name, hydric, area: 0 };
        unit.area += area;
        byUnit.set(key, unit);
      }
      const units = [...byUnit.values()]
        .map(({ area, ...u }) => ({ ...u, share: total ? area / total : 0 }))
        .sort((a, b) => b.share - a.share);
      return { features: { type: "FeatureCollection", features }, units };
    })();
    found.catch(() => cache.delete(wkt));
    cache.set(wkt, found);
  }
  return found;
}

/** Legend rows for the classes on the site, wettest first. */
export function hydricLegend(units: HydricResult["units"]): LegendItem[] {
  const present = new Set(units.map((u) => hydricClass(u.hydric).label));
  return HYDRIC_CLASSES.filter((c) => present.has(c.label)).map((c) => ({ label: c.label, kind: "fill", color: "#333333", fill: c.color }));
}

/**
 * The D4 note, e.g. "92% of the site is not hydric (hydric rating 0%). 74 – Tinn clay, 0 to 1
 * percent slopes, frequently flooded (8% of the site) has a hydric rating of 5%."
 */
export function hydricNote(units: HydricResult["units"]): string {
  if (!units.length) return "";
  const pct = (s: number) => Math.round(s * 100);
  const dry = units.filter((u) => u.hydric === 0).reduce((t, u) => t + u.share, 0);
  const wet = units.filter((u) => u.hydric > 0).sort((a, b) => b.hydric - a.hydric || b.share - a.share);
  if (!wet.length) return "No soil map unit on the site is rated hydric (hydric rating 0%).";
  const parts: string[] = [];
  if (dry > 0) parts.push(`${pct(dry)}% of the site is not hydric (hydric rating 0%).`);
  const shown = wet.slice(0, 3).map((u) => `${u.symbol} – ${u.name} (${pct(u.share) || "<1"}% of the site) has a hydric rating of ${u.hydric}%`);
  parts.push(`${shown.join("; ")}.`);
  if (wet.length > 3) parts.push(`${wet.length - 3} more unit${wet.length - 3 > 1 ? "s are" : " is"} partly hydric.`);
  const text = parts.join(" ");
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
