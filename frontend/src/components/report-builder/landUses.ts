/**
 * Industrial, commercial and oil-and-gas land uses around a site (Figure B6 "Nearby
 * Industrial, Commercial and Potentially Sensitive Land Uses").
 *
 * Facilities come from US EPA's "Sites Reporting to EPA" service (Envirofacts), which
 * allows browser access: plants reporting toxic releases (TRI) or holding air permits
 * (ICIS-AIR) count as industrial; other hazardous-waste handlers (RCRAInfo: fuel stations,
 * dealers, dry cleaners …) as commercial. Wells and pipelines come from EPSA. The note
 * says how many lie how far from the site and which way, as an author writes it.
 */
import { booleanIntersects, centroid, clustersDbscan, distance, featureCollection, nearestPointOnLine, point } from "@turf/turf";
import type { Feature, FeatureCollection, LineString, MultiPolygon, Point, Polygon } from "geojson";
import { and, edgeSamples, placeOf } from "./structures";
import { clipSentences } from "./noteText";

export const FACILITY_SERVICE = "https://geopub.epa.gov/arcgis/rest/services/EMEF/efpoints/MapServer";
/** Service layers and the kind of facility each one marks. */
export const FACILITY_LAYERS: { id: number; kind: FacilityKind }[] = [
  { id: 1, kind: "industrial" }, // Toxic releases (TRI)
  { id: 3, kind: "industrial" }, // Air pollution (ICIS-AIR)
  { id: 4, kind: "commercial" }, // Hazardous waste (RCRAInfo)
];

export type FacilityKind = "industrial" | "commercial";

export interface Facility {
  id: string;
  kind: FacilityKind;
  name: string;
  city: string;
  lng: number;
  lat: number;
}

const WORDS = { industrial: ["Industrial Facility", "Industrial Facilities", "industrial facility", "industrial facilities"], commercial: ["Commercial Facility", "Commercial Facilities", "commercial facility", "commercial facilities"] };

/**
 * One facility per EPA registry ID, industrial when any of its records is (a plant can be
 * in TRI, ICIS-AIR and RCRAInfo at once).
 */
export function mergeFacilities(records: Facility[]): Facility[] {
  const byId = new Map<string, Facility>();
  for (const r of records) {
    const seen = byId.get(r.id);
    if (!seen) byId.set(r.id, r);
    else if (r.kind === "industrial") seen.kind = "industrial";
  }
  return [...byId.values()];
}

/** Facilities of one kind within this distance of each other share a pin. */
const GROUP_DISTANCE_M = 400;

/** Labelled pins ("Industrial Facility"), one per group of nearby facilities of a kind. */
export function groupFacilities(facilities: Facility[]): FeatureCollection<Point> {
  const pins: Feature<Point>[] = [];
  for (const kind of ["industrial", "commercial"] as FacilityKind[]) {
    const points = facilities.filter((f) => f.kind === kind).map((f) => point([f.lng, f.lat]));
    if (!points.length) continue;
    const clustered = clustersDbscan(featureCollection(points), GROUP_DISTANCE_M / 1000, { minPoints: 1, units: "kilometers" });
    const groups = new Map<number, Feature<Point>[]>();
    clustered.features.forEach((f, i) => {
      const id = f.properties?.cluster ?? -1 - i;
      groups.set(id, [...(groups.get(id) ?? []), f as Feature<Point>]);
    });
    for (const members of groups.values()) {
      const centre = centroid(featureCollection(members));
      const nearest = members.reduce((best, m) => (distance(centre, m) < distance(centre, best) ? m : best));
      const label = members.length > 1 ? WORDS[kind][1] : WORDS[kind][0];
      pins.push({ type: "Feature", geometry: nearest.geometry, properties: { kind, count: members.length, label } });
    }
  }
  return { type: "FeatureCollection", features: pins };
}

const MILE_M = 1609.344;
const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number) => (n < NUMBERS.length ? NUMBERS[n] : String(n));
const miles = (m: number) => (m / MILE_M).toFixed(1);
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
/** A company name as it reads in a sentence: "FLINT HILLS RESOURCES, LC" -> "Flint Hills Resources LC". */
const orgName = (s: string) =>
  titleCase(s.trim())
    .replace(/\s*,\s*/g, " ")
    .replace(/\b(Lc|Llc|Lp|Llp|Usa)\b/g, (m) => m.toUpperCase());

/** Notes print up to this many characters. */
const NOTE_MAX = 400;

/** "about 1.0–1.5 mi south-east" for points off the site. */
function spread(places: { direction: string; edgeM: number }[]): string {
  const lo = Math.min(...places.map((p) => p.edgeM));
  const hi = Math.max(...places.map((p) => p.edgeM));
  const tally = new Map<string, number>();
  for (const p of places) tally.set(p.direction, (tally.get(p.direction) ?? 0) + 1);
  const directions = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([d]) => d);
  if (miles(lo) === "0.0") return `within ${miles(hi)} mi ${and(directions)}`;
  const range = miles(lo) === miles(hi) ? miles(lo) : `${miles(lo)}–${miles(hi)}`;
  return `about ${range} mi ${and(directions)}`;
}

/** Facilities this close to the boundary adjoin it. */
const ADJOINING_M = 100;

/** "a permitted location and a dry hole", when every record has a status and there are few kinds. */
function wellStatuses(statuses: string[]): string {
  if (!statuses.length || statuses.some((s) => !s.trim())) return "";
  const tally = new Map<string, number>();
  for (const s of statuses) tally.set(s.trim().toLowerCase(), (tally.get(s.trim().toLowerCase()) ?? 0) + 1);
  if (tally.size > 3) return "";
  return and(
    [...tally.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([s, n]) => (n === 1 ? `${/^[aeiou]/.test(s) ? "an" : "a"} ${s}` : `${count(n).toLowerCase()} ${s}s`))
  );
}

/** Facilities within ``withinM`` of the site (the query box reaches further at its corners). */
export function facilitiesWithin(facilities: Facility[], boundary: FeatureCollection, withinM: number): Facility[] {
  return facilities.filter((f) => {
    const place = placeOf(point([f.lng, f.lat]), boundary);
    return place.inside || place.edgeM <= withinM;
  });
}

type Area = Feature<Polygon | MultiPolygon>;
const areas = (boundary: FeatureCollection) =>
  boundary.features.filter((f): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon");

/**
 * The B6 note, e.g. "Two O&G well records lie about 1.0–1.5 mi south-east, and two
 * industrial facilities are in Hillsboro, about 4.3–4.8 mi north-west. None is present
 * within the site." Wells and pipelines count within ``wellsWithinM`` of the site,
 * facilities within ``facilitiesWithinM``.
 */
export function landUseNote(
  boundary: FeatureCollection | null,
  wells: FeatureCollection,
  facilities: Facility[],
  pipelines: FeatureCollection,
  wellsWithinM: number,
  facilitiesWithinM: number
): string {
  if (!boundary || !areas(boundary).length) return "";
  // Leave out the least useful details until it fits: the main town, well statuses,
  // the pipeline's product, then its operator.
  let note = "";
  for (let detail = 4; detail >= 0; detail--) {
    note = composeLandUseNote(boundary, wells, facilities, pipelines, wellsWithinM, facilitiesWithinM, detail);
    if (note.length <= NOTE_MAX) return note;
  }
  return clipSentences(note, NOTE_MAX);
}

function composeLandUseNote(
  boundary: FeatureCollection,
  wells: FeatureCollection,
  facilities: Facility[],
  pipelines: FeatureCollection,
  wellsWithinM: number,
  facilitiesWithinM: number,
  detail: number
): string {
  const sentences: string[] = [];
  let inside = 0;

  // Wells (one record per location).
  const wellPoints = new Map<string, Feature<Point>>();
  for (const f of wells.features) {
    if (f.geometry?.type !== "Point") continue;
    const [lng, lat] = f.geometry.coordinates;
    wellPoints.set(`${lng.toFixed(5)},${lat.toFixed(5)}`, f as Feature<Point>);
  }
  const wellPlaces = [...wellPoints.values()].map((p) => ({ ...placeOf(p, boundary), status: String(p.properties?.status ?? "") }));
  const wellsInside = wellPlaces.filter((p) => p.inside).length;
  const wellsNear = wellPlaces.filter((p) => !p.inside && p.edgeM <= wellsWithinM);
  const kinds = detail >= 3 ? wellStatuses(wellsNear.map((p) => p.status)) : "";
  inside += wellsInside;
  const wellRadius = `${(wellsWithinM / MILE_M).toFixed(wellsWithinM % MILE_M ? 1 : 0)} mi`;
  if (wellsInside) {
    sentences.push(`${count(wellsInside)} O&G well record${wellsInside > 1 ? "s are" : " is"} mapped within the site.`);
  }
  if (wellsNear.length) {
    const n = wellsNear.length;
    sentences.push(`${count(n)} ${wellsInside ? "other " : ""}O&G well record${n > 1 ? "s" : ""}${kinds ? ` (${kinds})` : ""} ${n > 1 ? "lie" : "lies"} ${spread(wellsNear)}.`);
  } else if (!wellsInside) {
    sentences.push(`No O&G well records are mapped within ${wellRadius}.`);
  }

  // Facilities, by kind; named by town when most of them share one.
  const facilityRadius = `${(facilitiesWithinM / MILE_M).toFixed(facilitiesWithinM % MILE_M ? 1 : 0)} mi`;
  const facilityParts: string[] = [];
  for (const kind of ["industrial", "commercial"] as FacilityKind[]) {
    const placed = facilities
      .filter((f) => f.kind === kind)
      .map((f) => ({ f, place: placeOf(point([f.lng, f.lat]), boundary) }))
      .filter(({ place }) => place.inside || place.edgeM <= facilitiesWithinM);
    if (!placed.length) continue;
    const within = placed.filter(({ place }) => place.inside).length;
    inside += within;
    const near = placed.filter(({ place }) => !place.inside);
    const n = placed.length;
    const noun = n > 1 ? WORDS[kind][3] : WORDS[kind][2];
    if (!near.length) {
      facilityParts.push(`${count(n).toLowerCase()} ${noun} ${n > 1 ? "are" : "is"} within the site`);
      continue;
    }
    const towns = new Map<string, number>();
    for (const { f } of near) if (f.city) towns.set(f.city, (towns.get(f.city) ?? 0) + 1);
    const [town, inTown] = [...towns.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    const extra = within ? ` (${count(within).toLowerCase()} within the site)` : "";
    const range = spread(near.map(({ place }) => place));
    let text: string;
    const lo = Math.min(...near.map(({ place }) => place.edgeM));
    if (inTown === near.length && lo > MILE_M) text = `${n > 1 ? "are" : "is"} in ${titleCase(town)}, ${range}`;
    else text = `${n > 1 ? "lie" : "lies"} ${range}${detail >= 4 && inTown >= near.length / 2 && inTown > 1 ? `, most in ${titleCase(town)}` : ""}`;
    // Name the nearest when it is close to the site.
    const nearest = near.reduce((a, b) => (b.place.edgeM < a.place.edgeM ? b : a));
    if (near.length > 1 && nearest.place.edgeM <= MILE_M / 2 && nearest.f.name) {
      const name = orgName(nearest.f.name);
      text +=
        nearest.place.edgeM <= ADJOINING_M
          ? `; the nearest, ${name}, adjoins the site to the ${nearest.place.direction}`
          : `; the nearest, ${name}, is about ${miles(nearest.place.edgeM)} mi ${nearest.place.direction}`;
    }
    facilityParts.push(`${count(n).toLowerCase()} ${noun}${extra} ${text}`);
  }
  if (facilityParts.length) {
    const text = facilityParts.join("; ");
    const last = sentences.pop();
    // Join the facilities onto the wells sentence, as the deck does, when both are short.
    if (last && !last.startsWith("No ") && facilityParts.length === 1) sentences.push(`${last.slice(0, -1)}, and ${text}.`);
    else {
      if (last) sentences.push(last);
      sentences.push(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`);
    }
  } else {
    sentences.push(`No industrial or commercial facilities are mapped within ${facilityRadius}.`);
  }

  // Pipelines: crossing, or the nearest one.
  const site = areas(boundary);
  const lines = pipelines.features.filter((f) => f.geometry?.type === "LineString" || f.geometry?.type === "MultiLineString");
  if (lines.some((l) => site.some((a) => booleanIntersects(l, a)))) sentences.push("A pipeline crosses the site.");
  else {
    let best: { direction: string; edgeM: number; props: Record<string, unknown> } | null = null;
    const samples = edgeSamples(boundary, 100, 48).map((c) => point(c));
    for (const l of lines) {
      const coords = l.geometry.type === "LineString" ? [l.geometry.coordinates] : (l.geometry as { coordinates: number[][][] }).coordinates;
      for (const part of coords) {
        if (part.length < 2) continue;
        const line: Feature<LineString> = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: part } };
        for (const s of samples) {
          const place = placeOf(nearestPointOnLine(line, s), boundary);
          if (!best || place.edgeM < best.edgeM) best = { ...place, props: (l.properties ?? {}) as Record<string, unknown> };
        }
      }
    }
    if (best && best.edgeM <= wellsWithinM) {
      // "The nearest pipeline, Atmos Pipeline - Texas (natural gas), is about 0.4 mi west."
      const operator = detail >= 1 && typeof best.props.operator === "string" && best.props.operator.trim() ? orgName(best.props.operator) : "";
      const product = detail >= 2 && typeof best.props.commodity === "string" ? best.props.commodity.trim().toLowerCase() : "";
      const who = operator ? `, ${operator}${product ? ` (${product})` : ""},` : "";
      const where = best.edgeM <= ADJOINING_M ? `runs along the ${best.direction} boundary` : `is about ${miles(best.edgeM)} mi ${best.direction}`;
      sentences.push(`The nearest pipeline${who} ${where}.`);
    }
    else sentences.push(`No pipelines are mapped within ${wellRadius}.`);
  }

  if (!inside) sentences.push("No well or facility is mapped within the site.");
  return sentences.join(" ");
}
