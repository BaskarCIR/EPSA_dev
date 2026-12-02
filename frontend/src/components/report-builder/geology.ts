/**
 * Geologic map units around a site (D1 "Regional Geology Map", D2 "Surface Geology Map").
 *
 * From the USGS State Geologic Map Compilation (SGMC), which joins each state's digital
 * geologic map (Texas: the Geologic Map Database of Texas, USGS DS 170, from the Geologic
 * Atlas of Texas) and allows browser access. Each unit has a name, map label ("Kau"), age
 * and rock types, so the legend names the units in view and the notes say which unit the
 * site lies on and what it is made of.
 */
import { area, bboxClip, booleanIntersects, intersect, featureCollection } from "@turf/turf";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";

export const GEOLOGY_SERVICE =
  "https://services2.arcgis.com/FiaPA4ga0iQKduv3/ArcGIS/rest/services/State_Geologic_Map_Compilation_%e2%80%93_Geology/FeatureServer/0";

export interface GeologyUnit {
  name: string;
  label: string;
  age: string;
  /** "marlstone and chalk, with some claystone" */
  rocks: string;
  generalized: string;
  reference: string;
  color: string;
}

const blank = (v: unknown) => typeof v !== "string" || !v.trim();
const words = (v: unknown) => (blank(v) ? "" : String(v).trim().toLowerCase());

/** "Late Cretaceous" from "Phanerozoic - Mesozoic - Cretaceous - Late-Cretaceous". */
export function ageName(value: unknown): string {
  if (blank(value)) return "";
  const parts = String(value).split(" - ");
  return parts[parts.length - 1].replace(/-/g, " ").trim();
}

/** The unit's age, oldest to youngest when they differ ("Early to Late Cretaceous"). */
export function unitAge(props: Record<string, unknown>): string {
  const max = ageName(props.AGE_MAX);
  const min = ageName(props.AGE_MIN);
  if (!max || max === min) return min || max;
  if (!min) return max;
  const [a, b] = [max.split(" "), min.split(" ")];
  // "Early Cretaceous" to "Late Cretaceous" -> "Early to Late Cretaceous"
  if (a.length === 2 && b.length === 2 && a[1] === b[1]) return `${a[0]} to ${b[0]} ${a[1]}`;
  return `${max} to ${min}`;
}

/** "marlstone and chalk, with some claystone" from the major and minor rock types. */
export function unitRocks(props: Record<string, unknown>): string {
  const major = ["MAJOR1", "MAJOR2", "MAJOR3"].map((k) => words(props[k])).filter(Boolean);
  const minor = ["MINOR1", "MINOR2", "MINOR3"].map((k) => words(props[k])).filter(Boolean);
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0] ?? "");
  if (!major.length) return list(minor);
  return minor.length ? `${list(major)}, with some ${list(minor)}` : list(major);
}

/** Base colours by kind of rock (USGS "generalized lithology"), varied per unit. */
const BASE: [RegExp, [number, number, number]][] = [
  [/carbonate/i, [85, 170, 255]],
  [/clastic|sedimentary/i, [230, 200, 120]],
  [/unconsolidated/i, [255, 240, 160]],
  [/plutonic|intrusive/i, [235, 120, 120]],
  [/volcanic/i, [240, 150, 200]],
  [/metamorphic/i, [170, 140, 210]],
  [/water/i, [150, 200, 240]],
];

function unitColor(generalized: string, index: number): string {
  const base = BASE.find(([re]) => re.test(generalized))?.[1] ?? [190, 190, 190];
  // Neighbouring units of the same kind get lighter / darker shades.
  const shift = [0, -35, 30, -60, 50, -15, 15][index % 7];
  const hex = base.map((c) => Math.max(0, Math.min(255, c + shift)).toString(16).padStart(2, "0")).join("");
  return `#${hex.toUpperCase()}`;
}

/** Units of a collection, with a colour each, in order of area within ``bbox``. */
export function geologyUnits(collection: FeatureCollection, bbox: [number, number, number, number]): GeologyUnit[] {
  const byName = new Map<string, { props: Record<string, unknown>; area: number }>();
  for (const f of collection.features) {
    if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") continue;
    const props = (f.properties ?? {}) as Record<string, unknown>;
    const name = String(props.UNIT_NAME ?? props.ORIG_LABEL ?? "Unnamed unit").trim();
    let a = 0;
    try {
      a = area(bboxClip(f as Feature<Polygon | MultiPolygon>, bbox));
    } catch {
      a = 0;
    }
    const seen = byName.get(name);
    if (seen) seen.area += a;
    else byName.set(name, { props, area: a });
  }
  const perKind = new Map<string, number>();
  return [...byName.entries()]
    .filter(([, v]) => v.area > 0)
    .sort((a, b) => b[1].area - a[1].area)
    .map(([name, { props }]) => {
      const generalized = String(props.GENERALIZE ?? "");
      const kind = BASE.find(([re]) => re.test(generalized))?.[0].source ?? "other";
      const n = perKind.get(kind) ?? 0;
      perKind.set(kind, n + 1);
      return {
        name,
        label: String(props.ORIG_LABEL ?? "").trim(),
        age: unitAge(props),
        rocks: unitRocks(props),
        generalized,
        reference: String(props.REFERENCE ?? "").trim(),
        color: unitColor(generalized, n),
      };
    });
}

/** The collection with each feature's unit colour as a "color" property (for the map style). */
export function colourGeology(collection: FeatureCollection, units: GeologyUnit[]): FeatureCollection {
  const colors = new Map(units.map((u) => [u.name, u.color]));
  return {
    type: "FeatureCollection",
    features: collection.features.map((f) => ({
      ...f,
      properties: { ...f.properties, color: colors.get(String(f.properties?.UNIT_NAME ?? "").trim()) ?? "#BEBEBE" },
    })),
  };
}

/** Legend rows: "Austin Chalk (Late Cretaceous)" for the units in view (most area first). */
export function geologyLegend(units: GeologyUnit[], max = 12): LegendItem[] {
  return units.slice(0, max).map((u) => ({
    label: `${u.name}${u.age ? ` (${u.age})` : ""}`.slice(0, 80),
    kind: "fill",
    color: "#555555",
    fill: u.color,
  }));
}

/** Share (0–1) of the site each unit covers, most first. */
export function siteUnits(collection: FeatureCollection, boundary: FeatureCollection): [string, number][] {
  const site = boundary.features.filter(
    (f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
  const siteArea = site.reduce((t, f) => t + area(f), 0);
  if (!siteArea) return [];
  const shares = new Map<string, number>();
  for (const f of collection.features) {
    if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") continue;
    const name = String(f.properties?.UNIT_NAME ?? "").trim();
    for (const s of site) {
      if (!booleanIntersects(f, s)) continue;
      try {
        const part = intersect(featureCollection([f as Feature<Polygon | MultiPolygon>, s]));
        if (part) shares.set(name, (shares.get(name) ?? 0) + area(part) / siteArea);
      } catch {
        /* a geometry turf cannot intersect: skip it */
      }
    }
  }
  return [...shares.entries()].filter(([, v]) => v >= 0.01).sort((a, b) => b[1] - a[1]);
}

/**
 * The geology notes:
 * - short (D1): "The site lies within the Austin Chalk (Late Cretaceous)."
 * - detail (D2): "The entire site is mapped as Austin Chalk (Late Cretaceous): marlstone and
 *   chalk, with some claystone."
 */
export function geologyNotes(shares: [string, number][], units: GeologyUnit[]): { short: string; detail: string } {
  if (!shares.length) return { short: "", detail: "" };
  const unit = (name: string) => units.find((u) => u.name === name);
  const named = (name: string) => {
    const u = unit(name);
    return `${/formation|group|chalk|sand|clay|limestone|shale|marl|alluvium|deposits/i.test(name) ? "the " : ""}${name}${u?.age ? ` (${u.age})` : ""}`;
  };
  const [first, share] = shares[0];
  const others = shares.slice(1).filter(([, s]) => s >= 0.05);
  const pct = (s: number) => `${Math.round(s * 100)}%`;
  const short =
    share >= 0.95
      ? `The site lies within ${named(first)}.`
      : `The site lies mainly within ${named(first)} (${pct(share)})${others.length ? `, with ${others.map(([n, s]) => `${named(n)} (${pct(s)})`).join(" and ")}` : ""}.`;
  const u = unit(first);
  const what = u?.rocks ? `: ${u.rocks}` : "";
  const detail =
    share >= 0.95
      ? `The entire site is mapped as ${first}${u?.age ? ` (${u.age})` : ""}${what}.`
      : `${pct(share)} of the site is mapped as ${first}${u?.age ? ` (${u.age})` : ""}${what}.` +
        (others.length ? ` The rest is ${others.map(([n, s]) => `${n} (${pct(s)}): ${unit(n)?.rocks || "unit"}`).join("; ")}.` : "");
  return { short, detail: detail.length > 400 ? detail.slice(0, 397) + "…" : detail };
}

/** "Stoeser et al. (2005), Geologic Map Database of Texas, USGS DS 170, 1:500,000" from a full reference. */
export function shortReference(reference: string): string {
  const m = /^([A-Z][\w'’-]+),.*?(\d{4}),\s*(.+?),\s*(USGS|U\.S\. Geological Survey)\s*,?\s*(.*?)\.?$/.exec(reference.trim());
  if (!m) return reference.slice(0, 160);
  const [, author, year, title, , rest] = m;
  const scale = /scale\s*(1:[\d,]+)/i.exec(rest)?.[1];
  const series = rest.replace(/,?\s*scale\s*1:[\d,]+/i, "").trim().replace(/,$/, "");
  // "Smith, J., 2005" has two commas before the year; more means several authors.
  const multiple = (reference.split(String(year))[0].match(/,/g)?.length ?? 0) > 2;
  return `${author}${multiple ? " et al." : ""} (${year}), ${title}, USGS${series ? ` ${series}` : ""}${scale ? `, ${scale}` : ""}`;
}
