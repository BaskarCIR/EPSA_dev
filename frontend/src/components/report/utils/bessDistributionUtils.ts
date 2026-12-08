import type { Feature, FeatureCollection } from 'geojson';

export type BessDistributionCategory = 'charging' | 'discharging';

/** Electrical API chunk may omit GeoJSON `type` / full Feature shape. */
export type BessDistribution1MiLike =
  | FeatureCollection
  | { features?: Array<Record<string, unknown>> };

export function normalizeBessDistributionFc(
  fc?: BessDistribution1MiLike,
): FeatureCollection | undefined {
  if (!fc) return undefined;
  if ('type' in fc && fc.type === 'FeatureCollection') {
    return fc;
  }
  if ('features' in fc && Array.isArray(fc.features)) {
    return { type: 'FeatureCollection', features: fc.features as Feature[] };
  }
  return undefined;
}

export const BESS_DISTRIBUTION_TAB_IDS = {
  charging: 'distribution-bess-charging',
  discharging: 'distribution-bess-discharging',
} as const;

export const BESS_DISTRIBUTION_LEGEND_IDS = {
  charging: 'electrical-distribution-bess-charging',
  discharging: 'electrical-distribution-bess-discharging',
} as const;

export const BESS_DISTRIBUTION_LINE_COLORS = {
  charging: '#16A34A',
  discharging: '#DC2626',
} as const;

/** Resolve charging vs discharging from flattened properties or legacy raw fields. */
export function bessFeatureCategory(props: Record<string, unknown> | null | undefined): string {
  if (!props) return '';
  const direct =
    props.category ?? props.Category ?? props.CATEGORY ?? props.bess_category;
  if (direct != null && String(direct).trim() !== '') {
    const lower = String(direct).toLowerCase();
    if (lower.includes('discharg')) return 'discharging';
    if (lower.includes('charg')) return 'charging';
    return lower;
  }
  const sub = String(props.sub_category ?? props.subCategory ?? '').toLowerCase();
  if (sub.includes('discharg')) return 'discharging';
  if (sub.includes('charg')) return 'charging';
  return '';
}

export function filterBessDistributionByCategory(
  fc: BessDistribution1MiLike | undefined,
  category: BessDistributionCategory,
): FeatureCollection {
  const normalized = normalizeBessDistributionFc(fc);
  const want = category.toLowerCase();
  const features = (normalized?.features ?? []).filter((f) => {
    const props = f.properties as Record<string, unknown> | null;
    return bessFeatureCategory(props) === want;
  });
  return { type: 'FeatureCollection', features };
}

export function countBessDistributionByCategory(
  fc: BessDistribution1MiLike | undefined,
  category: BessDistributionCategory,
): number {
  return filterBessDistributionByCategory(fc, category).features.length;
}

/** Legacy single-tab screenshot key (older reports). */
export function legacyBessDistributionScreenshotKey(): string {
  return 'distribution-bess';
}

export function bessScreenshotForTab(
  screenshots: Record<string, string>,
  tabId: string,
  category: BessDistributionCategory,
): string | undefined {
  return (
    screenshots[tabId] ||
    (category === 'charging' ? screenshots[legacyBessDistributionScreenshotKey()] : undefined)
  );
}