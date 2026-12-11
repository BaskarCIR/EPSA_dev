import type { Feature } from 'geojson';

/**
 * Max features on distribution maps and in section screenshots (Option A).
 * Backend: screenshot_section_config.ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT — keep in sync.
 */
export const ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT = 100;

export function distanceFromEdgeFromProps(
  props: Record<string, unknown> | null | undefined,
): number {
  if (!props) return Number.POSITIVE_INFINITY;
  const d = props.distance_from_edge;
  if (typeof d === 'number' && !Number.isNaN(d)) return d;
  if (typeof d === 'string' && d.trim() !== '') {
    const n = Number(d);
    return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n;
  }
  return Number.POSITIVE_INFINITY;
}

export function sortFeaturesByDistanceFromEdge<T extends Feature>(features: T[]): T[] {
  return [...features].sort(
    (a, b) =>
      distanceFromEdgeFromProps(a.properties as Record<string, unknown> | null) -
      distanceFromEdgeFromProps(b.properties as Record<string, unknown> | null),
  );
}

export function limitFeaturesForDisplay<T extends Feature>(
  features: T[],
  limit: number = ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT,
): { totalCount: number; displayFeatures: T[]; isTruncated: boolean } {
  const sorted = sortFeaturesByDistanceFromEdge(features);
  const totalCount = sorted.length;
  const displayFeatures = sorted.slice(0, limit);
  return {
    totalCount,
    displayFeatures,
    isTruncated: totalCount > limit,
  };
}

export function tableTruncationNote(totalCount: number, limit: number = ELECTRICAL_DISTRIBUTION_DISPLAY_LIMIT): string | null {
  if (totalCount <= limit) return null;
  return `Showing the ${limit} segments nearest to the project site (${totalCount.toLocaleString()} identified within 1 mile).`;
}