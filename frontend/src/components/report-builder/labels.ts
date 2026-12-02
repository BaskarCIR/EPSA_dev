/**
 * One label per place across a figure's pin layers.
 *
 * The same facility can come from two databases (e.g. RCRAInfo and ECHO in H3), each pinning
 * and labelling it, so its name is printed twice side by side. The pins stay (each shows its
 * database's class); only the repeated label is cleared.
 */
import { distance } from "@turf/turf";
import type { FeatureCollection, Point } from "geojson";

/** Labels with the same name closer than this are one place. */
export const SAME_PLACE_M = 150;

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * The collections with repeated point labels cleared: a label is kept on its first occurrence
 * (in the order given) and blanked where the same name recurs within ``SAME_PLACE_M``.
 * Returns new collections only where something changed; the inputs are never modified.
 */
export function dropRepeatedLabels<T extends FeatureCollection | null | undefined>(collections: T[]): T[] {
  const seen: { key: string; at: number[] }[] = [];
  return collections.map((fc) => {
    if (!fc) return fc;
    let changed = false;
    const features = fc.features.map((f) => {
      const label = (f.properties as Record<string, unknown> | null)?.label;
      if (f.geometry?.type !== "Point" || typeof label !== "string" || !label.trim()) return f;
      const at = (f.geometry as Point).coordinates;
      const k = key(label);
      if (seen.some((s) => s.key === k && distance(s.at, at, { units: "meters" }) < SAME_PLACE_M)) {
        changed = true;
        return { ...f, properties: { ...f.properties, label: "" } };
      }
      seen.push({ key: k, at });
      return f;
    });
    return (changed ? { ...fc, features } : fc) as T;
  });
}
