/**
 * Tree canopy within a site (Appendix H "Potential On-Site Environmental Concerns" and
 * "Potential Environmental Constraints"): acres of woodland inside the project boundary.
 *
 * Woodland is the NLCD forest (41 deciduous, 42 evergreen, 43 mixed) and woody wetland (90)
 * classes of the USGS Annual NLCD map, the same classes the "Tree Canopy" (woodland) layer
 * draws. The values are read at a grid of points about 30 m apart inside the boundary (one per
 * NLCD pixel) with the image service's getSamples, from the USDA Forest Service copy on
 * GeoPlatform, which allows browser access. The woodland share of the points times the site's
 * area gives the acres; the woodland points tell which streams the canopy follows.
 */
import { area, booleanPointInPolygon, centroid, point } from "@turf/turf";
import type { FeatureCollection, Position } from "geojson";
import { NLCD_ANNUAL_SERVICE, NLCD_LAST_YEAR } from "./nlcdAnnual";
import { siteAreas } from "./surfaceWater";

/** NLCD forest and woody wetland classes. */
export const CANOPY_CLASSES = new Set([41, 42, 43, 90]);
/** The service returns at most this many samples per request. */
const SAMPLES_PER_REQUEST = 1000;

export interface SiteCanopy {
  year: number;
  /** Square metres of woodland within the site. */
  sqm: number;
  /** Share of the site (0–1) that is woodland. */
  share: number;
  /** Points sampled with a value. */
  samples: number;
  /** The woodland sample points (lng, lat). */
  points: Position[];
}

/**
 * Points on a regular grid inside the site, about ``minStepM`` apart (wider on large sites so
 * there are at most ``maxPoints``).
 */
export function siteGrid(boundary: FeatureCollection, maxPoints = 4000, minStepM = 30): Position[] {
  const site = siteAreas(boundary);
  if (!site.length) return [];
  const sqm = site.reduce((s, a) => s + area(a), 0);
  const step = Math.max(minStepM, Math.sqrt(sqm / maxPoints));
  const coords = site.flatMap((a) => (a.geometry.type === "Polygon" ? a.geometry.coordinates : a.geometry.coordinates.flat())).flat();
  const lngs = coords.map((p) => p[0]);
  const lats = coords.map((p) => p[1]);
  const lat0 = centroid({ type: "FeatureCollection", features: site }).geometry.coordinates[1];
  const dLat = step / 110_540;
  const dLng = step / (111_320 * Math.cos((lat0 * Math.PI) / 180));
  const out: Position[] = [];
  for (let y = Math.min(...lats) + dLat / 2; y < Math.max(...lats); y += dLat) {
    for (let x = Math.min(...lngs) + dLng / 2; x < Math.max(...lngs); x += dLng) {
      const p = point([x, y]);
      if (site.some((a) => booleanPointInPolygon(p, a))) out.push([+x.toFixed(6), +y.toFixed(6)]);
    }
  }
  return out;
}

/** Woodland acres from the class values read at ``points`` (null where the map has no data). Pure. */
export function canopyFromSamples(points: Position[], values: (number | null)[], siteSqm: number, year: number): SiteCanopy {
  const woodland: Position[] = [];
  let valid = 0;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v) || v <= 0 || v > 95) return; // 0 / 250: no data
    valid++;
    if (CANOPY_CLASSES.has(v)) woodland.push(points[i]);
  });
  const share = valid ? woodland.length / valid : 0;
  return { year, sqm: share * siteSqm, share, samples: valid, points: woodland };
}

const yearTime = (year: number) => Date.UTC(year, 5, 1);

async function sampleValues(points: Position[], year: number): Promise<(number | null)[]> {
  const values: (number | null)[] = new Array(points.length).fill(null);
  const chunks: number[] = [];
  for (let i = 0; i < points.length; i += SAMPLES_PER_REQUEST) chunks.push(i);
  await Promise.all(
    chunks.map(async (start) => {
      const part = points.slice(start, start + SAMPLES_PER_REQUEST);
      const body = new URLSearchParams({
        geometry: JSON.stringify({ points: part, spatialReference: { wkid: 4326 } }),
        geometryType: "esriGeometryMultipoint",
        returnFirstValueOnly: "true",
        time: String(yearTime(year)),
        f: "json",
      });
      // POST: a grid of points is too long for a URL. Form data keeps it a simple (CORS-safe) request.
      const response = await fetch(`${NLCD_ANNUAL_SERVICE}/getSamples`, { method: "POST", body });
      if (!response.ok) throw new Error(`USDA Forest Service NLCD answered ${response.status}`);
      const json = (await response.json()) as { error?: { message?: string }; samples?: { locationId: number; value: string }[] };
      if (json.error) throw new Error(`USDA Forest Service NLCD: ${json.error.message ?? "sampling failed"}`);
      for (const s of json.samples ?? []) {
        const v = Number(s.value);
        if (s.locationId >= 0 && s.locationId < part.length) values[start + s.locationId] = Number.isFinite(v) ? v : null;
      }
    })
  );
  return values;
}

const cache = new Map<string, Promise<SiteCanopy | null>>();

/** Woodland (NLCD forest and woody wetland) within the site in ``year`` (cached per boundary and year). */
export function siteCanopy(boundary: FeatureCollection, year = NLCD_LAST_YEAR): Promise<SiteCanopy | null> {
  const site = siteAreas(boundary);
  if (!site.length) return Promise.resolve(null);
  const key = `${year}|${JSON.stringify(site.map((a) => a.geometry))}`;
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const points = siteGrid(boundary);
      if (!points.length) return null;
      const values = await sampleValues(points, year);
      return canopyFromSamples(points, values, site.reduce((s, a) => s + area(a), 0), year);
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}
