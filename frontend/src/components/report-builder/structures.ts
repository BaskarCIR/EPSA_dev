/**
 * Buildings and other structures around a site (Figure B5 "Existing Buildings, Roads and
 * Other Visible Infrastructure").
 *
 * Buildings come from FEMA's USA Structures (building outlines mapped by ORNL from
 * imagery, each with an occupancy class: residential, commercial, agriculture …), which
 * allows browser access. Nearby buildings of the same kind are grouped into one labelled
 * pin ("Residential Buildings"), as an author marks them by hand, and the figure's note
 * says where each kind lies relative to the site ("residences to the south and north-west").
 */
import {
  bearing,
  booleanPointInPolygon,
  centroid,
  clustersDbscan,
  distance,
  featureCollection,
  point,
  pointToLineDistance,
  polygonToLine,
} from "@turf/turf";
import type { Feature, FeatureCollection, LineString, MultiPolygon, Point, Polygon } from "geojson";
import { clipSentences } from "./noteText";

export const STRUCTURES_SERVICE =
  "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0";

export type StructureKind = "substation" | "commercial" | "industrial" | "residential" | "public" | "agricultural" | "other";

/** Pin labels and the words a note uses, per kind (order: how the note lists them). */
const KINDS: Record<StructureKind, { one: string; many: string; noun1: string; nounN: string }> = {
  substation: { one: "Electrical Substation", many: "Electrical Substations", noun1: "an electrical substation", nounN: "electrical substations" },
  commercial: { one: "Commercial Building", many: "Commercial Buildings", noun1: "a commercial building", nounN: "commercial buildings" },
  industrial: { one: "Industrial Building", many: "Industrial Buildings", noun1: "an industrial building", nounN: "industrial buildings" },
  residential: { one: "Residential Building", many: "Residential Buildings", noun1: "a residence", nounN: "residences" },
  public: { one: "Public Building", many: "Public Buildings", noun1: "a public building", nounN: "public buildings" },
  agricultural: { one: "Agricultural Building", many: "Agricultural Buildings", noun1: "an agricultural building", nounN: "agricultural buildings" },
  other: { one: "Structure", many: "Structures", noun1: "an unclassified structure", nounN: "unclassified structures" },
};
const ORDER = Object.keys(KINDS) as StructureKind[];

/** The kind of a FEMA USA Structures building, from its occupancy class (OCC_CLS). */
export function structureKind(occupancy: unknown): StructureKind {
  const value = String(occupancy ?? "").toLowerCase();
  if (value.startsWith("residential")) return "residential";
  if (value.startsWith("commercial")) return "commercial";
  if (value.startsWith("industrial")) return "industrial";
  if (value.startsWith("agri")) return "agricultural";
  if (["government", "education", "assembly"].some((k) => value.startsWith(k))) return "public";
  return "other";
}

/** Buildings of the same kind within this distance of each other share one pin. */
const GROUP_DISTANCE_M = 400;

export interface StructurePoint {
  kind: StructureKind;
  lng: number;
  lat: number;
  /** Year of the imagery the building was mapped from, when known. */
  year?: number | null;
}

/**
 * One pin per group of nearby structures of the same kind, on the building nearest the
 * group's centre (so it never lands in an empty field), with a label ("Residential
 * Buildings") and the number of structures in it.
 */
export function groupStructures(structures: StructurePoint[]): FeatureCollection<Point> {
  const pins: Feature<Point>[] = [];
  for (const kind of ORDER) {
    const points = structures.filter((s) => s.kind === kind).map((s) => point([s.lng, s.lat]));
    if (!points.length) continue;
    const clustered = clustersDbscan(featureCollection(points), GROUP_DISTANCE_M / 1000, { minPoints: 1, units: "kilometers" });
    const groups = new Map<number, Feature<Point>[]>();
    clustered.features.forEach((f, i) => {
      const id = f.properties?.cluster ?? -1 - i; // a lone point is its own group
      groups.set(id, [...(groups.get(id) ?? []), f as Feature<Point>]);
    });
    for (const members of groups.values()) {
      const centre = centroid(featureCollection(members));
      const nearest = members.reduce((best, m) => (distance(centre, m) < distance(centre, best) ? m : best));
      const label = members.length > 1 ? KINDS[kind].many : KINDS[kind].one;
      pins.push({ type: "Feature", geometry: nearest.geometry, properties: { kind, count: members.length, label } });
    }
  }
  return { type: "FeatureCollection", features: pins };
}

type Area = Feature<Polygon | MultiPolygon>;

function areas(boundary: FeatureCollection): Area[] {
  return boundary.features.filter(
    (f): f is Area => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
}

/** Distance (m) from a point to the nearest edge of the boundary. */
function distanceToEdge(at: Feature<Point>, boundary: Area[]): number {
  let best = Infinity;
  for (const area of boundary) {
    const lines = polygonToLine(area);
    const parts: Feature<LineString>[] = [];
    const add = (g: Feature) => {
      if (g.geometry.type === "LineString") parts.push(g as Feature<LineString>);
      else if (g.geometry.type === "MultiLineString") g.geometry.coordinates.forEach((c) => parts.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: c } }));
    };
    if (lines.type === "FeatureCollection") lines.features.forEach(add);
    else add(lines);
    for (const line of parts) best = Math.min(best, pointToLineDistance(at, line, { units: "meters" }));
  }
  return best;
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const compass = (degrees: number) => COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** Structures this close to the boundary are described as adjoining it. */
const ADJOINING_M = 100;

export const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** Where a pin lies relative to the site: within it, or which way off it and whether it adjoins it. */
export function placeOf(pin: Feature<Point>, boundary: FeatureCollection): { inside: boolean; adjoining: boolean; direction: string; edgeM: number } {
  const site = areas(boundary);
  const direction = compass(bearing(centroid(boundary), pin));
  if (site.some((a) => booleanPointInPolygon(pin, a))) return { inside: true, adjoining: false, direction, edgeM: 0 };
  const edgeM = distanceToEdge(pin, site);
  return { inside: false, adjoining: edgeM <= ADJOINING_M, direction, edgeM };
}

/** Notes print up to this many characters. */
const NOTE_MAX = 400;

/**
 * The B5 note, e.g. "No buildings are mapped within the site. There is an electrical
 * substation adjoining the south-west boundary. Nearby are commercial buildings to the west
 * and residences to the south and north-west. County Rd 3106 borders the site."
 * Only pins within ``withinM`` of the site count. Directions are listed by how many
 * buildings lie that way, and trimmed so the note fits the page.
 */
export function structuresNote(
  pins: FeatureCollection<Point>,
  boundary: FeatureCollection | null,
  roads: string[],
  years: number[],
  withinM: number
): string {
  if (!boundary || !areas(boundary).length) return "";
  type Entry = { count: number; adjoining: Map<string, number>; away: Map<string, number> };
  const inside = new Map<StructureKind, number>();
  const outside = new Map<StructureKind, Entry>();
  for (const pin of pins.features) {
    const kind = pin.properties?.kind as StructureKind;
    const count = Number(pin.properties?.count ?? 1);
    const place = placeOf(pin, boundary);
    if (place.inside) {
      inside.set(kind, (inside.get(kind) ?? 0) + count);
      continue;
    }
    if (place.edgeM > withinM) continue;
    const entry = outside.get(kind) ?? { count: 0, adjoining: new Map(), away: new Map() };
    entry.count += count;
    const bucket = place.adjoining ? entry.adjoining : entry.away;
    bucket.set(place.direction, (bucket.get(place.direction) ?? 0) + count);
    outside.set(kind, entry);
  }
  const byCount = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);

  const compose = (maxDirections: number, kinds: StructureKind[]) => {
    const sentences: string[] = [];
    const insideBuildings = [...inside.entries()].filter(([k]) => k !== "substation");
    if (!insideBuildings.length) sentences.push("No buildings are mapped within the site.");
    else {
      // "7 agricultural buildings are mapped within the site."
      const total = insideBuildings.reduce((n, [, c]) => n + c, 0);
      const counted = ORDER.filter((k) => inside.has(k) && k !== "substation").map((k) => {
        const n = inside.get(k)!;
        return n > 1 ? `${n} ${KINDS[k].nounN}` : KINDS[k].noun1;
      });
      sentences.push(`${and(counted).replace(/^an? /, "One ")} ${total > 1 ? "are" : "is"} mapped within the site.`.replace(/^./, (c) => c.toUpperCase()));
    }
    if (inside.has("substation")) sentences.push("There is an electrical substation within the site.");
    const describe = (k: StructureKind) => {
      const entry = outside.get(k)!;
      const adjoining = byCount(entry.adjoining).slice(0, maxDirections);
      const away = byCount(entry.away).slice(0, maxDirections);
      const parts: string[] = [];
      if (adjoining.length) parts.push(`adjoining the ${and(adjoining)} boundar${adjoining.length > 1 ? "ies" : "y"}`);
      if (away.length) parts.push(`to the ${and(away)}`);
      return `${entry.count > 1 ? KINDS[k].nounN : KINDS[k].noun1} ${parts.join(" and ")}`;
    };
    const substations = outside.get("substation");
    if (substations) sentences.push(`There ${substations.count > 1 ? "are" : "is"} ${describe("substation")}.`);
    const nearbyKinds = kinds.filter((k) => k !== "substation" && outside.has(k));
    const buildings = nearbyKinds.map(describe);
    const single = nearbyKinds.length === 1 && outside.get(nearbyKinds[0])!.count === 1;
    if (buildings.length) sentences.push(`Nearby ${single ? "is" : "are"} ${buildings.join("; ")}.`);
    else sentences.push(insideBuildings.length ? "No other buildings are mapped nearby." : "No buildings are mapped nearby.");
    if (roads.length) sentences.push(`${and(roads)} border${roads.length > 1 ? "" : "s"} the site.`);
    const known = years.filter((y) => y > 1990);
    if (known.length) {
      const lo = Math.min(...known);
      const hi = Math.max(...known);
      sentences.push(`Mapped from ${lo === hi ? lo : `${lo}–${hi}`} imagery; verify against current imagery.`);
    }
    return sentences.join(" ");
  };

  // Shorten until it fits: fewer directions per kind, then leave out minor kinds.
  const minor: StructureKind[] = ["other", "public", "industrial"];
  const attempts: [number, StructureKind[]][] = [
    [3, ORDER],
    [2, ORDER],
    [1, ORDER],
    [1, ORDER.filter((k) => !minor.includes(k))],
  ];
  let note = "";
  for (const [maxDirections, kinds] of attempts) {
    note = compose(maxDirections, kinds);
    if (note.length <= NOTE_MAX) return note;
  }
  return clipSentences(note, NOTE_MAX);
}

/** Points along the boundary's edge, for asking which roads run beside it. */
export function edgeSamples(boundary: FeatureCollection, spacingM = 250, max = 16): [number, number][] {
  const out: [number, number][] = [];
  for (const area of areas(boundary)) {
    const polys = area.geometry.type === "Polygon" ? [area.geometry.coordinates] : area.geometry.coordinates;
    for (const poly of polys) {
      const ring = poly[0];
      let walked = 0;
      let next = 0;
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1] as [number, number];
        const b = ring[i] as [number, number];
        const len = distance(a, b, { units: "meters" });
        while (len > 0 && next <= walked + len) {
          const t = (next - walked) / len;
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          next += spacingM;
        }
        walked += len;
      }
    }
  }
  if (out.length <= max) return out;
  const step = out.length / max;
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * step)]);
}
