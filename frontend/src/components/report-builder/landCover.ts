/**
 * Land cover from ReportAll's ``land_cover`` (USGS NLCD acres per class) on the
 * project's parcels, turned into a short site description for B1.
 *
 * Same grouping as the backend's adjoining-parcel summary (adjoining_parcels.py),
 * so A5 and B1 describe land in the same words.
 */

const COVER_GROUPS: [prefix: string, group: string][] = [
  ["cultivated crops", "cropland"],
  ["pasture", "pasture/hay"],
  ["grassland", "grassland"],
  ["deciduous forest", "forest"],
  ["evergreen forest", "forest"],
  ["mixed forest", "forest"],
  ["shrub", "shrubland"],
  ["woody wetlands", "wetlands"],
  ["emergent herbaceous wetlands", "wetlands"],
  ["open water", "open water"],
  ["perennial ice", "ice/snow"],
  ["barren", "barren land"],
  ["developed", "developed land"],
];

export function coverGroup(nlcdClass: string): string {
  const name = nlcdClass.trim().toLowerCase();
  return COVER_GROUPS.find(([prefix]) => name.startsWith(prefix))?.[1] ?? name;
}

/** ReportAll's land_cover: an object of class -> acres, or the same as a JSON string. */
export function parseLandCover(value: unknown): Record<string, number> {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [name, acres] of Object.entries(raw as Record<string, unknown>)) {
    const n = typeof acres === "number" ? acres : Number.parseFloat(String(acres));
    if (Number.isFinite(n) && n > 0) out[name] = n;
  }
  return out;
}

/** Grouped land cover over several parcels: [group, percent], largest first, 1% and up. */
export function landCoverShares(parcels: Array<Record<string, unknown>>): [string, number][] {
  const totals = new Map<string, number>();
  for (const p of parcels) {
    for (const [name, acres] of Object.entries(parseLandCover(p.land_cover))) {
      const group = coverGroup(name);
      totals.set(group, (totals.get(group) ?? 0) + acres);
    }
  }
  const whole = [...totals.values()].reduce((a, b) => a + b, 0);
  if (whole <= 0) return [];
  return [...totals.entries()]
    .map(([group, acres]): [string, number] => [group, Math.round((100 * acres) / whole)])
    .filter(([, pct]) => pct >= 1)
    .sort((a, b) => b[1] - a[1]);
}

const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/**
 * One sentence on what covers the site, e.g. "The site is mainly grassland and
 * cropland, with some forest." Main covers: each at least 20% (two at most, else
 * the largest); "with some …": the rest at 5% or more. Empty without land cover.
 */
export function siteDescription(parcels: Array<Record<string, unknown>>): string {
  const shares = landCoverShares(parcels);
  if (!shares.length) return "";
  let main = shares.filter(([, pct]) => pct >= 20).slice(0, 2).map(([g]) => g);
  if (!main.length) main = [shares[0][0]];
  const some = shares.filter(([g, pct]) => !main.includes(g) && pct >= 5).map(([g]) => g);
  return `The site is mainly ${and(main)}${some.length ? `, with some ${and(some)}` : ""}.`;
}

/**
 * One sentence on the land cover shown on a map, from the share of each NLCD class in view
 * (by class label), e.g. "Land cover in the map area (USGS NLCD 2025) is mainly cropland and
 * grassland, with some developed land and forest." Empty when nothing is known.
 */
export function mapLandCoverText(sharesByLabel: Map<string, number>): string {
  const totals = new Map<string, number>();
  for (const [label, share] of sharesByLabel) {
    const group = coverGroup(label);
    totals.set(group, (totals.get(group) ?? 0) + share);
  }
  const whole = [...totals.values()].reduce((a, b) => a + b, 0);
  if (whole <= 0) return "";
  const shares = [...totals.entries()]
    .map(([group, v]): [string, number] => [group, Math.round((100 * v) / whole)])
    .sort((a, b) => b[1] - a[1]);
  let main = shares.filter(([, pct]) => pct >= 20).slice(0, 2).map(([g]) => g);
  if (!main.length) main = [shares[0][0]];
  const some = shares.filter(([g, pct]) => !main.includes(g) && pct >= 5).map(([g]) => g);
  return `Land cover in the map area (USGS NLCD 2025) is mainly ${and(main)}${some.length ? `, with some ${and(some)}` : ""}.`;
}

/** The full breakdown, e.g. "grassland 46%, cropland 38%, forest 11%". */
export function landCoverText(parcels: Array<Record<string, unknown>>): string {
  return landCoverShares(parcels)
    .map(([group, pct]) => `${group} ${pct}%`)
    .join(", ");
}
