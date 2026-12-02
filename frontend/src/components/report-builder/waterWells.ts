/**
 * Groundwater wells around a site (D9 "Groundwater Wells").
 *
 * Texas: the Texas Water Development Board Groundwater Database (GWDB): state well number,
 * primary use, aquifer and depth. Elsewhere: USGS groundwater sites (National Water
 * Information System), with depth where recorded. Both allow browser access.
 */
import { bearing, booleanPointInPolygon, centroid, point } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon } from "geojson";
import { placeOf } from "./structures";

const TWDB_GWDB = "https://services.twdb.texas.gov/arcgis/rest/services/Public/TWDB_Groundwater_database/FeatureServer/0";
const USGS_SITES = "https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items";
const MILE_M = 1609.344;

export interface WaterWell {
  id: string;
  lng: number;
  lat: number;
  /** "domestic", "public-supply" … ("" when unknown). */
  use: string;
  /** "Hosston Formation" ("" when unknown). */
  aquifer: string;
  /** Depth in feet, when recorded. */
  depthFt: number | null;
}

const USES: Record<string, string> = {
  "public supply": "public-supply",
  domestic: "domestic",
  irrigation: "irrigation",
  stock: "livestock",
  industrial: "industrial",
  unused: "unused",
  "plugged or destroyed": "plugged",
  institution: "institutional",
  commercial: "commercial",
};

async function twdbWells(bbox: [number, number, number, number]): Promise<WaterWell[]> {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox.map((v) => v.toFixed(5)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "StateWellNumber,PrimaryWaterUse,AquiferCodeName,WellDepth,CoordDDLat,CoordDDLong",
    returnGeometry: "false",
    f: "json",
  });
  const response = await fetch(`${TWDB_GWDB}/query?${params}`);
  if (!response.ok) throw new Error(`TWDB Groundwater Database answered ${response.status}`);
  const body = (await response.json()) as { error?: { message?: string }; features?: { attributes: Record<string, unknown> }[] };
  if (body.error) throw new Error(`TWDB Groundwater Database: ${body.error.message ?? "query failed"}`);
  return (body.features ?? [])
    .map(({ attributes: a }) => {
      const aquifer = String(a.AquiferCodeName ?? "").split(" - ").slice(1).join(" - ").trim();
      const use = String(a.PrimaryWaterUse ?? "").trim().toLowerCase();
      return {
        id: String(a.StateWellNumber ?? "").trim(),
        lng: Number(a.CoordDDLong),
        lat: Number(a.CoordDDLat),
        use: USES[use] ?? use,
        aquifer,
        depthFt: Number(a.WellDepth) > 0 ? Number(a.WellDepth) : null,
      };
    })
    .filter((w) => Number.isFinite(w.lng) && Number.isFinite(w.lat));
}

async function usgsWells(bbox: [number, number, number, number]): Promise<WaterWell[]> {
  const params = new URLSearchParams({ bbox: bbox.map((v) => v.toFixed(5)).join(","), site_type_code: "GW", f: "json", limit: "500" });
  const response = await fetch(`${USGS_SITES}?${params}`);
  if (!response.ok) throw new Error(`USGS water data answered ${response.status}`);
  const body = (await response.json()) as FeatureCollection<Point>;
  return (body.features ?? []).map((f) => {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    return {
      id: String(p.monitoring_location_number ?? f.id ?? ""),
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      use: "",
      aquifer: "",
      depthFt: Number(p.well_constructed_depth ?? p.hole_constructed_depth) > 0 ? Number(p.well_constructed_depth ?? p.hole_constructed_depth) : null,
    };
  });
}

export interface WellsFound {
  wells: WaterWell[];
  source: "twdb" | "usgs";
}

const cache = new Map<string, Promise<WellsFound>>();

/** Wells in ``bbox``: TWDB's in Texas, else USGS's. */
export function waterWells(bbox: [number, number, number, number], inTexas: boolean): Promise<WellsFound> {
  const key = `${inTexas}|${bbox.map((v) => v.toFixed(4)).join(",")}`;
  let found = cache.get(key);
  if (!found) {
    found = inTexas
      ? twdbWells(bbox).then((wells) => ({ wells, source: "twdb" as const }))
      : usgsWells(bbox).then((wells) => ({ wells, source: "usgs" as const }));
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

const COMPASS16 = [
  "north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east",
  "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west",
];
const compass16 = (deg: number) => COMPASS16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

export interface PlacedWell extends WaterWell {
  inside: boolean;
  edgeM: number;
  direction: string;
}

/** The wells within the site or within ``withinM`` of it, nearest first. */
export function placeWells(wells: WaterWell[], boundary: FeatureCollection, withinM: number): PlacedWell[] {
  const areas = boundary.features.filter(
    (f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
  if (!areas.length) return [];
  const centre = centroid({ type: "FeatureCollection", features: areas });
  return wells
    .map((w) => {
      const p = point([w.lng, w.lat]);
      const inside = areas.some((a) => booleanPointInPolygon(p, a));
      const edgeM = inside ? 0 : placeOf(p, boundary).edgeM;
      return { ...w, inside, edgeM, direction: compass16(bearing(centre, p)) };
    })
    .filter((w) => w.inside || w.edgeM <= withinM)
    .sort((a, b) => a.edgeM - b.edgeM);
}

/** Map pins labelled with the well number. */
export function wellPins(wells: PlacedWell[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: wells.map((w) => ({ type: "Feature", properties: { label: w.id }, geometry: { type: "Point", coordinates: [w.lng, w.lat] } })),
  };
}

/**
 * The D9 note, e.g. "No registered wells lie within the site. There are two wells within 1 mi;
 * a domestic well about 0.5 mi north-west and a public-supply well (Hosston Formation, about
 * 2,070 ft deep) about 1.0 mi west-south-west."
 */
export function wellsNote(placed: PlacedWell[], withinM: number, source: WellsFound["source"]): string {
  const radius = `${+(withinM / MILE_M).toFixed(1)} mi`;
  const kind = source === "twdb" ? "registered wells" : "USGS-recorded wells";
  const inside = placed.filter((w) => w.inside);
  const near = placed.filter((w) => !w.inside);
  const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
  const describe = (w: PlacedWell, withPlace: boolean) => {
    const details = [w.aquifer, w.depthFt ? `about ${Math.round(w.depthFt).toLocaleString("en-US")} ft deep` : ""].filter(Boolean).join(", ");
    const what = `${w.use ? `${/^[aeiou]/.test(w.use) ? "an" : "a"} ${w.use} well` : "a well"}${details ? ` (${details})` : ""}`;
    return withPlace ? `${what} about ${(w.edgeM / MILE_M).toFixed(1)} mi ${w.direction}` : what;
  };
  const sentences: string[] = [];
  sentences.push(
    inside.length
      ? `${count(inside.length).replace(/^./, (c) => c.toUpperCase())} ${inside.length > 1 ? kind : kind.replace("wells", "well")} ${inside.length > 1 ? "lie" : "lies"} within the site: ${inside.slice(0, 3).map((w) => describe(w, false)).join("; ")}.`
      : `No ${kind} lie within the site.`
  );
  if (near.length) {
    const shown = near.slice(0, 3).map((w) => describe(w, true));
    const more = near.length > 3 ? `; and ${near.length - 3} more` : "";
    const list = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0];
    sentences.push(`There ${near.length > 1 ? "are" : "is"} ${count(near.length)} well${near.length > 1 ? "s" : ""} within ${radius}; ${list}${more}.`);
  } else {
    sentences.push(`No other wells are recorded within ${radius}.`);
  }
  const text = sentences.join(" ");
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
