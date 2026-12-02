/**
 * Soil map units within a site (D3 "Soil Survey Map"), from USDA NRCS Soil Data Access
 * (SSURGO), which answers spatial SQL from the browser: each map unit the site touches, with
 * its symbol ("48"), name ("Houston Black clay, 0 to 1 percent slopes"), soil survey area
 * ("Hill County, Texas") and share of the site.
 */
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";

const SDA = "https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest";

export interface SoilUnit {
  survey: string;
  symbol: string;
  name: string;
  /** Share of the site (0–1). */
  share: number;
}

const ring = (r: Position[]) => `(${r.map(([x, y]) => `${x.toFixed(6)} ${y.toFixed(6)}`).join(", ")})`;

/** The site's areas as one WKT (MULTI)POLYGON, for Soil Data Access. */
export function boundaryWkt(boundary: FeatureCollection): string {
  const polygons: Position[][][] = [];
  for (const f of boundary.features) {
    const g = (f as Feature<Polygon | MultiPolygon>).geometry;
    if (g?.type === "Polygon") polygons.push(g.coordinates);
    else if (g?.type === "MultiPolygon") polygons.push(...g.coordinates);
  }
  if (!polygons.length) return "";
  if (polygons.length === 1) return `POLYGON(${polygons[0].map(ring).join(", ")})`;
  return `MULTIPOLYGON(${polygons.map((p) => `(${p.map(ring).join(", ")})`).join(", ")})`;
}

const cache = new Map<string, Promise<SoilUnit[]>>();

/** Map units within the site, largest share first. */
export function soilUnits(boundary: FeatureCollection): Promise<SoilUnit[]> {
  const wkt = boundaryWkt(boundary);
  if (!wkt) return Promise.resolve([]);
  let found = cache.get(wkt);
  if (!found) {
    found = (async () => {
      const site = `geometry::STGeomFromText('${wkt}', 4326).MakeValid()`;
      const query =
        `SELECT l.areaname, mu.musym, mu.muname, SUM(P.mupolygongeo.STIntersection(${site}).STArea()) AS a ` +
        "FROM mupolygon P INNER JOIN mapunit mu ON P.mukey = mu.mukey INNER JOIN legend l ON mu.lkey = l.lkey " +
        `WHERE P.mupolygongeo.STIntersects(${site}) = 1 GROUP BY l.areaname, mu.musym, mu.muname`;
      const response = await fetch(SDA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, format: "JSON+COLUMNNAME" }),
      });
      if (!response.ok) throw new Error(`USDA Soil Data Access answered ${response.status}`);
      const rows = ((await response.json()) as { Table?: string[][] }).Table ?? [];
      const units = rows.slice(1).map(([survey, symbol, name, a]) => ({ survey, symbol, name, share: Number(a) || 0 }));
      const total = units.reduce((t, u) => t + u.share, 0);
      return units
        .map((u) => ({ ...u, share: total ? u.share / total : 0 }))
        .filter((u) => u.share >= 0.001)
        .sort((a, b) => b.share - a.share);
    })();
    found.catch(() => cache.delete(wkt));
    cache.set(wkt, found);
  }
  return found;
}

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const bySymbol = (a: string, b: string) => {
  const [x, y] = [Number.parseFloat(a), Number.parseFloat(b)];
  return Number.isNaN(x) || Number.isNaN(y) || x === y ? a.localeCompare(b) : x - y;
};

/**
 * The D3 note, e.g. "Nine soil map units are identified within the assessment area (7, 8, 24,
 * 35, 48, 49, 74, 77 and 78). The largest are 48 – Houston Black clay, 0 to 1 percent slopes
 * (31%) and 49 – Houston Black clay, 1 to 3 percent slopes (22%)."
 */
export function soilsNote(units: SoilUnit[]): string {
  if (!units.length) return "";
  const symbols = [...new Set(units.map((u) => u.symbol))].sort(bySymbol);
  const n = symbols.length;
  const list = n > 1 ? `${symbols.slice(0, -1).join(", ")} and ${symbols[n - 1]}` : symbols[0];
  const count = n < NUMBERS.length ? NUMBERS[n] : String(n);
  let text =
    n === 1
      ? `One soil map unit is identified within the assessment area: ${units[0].symbol} – ${units[0].name}.`
      : `${count} soil map units are identified within the assessment area (${list}).`;
  if (n > 1) {
    const big = units.filter((u) => u.share >= 0.15).slice(0, 2);
    const describe = (u: SoilUnit) => `${u.symbol} – ${u.name} (${Math.round(u.share * 100)}%)`;
    if (big.length === 1) text += ` The largest is ${describe(big[0])}.`;
    else if (big.length === 2) text += ` The largest are ${describe(big[0])} and ${describe(big[1])}.`;
  }
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}

/** "Hill County, Texas" (or "Hill County, Texas and Bosque County, Texas" across surveys). */
export function soilSurveys(units: SoilUnit[]): string {
  const names = [...new Set(units.map((u) => u.survey).filter(Boolean))];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
}
