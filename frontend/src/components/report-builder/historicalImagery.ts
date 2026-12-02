/**
 * Historical aerial and satellite imagery for a given year (Appendix C "Historical Aerial
 * Imagery – 1985 …"), from Microsoft Planetary Computer, which allows browser access:
 *
 * - USDA NAIP aerial photography (0.6–1 m) when the year has a NAIP flight over the site
 *   (every two or three years since about 2010);
 * - otherwise the clearest USGS Landsat scene of that year (30 m, from 1982), as Google
 *   Earth shows for older years.
 *
 * The figure's note names the image actually shown ({{map_imagery}}): sensor, date and
 * resolution, so the reader knows what was reviewed.
 */
import { bboxPolygon, booleanContains } from "@turf/turf";
import type { Feature, Polygon } from "geojson";

const PC = "https://planetarycomputer.microsoft.com/api";
/** Landsat 4 TM, the first in Planetary Computer's Landsat Collection 2 Level-2. */
export const FIRST_IMAGERY_YEAR = 1982;
const LANDSAT_STYLE = "assets=red&assets=green&assets=blue&nodata=0&color_formula=gamma+RGB+2.7,+saturation+1.5,+sigmoidal+RGB+15+0.55";
const NAIP_STYLE = "assets=image&asset_bidx=image%7C1%2C2%2C3&nodata=0";

export interface YearImagery {
  /** Raster tile URL template ({z}/{x}/{y}). */
  tiles: string;
  /** "USGS Landsat 5 satellite image, 5 Oct 1985 (30 m)". */
  description: string;
}

interface StacItem {
  id: string;
  geometry: Polygon;
  properties: { datetime: string; platform?: string; gsd?: number; "eo:cloud_cover"?: number };
}

async function stacSearch(body: Record<string, unknown>): Promise<StacItem[]> {
  const response = await fetch(`${PC}/stac/v1/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Planetary Computer search answered ${response.status}`);
  return ((await response.json()) as { features?: StacItem[] }).features ?? [];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const month = (iso: string) => {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** "Landsat 5" from "landsat-5". */
export const landsatName = (platform = "") => platform.replace(/^landsat-(\d)$/, "Landsat $1") || "Landsat";

/**
 * The best Landsat scene of a year over the area: fully covering it, least cloud, and not
 * Landsat 7 after its 2003 scan-line fault (striped images) unless nothing else exists.
 */
export function bestLandsat(items: StacItem[], area: Feature<Polygon>, year: number): StacItem | null {
  const covering = items.filter((i) => {
    try {
      return booleanContains({ type: "Feature", properties: {}, geometry: i.geometry }, area);
    } catch {
      return false;
    }
  });
  const pool = covering.length ? covering : items;
  const striped = (i: StacItem) => year >= 2003 && i.properties.platform === "landsat-7";
  const ranked = [...pool].sort(
    (a, b) =>
      Number(striped(a)) - Number(striped(b)) ||
      (a.properties["eo:cloud_cover"] ?? 100) - (b.properties["eo:cloud_cover"] ?? 100)
  );
  return ranked[0] ?? null;
}

const cache = new Map<string, Promise<YearImagery>>();

/** Imagery of ``year`` over ``bbox`` (west, south, east, north). */
export function imageryForYear(year: number, bbox: [number, number, number, number]): Promise<YearImagery> {
  const key = `${year}|${bbox.map((v) => v.toFixed(4)).join(",")}`;
  let found = cache.get(key);
  if (!found) {
    found = findImagery(year, bbox);
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

async function findImagery(year: number, bbox: [number, number, number, number]): Promise<YearImagery> {
  if (!Number.isInteger(year) || year < FIRST_IMAGERY_YEAR) {
    throw new Error(`No satellite imagery before ${FIRST_IMAGERY_YEAR}: upload an aerial photo with Image / PDF`);
  }
  const area = bboxPolygon(bbox);
  const datetime = `${year}-01-01T00:00:00Z/${year}-12-31T23:59:59Z`;

  // NAIP aerial photography, when flown that year.
  const naip = await stacSearch({ collections: ["naip"], intersects: area.geometry, datetime, limit: 50 });
  if (naip.length) {
    const register = await fetch(`${PC}/data/v1/mosaic/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        "filter-lang": "cql2-json",
        filter: {
          op: "and",
          args: [
            { op: "=", args: [{ property: "collection" }, "naip"] },
            { op: "anyinteracts", args: [{ property: "datetime" }, { interval: [`${year}-01-01T00:00:00Z`, `${year}-12-31T23:59:59Z`] }] },
            { op: "s_intersects", args: [{ property: "geometry" }, area.geometry] },
          ],
        },
        sortby: [{ field: "datetime", direction: "desc" }],
      }),
    });
    if (!register.ok) throw new Error(`Planetary Computer mosaic answered ${register.status}`);
    const { searchid } = (await register.json()) as { searchid: string };
    const dates = naip.map((i) => i.properties.datetime).sort();
    const when = month(dates[0]) === month(dates[dates.length - 1]) ? month(dates[0]) : `${month(dates[0])}–${month(dates[dates.length - 1])}`;
    const gsd = Math.min(...naip.map((i) => i.properties.gsd ?? 1));
    return {
      tiles: `${PC}/data/v1/mosaic/${searchid}/tiles/WebMercatorQuad/{z}/{x}/{y}@2x?collection=naip&${NAIP_STYLE}`,
      description: `USDA NAIP aerial photography, ${when} (${gsd} m)`,
    };
  }

  // Otherwise the clearest Landsat scene that year.
  const landsat = await stacSearch({
    collections: ["landsat-c2-l2"],
    intersects: area.geometry,
    datetime,
    query: { "eo:cloud_cover": { lt: 20 } },
    sortby: [{ field: "eo:cloud_cover", direction: "asc" }],
    limit: 40,
  });
  const scene = bestLandsat(landsat, area, year);
  if (!scene) throw new Error(`No clear aerial or satellite image found for ${year}: upload one with Image / PDF`);
  return {
    tiles: `${PC}/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}@2x?collection=landsat-c2-l2&item=${scene.id}&${LANDSAT_STYLE}&format=png`,
    description: `USGS ${landsatName(scene.properties.platform)} satellite image, ${day(scene.properties.datetime)} (30 m)`,
  };
}
