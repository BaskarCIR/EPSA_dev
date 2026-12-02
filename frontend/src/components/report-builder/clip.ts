/**
 * Cutting area features to the map's frame.
 *
 * turf's bboxClip can leave empty polygons (``[]``) or rings of fewer than four positions in a
 * MultiPolygon when a part lies outside the box. Mapbox drops the whole source on such
 * geometry, so the layer draws nothing while its legend still lists the classes.
 */
import { bboxClip } from "@turf/turf";
import type { Feature, MultiPolygon, Polygon, Position } from "geojson";

type Box = [number, number, number, number];

const validRings = (rings: Position[][]): Position[][] => {
  const kept = rings.filter((r) => r.length >= 4);
  // An outer ring is needed; holes without it are meaningless.
  return rings.length && rings[0].length >= 4 ? kept : [];
};

/** The part of ``f`` within ``box`` with empty parts removed, or null when nothing is left. */
export function clipToBox(f: Feature, box: Box): Feature<Polygon | MultiPolygon> | null {
  if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") return null;
  let clipped: Feature<Polygon | MultiPolygon>;
  try {
    clipped = bboxClip(f as Feature<Polygon | MultiPolygon>, box) as Feature<Polygon | MultiPolygon>;
  } catch {
    return null; // a geometry turf cannot clip
  }
  const g = clipped.geometry;
  const polygons = (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map(validRings).filter((p) => p.length);
  if (!polygons.length) return null;
  const geometry: Polygon | MultiPolygon = polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0] } : { type: "MultiPolygon", coordinates: polygons };
  return { ...clipped, geometry };
}
