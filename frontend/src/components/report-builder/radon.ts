/**
 * EPA Map of Radon Zones (F12 "Radon Assessment Map").
 *
 * The counties of the site's state coloured by EPA radon zone (1 highest, 2 moderate, 3 low
 * potential), from US EPA's own service (geodata.epa.gov, ORD "ROE_Radon", county radon
 * zones), which allows browser access. The site's county is found by a point query, so the
 * figure works anywhere in the United States without knowing the county name.
 */
import type { Feature, FeatureCollection, Point } from "geojson";

import type { LegendItem } from "@/services/reportBuilder";

export const EPA_RADON_SERVICE = "https://geodata.epa.gov/arcgis/rest/services/ORD/ROE_Radon/MapServer/0";

export type RadonZone = 1 | 2 | 3;

/** Fill of a county with no zone on EPA's map. */
export const NO_ZONE_COLOR = "#D9D9D9";

export const RADON_STYLE: Record<RadonZone, { label: string; color: string; potential: string; level: string }> = {
  1: { label: "Zone 1 – Highest Potential", color: "#FF0000", potential: "the highest radon potential", level: "above 4 pCi/L" },
  2: { label: "Zone 2 – Moderate Potential", color: "#F39200", potential: "moderate radon potential", level: "2–4 pCi/L" },
  3: { label: "Zone 3 – Low Potential", color: "#FFF200", potential: "low radon potential", level: "below 2 pCi/L" },
};

/** Colour of the "Project Assessment Area" dot, as in the CIR figure. */
export const SITE_DOT_COLOR = "#3AA935";

export const radonZone = (value: unknown): RadonZone | null => {
  const n = Math.round(Number(value));
  return n === 1 || n === 2 || n === 3 ? n : null;
};

export interface RadonCounty {
  /** "Hill County" (NAMELSAD: parishes and boroughs keep their own word). */
  name: string;
  state: string;
  stateFips: string;
  fips: string;
  zone: RadonZone | null;
}

interface CountyBody {
  error?: { message?: string };
  features?: { attributes: Record<string, unknown> }[];
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());

/** The county (and its radon zone) at a point, or null outside the mapped counties. */
async function countyAt(lng: number, lat: number): Promise<RadonCounty | null> {
  const params = new URLSearchParams({
    geometry: `${lng.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "NAME,NAMELSAD,StateName,STATEFP,CNTYIDFP,RadonZone",
    returnGeometry: "false",
    f: "json",
  });
  const response = await fetch(`${EPA_RADON_SERVICE}/query?${params}`);
  if (!response.ok) throw new Error(`US EPA radon zones answered ${response.status}`);
  const body = (await response.json()) as CountyBody;
  if (body.error) throw new Error(`US EPA radon zones: ${body.error.message ?? "query failed"}`);
  const a = body.features?.[0]?.attributes;
  if (!a) return null;
  return {
    name: String(a.NAMELSAD ?? a.NAME ?? "").trim(),
    state: titleCase(String(a.StateName ?? "").trim()),
    stateFips: String(a.STATEFP ?? "").trim(),
    fips: String(a.CNTYIDFP ?? "").trim(),
    zone: radonZone(a.RadonZone),
  };
}

/** Every county of a state with its zone, generalised for a state-wide map. */
async function stateCounties(stateFips: string): Promise<FeatureCollection> {
  if (!/^\d{2}$/.test(stateFips)) throw new Error("Unknown state for the radon map");
  const params = new URLSearchParams({
    where: `STATEFP='${stateFips}'`,
    outFields: "NAMELSAD,CNTYIDFP,RadonZone",
    outSR: "4326",
    returnGeometry: "true",
    maxAllowableOffset: "0.005",
    geometryPrecision: "4",
    f: "geojson",
  });
  const response = await fetch(`${EPA_RADON_SERVICE}/query?${params}`);
  if (!response.ok) throw new Error(`US EPA radon zones answered ${response.status}`);
  const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
  if (body.error) throw new Error(`US EPA radon zones: ${body.error.message ?? "query failed"}`);
  return { type: "FeatureCollection", features: body.features ?? [] };
}

export interface RadonMap {
  county: RadonCounty | null;
  /** The state's counties coloured by zone (``color``, ``zone``, ``site``), plus the site dot. */
  features: FeatureCollection;
}

/** Colour the counties by zone, mark the site's county, and add the site dot. */
export function colourRadonCounties(counties: FeatureCollection, siteFips: string | null, site: [number, number] | null): FeatureCollection {
  const features: Feature[] = counties.features.map((f) => {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const zone = radonZone(p.RadonZone);
    return {
      ...f,
      properties: {
        name: p.NAMELSAD ?? "",
        zone,
        color: zone ? RADON_STYLE[zone].color : NO_ZONE_COLOR,
        site: siteFips !== null && String(p.CNTYIDFP ?? "") === siteFips,
      },
    };
  });
  if (site) {
    const dot: Feature<Point> = { type: "Feature", properties: { role: "site", color: SITE_DOT_COLOR }, geometry: { type: "Point", coordinates: site } };
    features.push(dot);
  }
  return { type: "FeatureCollection", features };
}

const cache = new Map<string, Promise<RadonMap>>();

/** The radon map for a site centre: its county and the state's counties (cached). */
export function radonMap(lng: number, lat: number): Promise<RadonMap> {
  const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const county = await countyAt(lng, lat);
      if (!county) return { county: null, features: colourRadonCounties({ type: "FeatureCollection", features: [] }, null, [lng, lat]) };
      const counties = await stateCounties(county.stateFips);
      return { county, features: colourRadonCounties(counties, county.fips, [lng, lat]) };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** The three zones (always, as on EPA's map) and the site dot. */
export function radonLegend(features?: FeatureCollection): LegendItem[] {
  // Counties with no zone on EPA's 1993 map (e.g. Broomfield, CO, formed in 2001) are grey.
  const unzoned = (features?.features ?? []).some(
    (f) => (f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon") && !f.properties?.zone
  );
  return [
    ...([1, 2, 3] as RadonZone[]).map((z) => ({ label: RADON_STYLE[z].label, kind: "fill" as const, color: "#666666", fill: RADON_STYLE[z].color })),
    ...(unzoned ? [{ label: "No EPA zone recorded", kind: "fill" as const, color: "#666666", fill: NO_ZONE_COLOR }] : []),
    { label: "Project Assessment Area", kind: "point", color: SITE_DOT_COLOR },
  ];
}

/**
 * The F12 note, e.g. "Hill County, Texas, is in EPA Radon Zone 3, indicating low radon
 * potential (predicted average indoor screening level below 2 pCi/L)."
 */
export function radonNote(county: RadonCounty | null): string {
  if (!county) return "The site lies outside the counties covered by the EPA Map of Radon Zones; no radon zone is assigned.";
  const where = `${county.name}${county.state ? `, ${county.state},` : ""}`;
  if (!county.zone) return `No EPA radon zone is recorded for ${county.name}${county.state ? `, ${county.state}` : ""}.`;
  const s = RADON_STYLE[county.zone];
  return `${where} is in EPA Radon Zone ${county.zone}, indicating ${s.potential} (predicted average indoor screening level ${s.level}).`;
}
