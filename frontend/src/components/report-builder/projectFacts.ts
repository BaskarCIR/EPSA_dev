import { area as turfArea } from "@turf/turf";
import type { FeatureCollection } from "geojson";

import type { AdjoiningSummary } from "@/services/reportBuilder";
import { landCoverText, siteDescription } from "./landCover";

/**
 * Facts about the project read from EPSA (the Firestore project and its
 * parcels). Stored in the report as ``facts`` so page text and map filters
 * can use them as {{county}}, {{state_fips}}, {{parcel_ids}} …
 */

/** USPS code -> [name, FIPS]. */
export const US_STATES: Record<string, [string, string]> = {
  AL: ["Alabama", "01"], AK: ["Alaska", "02"], AZ: ["Arizona", "04"], AR: ["Arkansas", "05"], CA: ["California", "06"],
  CO: ["Colorado", "08"], CT: ["Connecticut", "09"], DE: ["Delaware", "10"], DC: ["District of Columbia", "11"],
  FL: ["Florida", "12"], GA: ["Georgia", "13"], HI: ["Hawaii", "15"], ID: ["Idaho", "16"], IL: ["Illinois", "17"],
  IN: ["Indiana", "18"], IA: ["Iowa", "19"], KS: ["Kansas", "20"], KY: ["Kentucky", "21"], LA: ["Louisiana", "22"],
  ME: ["Maine", "23"], MD: ["Maryland", "24"], MA: ["Massachusetts", "25"], MI: ["Michigan", "26"], MN: ["Minnesota", "27"],
  MS: ["Mississippi", "28"], MO: ["Missouri", "29"], MT: ["Montana", "30"], NE: ["Nebraska", "31"], NV: ["Nevada", "32"],
  NH: ["New Hampshire", "33"], NJ: ["New Jersey", "34"], NM: ["New Mexico", "35"], NY: ["New York", "36"],
  NC: ["North Carolina", "37"], ND: ["North Dakota", "38"], OH: ["Ohio", "39"], OK: ["Oklahoma", "40"], OR: ["Oregon", "41"],
  PA: ["Pennsylvania", "42"], RI: ["Rhode Island", "44"], SC: ["South Carolina", "45"], SD: ["South Dakota", "46"],
  TN: ["Tennessee", "47"], TX: ["Texas", "48"], UT: ["Utah", "49"], VT: ["Vermont", "50"], VA: ["Virginia", "51"],
  WA: ["Washington", "53"], WV: ["West Virginia", "54"], WI: ["Wisconsin", "55"], WY: ["Wyoming", "56"], PR: ["Puerto Rico", "72"],
};

const NAME_TO_CODE = new Map(Object.entries(US_STATES).map(([code, [name]]) => [name.toLowerCase(), code]));

export function stateCode(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (US_STATES[v.toUpperCase()]) return v.toUpperCase();
  return NAME_TO_CODE.get(v.toLowerCase()) ?? null;
}

/** "Hill County" -> "Hill" (the Census BASENAME). */
export function countyBaseName(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+(county|parish|borough|census area|municipality)$/i, "").trim();
}

interface ProjectDoc {
  projectName?: string;
  location?: string;
  projectLocation?: { county?: string; state_code?: string };
  projectCoordinates?: [number, number];
}

const LIST_LIMIT = 6;

/** Five decimal places (about 1 m); empty if not a number. */
function coordinate(value: unknown): string {
  const n = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(n) ? "" : n.toFixed(5);
}

function list(values: string[]): string {
  const unique = [...new Set(values.map((v) => v.trim()).filter(Boolean))];
  if (unique.length <= LIST_LIMIT) return unique.join(", ");
  return `${unique.slice(0, LIST_LIMIT).join(", ")} and ${unique.length - LIST_LIMIT} more`;
}

/** Acres inside the boundary's polygons (an uploaded or drawn boundary). */
export function boundaryAcres(boundary: FeatureCollection | null): number {
  const polygons = (boundary?.features ?? []).filter((f) => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon");
  return polygons.length ? turfArea({ type: "FeatureCollection", features: polygons }) / 4046.8564224 : 0;
}

/** Facts for a project; only non-empty values are returned. */
export function projectFacts(
  project: ProjectDoc | null,
  boundary: FeatureCollection | null,
  adjoining: AdjoiningSummary | null = null,
  siteParcels: Array<Record<string, unknown>> | null = null
): Record<string, string> {
  const boundaryParcels = (boundary?.features ?? [])
    .map((f) => (f.properties ?? {}) as Record<string, unknown>)
    .filter((p) => p.source === "parcel");
  // An uploaded boundary has no parcel records of its own: use the ReportAll parcels under it.
  const parcels = boundaryParcels.length ? boundaryParcels : (siteParcels ?? []);
  const firstParcel = parcels[0] ?? {};
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

  const code = stateCode(project?.projectLocation?.state_code) ?? stateCode(str(firstParcel.state_abbr));
  const county = countyBaseName(project?.projectLocation?.county || str(firstParcel.county_name));
  // The site's acres: the parcels' recorded acreage when the boundary is the parcels, else the
  // area of the uploaded boundary itself (which may cover only part of a parcel).
  const acres = boundaryParcels.length
    ? boundaryParcels.reduce((sum, p) => sum + (Number.parseFloat(str(p.acreage_calc)) || 0), 0)
    : boundaryAcres(boundary);

  const facts: Record<string, string> = {
    county,
    state: code ?? "",
    state_name: code ? US_STATES[code][0] : "",
    state_fips: code ? US_STATES[code][1] : "",
    place: str(firstParcel.muni_name) || str(firstParcel.mail_placename),
    parcel_ids: list(parcels.map((p) => str(p.parcel_id))),
    parcel_owners: list(parcels.map((p) => str(p.owner))),
    site_acres: acres > 0 ? acres.toFixed(acres >= 100 ? 0 : 1) : "",
    latitude: coordinate(project?.projectCoordinates?.[0] ?? firstParcel.latitude),
    longitude: coordinate(project?.projectCoordinates?.[1] ?? firstParcel.longitude),
    // What covers the site (B1), from the parcels' USGS NLCD land cover in ReportAll.
    site_description: siteDescription(parcels),
    site_land_cover: landCoverText(parcels),
    // Surrounding properties (A5), from ReportAll's parcel records.
    adjoining_parcels: adjoining?.text ?? "",
    adjoining_count: adjoining?.count ? String(adjoining.count) : "",
    adjoining_land_use: adjoining?.land_use ?? "",
    adjoining_land_cover: adjoining?.land_cover ?? "",
    adjoining_main_cover: adjoining?.main_cover ?? "",
  };
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v));
}

export const FACT_LABELS: Record<string, string> = {
  county: "County",
  state: "State code",
  state_name: "State",
  state_fips: "State FIPS",
  place: "Nearest place",
  parcel_ids: "Parcel IDs",
  parcel_owners: "Parcel owners",
  site_acres: "Site acres",
  latitude: "Latitude",
  longitude: "Longitude",
  site_description: "Site description (B1 note)",
  site_land_cover: "Site land cover (NLCD)",
  adjoining_parcels: "Adjoining parcels (A5 note)",
  adjoining_count: "Adjoining parcel count",
  adjoining_land_use: "Adjoining land use (county)",
  adjoining_land_cover: "Adjoining land cover (NLCD)",
  adjoining_main_cover: "Adjoining main land cover",
};
