/**
 * Potential surface-water and wetland constraints (E6): the site's HUC-12 (USGS WBD), NHD
 * flowlines (the existing ``hydrography`` layer) and NWI riverine features. This module writes
 * the note, e.g. "NHD flowlines show drainage across the site toward Cobb Creek. NWI riverine
 * features (R4SBA) cover 1.56 ac within the site. The site lies within the Cobb Creek HUC-12
 * (120602020506)."
 */
import { booleanPointInPolygon } from "@turf/turf";
import type { Feature, FeatureCollection, Position } from "geojson";
import { hydrography, type Hydrography } from "./hydrography";
import { acres, and, densify, distanceToSite, directionFrom, fitNote, MILE_M, miles, siteAreas, type Bbox } from "./surfaceWater";
import { watersheds, type SiteHuc } from "./watershed";
import { wetlands, type WetlandType } from "./wetlands";

const lines = (f: Feature): Position[][] =>
  f.geometry?.type === "LineString" ? [f.geometry.coordinates] : f.geometry?.type === "MultiLineString" ? f.geometry.coordinates : [];
const nameOf = (f: Feature) => {
  const p = (f.properties ?? {}) as Record<string, unknown>;
  const n = String(p.gnis_name ?? p.GNIS_NAME ?? p.name ?? "").trim();
  return n && n !== "null" ? n : "";
};

/** Follows NHD flowlines (drawn with the flow) downstream to the first named one. */
export function downstreamNamer(network: Feature[]): (f: Feature) => string {
  const key = (p: Position) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
  const startAt = new Map<string, Feature[]>();
  for (const f of network) for (const l of lines(f)) if (l.length) startAt.set(key(l[0]), [...(startAt.get(key(l[0])) ?? []), f]);
  return (f) => {
    const seen = new Set<Feature>([f]);
    let ends = lines(f).map((l) => l[l.length - 1]).filter(Boolean);
    for (let step = 0; step < 200 && ends.length; step++) {
      const next = ends.flatMap((p) => startAt.get(key(p)) ?? []).filter((g) => !seen.has(g));
      const hit = next.find(nameOf);
      if (hit) return nameOf(hit);
      next.forEach((g) => seen.add(g));
      ends = next.flatMap((g) => lines(g).map((l) => l[l.length - 1]).filter(Boolean));
    }
    return "";
  };
}

export interface ConstraintsInput {
  hydro: Pick<Hydrography, "network">;
  riverine: WetlandType | undefined;
  huc: SiteHuc[];
}

/** The E6 note (pure). */
export function constraintsNote(input: ConstraintsInput, boundary: FeatureCollection): string {
  const site = siteAreas(boundary);
  if (!site.length) return "";
  const inside = (p: Position) => site.some((s) => booleanPointInPolygon(p, s));
  const sentences: { text: string; rank: number }[] = [];
  const crossing = input.hydro.network.filter((f) => lines(f).flatMap((l) => densify(l)).filter(inside).length >= 3);
  if (crossing.length) {
    const downstream = downstreamNamer(input.hydro.network);
    const targets = new Set<string>();
    for (const f of crossing) {
      const name = nameOf(f) || downstream(f);
      if (name) targets.add(name);
    }
    sentences.push({
      text: targets.size ? `NHD flowlines show drainage across the site toward ${and([...targets].slice(0, 3))}.` : "NHD flowlines cross the site.",
      rank: 0,
    });
  } else {
    let best: { metres: number; at: Position; name: string } | null = null;
    for (const f of input.hydro.network) {
      const d = distanceToSite(f, site);
      if (!best || d.metres < best.metres) best = { ...d, name: nameOf(f) };
    }
    sentences.push({
      text:
        best && best.metres <= MILE_M
          ? `No NHD flowlines cross the site; the nearest${best.name ? `, ${best.name},` : ""} lies ${miles(best.metres)} ${directionFrom(boundary, best.at)}.`
          : "No NHD flowlines are mapped within 1 mi of the site.",
      rank: 0,
    });
  }
  const r = input.riverine;
  sentences.push({
    text: r ? `NWI riverine features (${r.codes.slice(0, 3).join(", ")}) cover ${acres(r.sqm)} within the site.` : "No NWI riverine features are mapped within the site.",
    rank: 1,
  });
  if (input.huc.length === 1) sentences.push({ text: `The site lies within the ${input.huc[0].name} HUC-12 (${input.huc[0].huc}).`, rank: 2 });
  else if (input.huc.length > 1) sentences.push({ text: `The site straddles the ${and(input.huc.map((u) => `${u.name} (${u.huc})`))} HUC-12s.`, rank: 2 });
  return fitNote(sentences);
}

/** Loads what the E6 note needs (all cached and shared with the layers that draw them). */
export async function waterConstraintsNote(boundary: FeatureCollection, hydroBbox: Bbox, view: Bbox): Promise<string> {
  const [hydro, riverine, sheds] = await Promise.all([
    hydrography(hydroBbox),
    wetlands(view, boundary, ["Riverine"]).catch(() => null),
    watersheds(view, boundary).catch(() => null),
  ]);
  return constraintsNote({ hydro, riverine: riverine?.within[0], huc: sheds?.atSite ?? [] }, boundary);
}
