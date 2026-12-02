/**
 * The C6 note ("Review of Visible Structures, Disturbances & Potentially Contaminating
 * Activities"): what that could signal contamination is mapped within the site, and what
 * lies at its edge, e.g. "No well, substation or industrial site is mapped within the site.
 * An electrical substation adjoins the south-west boundary, and commercial buildings lie
 * to the west."
 *
 * Built from the figure's own layers: the labelled structure pins (FEMA USA Structures and
 * substations, see structures.ts) and the O&G wells.
 */
import { point } from "@turf/turf";
import type { Feature, FeatureCollection, Point } from "geojson";
import { and, placeOf, type StructureKind } from "./structures";
import { clipSentences } from "./noteText";

/** Structures within this distance of the boundary are described as at its edge. */
const NEAR_M = 400;
const NOTE_MAX = 400;

const NOUN: Record<StructureKind, [string, string]> = {
  substation: ["an electrical substation", "electrical substations"],
  industrial: ["an industrial building", "industrial buildings"],
  commercial: ["a commercial building", "commercial buildings"],
  public: ["a public building", "public buildings"],
  residential: ["a residence", "residences"],
  agricultural: ["an agricultural building", "agricultural buildings"],
  other: ["an unclassified structure", "unclassified structures"],
};
/** Order of concern: the activities most likely to matter for contamination first. */
const CONCERN: StructureKind[] = ["substation", "industrial", "commercial", "public", "agricultural", "residential", "other"];
const SIGNALS: StructureKind[] = ["substation", "industrial", "commercial"];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function siteReviewNote(
  boundary: FeatureCollection | null,
  pins: FeatureCollection | null,
  wells: FeatureCollection | null,
  wellsWithinM: number
): string {
  if (!boundary?.features.length) return "";
  type Item = { kind: StructureKind; count: number; inside: boolean; adjoining: boolean; direction: string; edgeM: number };
  const items: Item[] = [];
  for (const pin of pins?.features ?? []) {
    if (pin.geometry?.type !== "Point") continue;
    const place = placeOf(pin as Feature<Point>, boundary);
    if (!place.inside && place.edgeM > NEAR_M) continue;
    items.push({ kind: pin.properties?.kind as StructureKind, count: Number(pin.properties?.count ?? 1), ...place });
  }
  const wellPlaces = (wells?.features ?? [])
    .filter((f) => f.geometry?.type === "Point")
    .map((f) => placeOf(point((f.geometry as Point).coordinates), boundary));
  const wellsInside = wellPlaces.filter((p) => p.inside).length;
  const wellsNear = wellPlaces.filter((p) => !p.inside && p.edgeM <= wellsWithinM).sort((a, b) => a.edgeM - b.edgeM);

  const compose = (maxEdge: number) => {
    const sentences: string[] = [];
    // Within the site: wells and the activities that can signal contamination.
    const inside = items.filter((i) => i.inside);
    const signals = CONCERN.filter((k) => SIGNALS.includes(k) && inside.some((i) => i.kind === k));
    const parts: string[] = [];
    if (wellsInside) parts.push(wellsInside > 1 ? `${wellsInside} O&G well records` : "an O&G well record");
    for (const k of signals) {
      const n = inside.filter((i) => i.kind === k).reduce((t, i) => t + i.count, 0);
      parts.push(n > 1 ? `${n} ${NOUN[k][1]}` : NOUN[k][0]);
    }
    if (parts.length) sentences.push(`${capital(and(parts))} ${parts.length > 1 || /^\d/.test(parts[0]) ? "are" : "is"} mapped within the site.`);
    else sentences.push("No well, substation or industrial site is mapped within the site.");
    // Other buildings within the site, by kind: "9 agricultural buildings are also mapped within it."
    const others = CONCERN.filter((k) => !SIGNALS.includes(k) && inside.some((i) => i.kind === k)).map((k) => {
      const n = inside.filter((i) => i.kind === k).reduce((t, i) => t + i.count, 0);
      return { n, text: n > 1 ? `${n} ${NOUN[k][1]}` : NOUN[k][0] };
    });
    if (others.length) {
      const many = others.length > 1 || others[0].n > 1;
      sentences.push(`${capital(and(others.map((o) => o.text)))} ${many ? "are" : "is"} also mapped within it.`);
    }

    // At the edge: each kind once, at its nearest place, and kinds at the same place together
    // ("An electrical substation and commercial buildings adjoin the south-west boundary").
    const places = new Map<string, { nouns: string[]; plural: boolean; adjoining: boolean; direction: string }>();
    for (const k of CONCERN) {
      const near = items.filter((i) => !i.inside && i.kind === k).sort((a, b) => a.edgeM - b.edgeM);
      if (!near.length) continue;
      const n = near.reduce((t, i) => t + i.count, 0);
      const first = near[0];
      const key = `${first.adjoining}|${first.direction}`;
      const place = places.get(key) ?? { nouns: [], plural: false, adjoining: first.adjoining, direction: first.direction };
      place.nouns.push(n > 1 ? NOUN[k][1] : NOUN[k][0]);
      place.plural ||= n > 1 || place.nouns.length > 1;
      places.set(key, place);
    }
    const edge = [...places.values()].map((p) =>
      p.adjoining
        ? `${and(p.nouns)} ${p.plural ? "adjoin" : "adjoins"} the ${p.direction} boundary`
        : `${and(p.nouns)} ${p.plural ? "lie" : "lies"} to the ${p.direction}`
    );
    if (edge.length) {
      const shown = edge.slice(0, maxEdge);
      sentences.push(`${capital(shown.join("; "))}.`);
    }

    // Wells near the site.
    if (wellsNear.length) {
      const nearest = wellsNear[0];
      sentences.push(
        `${wellsNear.length > 1 ? `${wellsNear.length} O&G well records lie` : "An O&G well record lies"} within ${(wellsWithinM / 1609.344).toFixed(1)} mi; the nearest is about ${(nearest.edgeM / 1609.344).toFixed(1)} mi ${nearest.direction}.`
      );
    } else if (!wellsInside && wells) {
      sentences.push(`No O&G well records are mapped within ${(wellsWithinM / 1609.344).toFixed(1)} mi.`);
    }
    return sentences.join(" ");
  };

  let note = "";
  for (const maxEdge of [5, 4, 3, 2, 1]) {
    note = compose(maxEdge);
    if (note.length <= NOTE_MAX) return note;
  }
  return clipSentences(note, NOTE_MAX);
}

/** Pixels the woodland layer shows (NLCD forest and woody wetland classes) as solid green. */
export const WOODLAND_COLOR = "#228B22";
