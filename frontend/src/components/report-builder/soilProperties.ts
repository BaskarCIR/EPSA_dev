/**
 * Soil properties by map unit within a site (Wetland Delineation D2–D10), as Web Soil Survey's
 * "Soil Properties and Qualities" maps: each SSURGO map unit, cut to the site boundary, rated by
 * its map-unit aggregate (hydrologic group, flooding, water table, bedrock), its farmland class,
 * or its dominant component's surface horizon (corrosivity, pH, K-factor), from USDA NRCS Soil
 * Data Access. One query per site serves every property.
 */
import type { Feature, FeatureCollection, MultiPolygon } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";
import { wktPolygons } from "./hydric";
import { boundaryWkt } from "./soils";

const SDA = "https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest";

export type SoilProperty = "mapunit" | "corrosivity" | "ph" | "hydgrp" | "kfactor" | "flooding" | "watertable" | "bedrock" | "farmland";

/**
 * Properties whose classes are values on a scale (or map units): each class on the site gets its
 * own clearly different colour, in legend order, so neighbouring values (pH 7.9 and 8.2) are
 * told apart on the map as in the CIR deck. The others keep their fixed colours (red = high).
 */
const DISTINCT = new Set<SoilProperty>(["mapunit", "ph", "kfactor", "watertable", "bedrock"]);
export const DISTINCT_COLOURS = ["#E67E22", "#27AE60", "#2E86C1", "#C0392B", "#8E44AD", "#F1C40F", "#16A085", "#E84393", "#7F8C8D", "#A3CB38", "#2C3E50", "#D35400"];

interface SoilClass {
  label: string;
  color: string;
  /** Legend order, lowest first. */
  rank: number;
}

const NOT_RATED: SoilClass = { label: "Not rated", color: "#BDBDBD", rank: 1e6 };

/** A colour between stops ([value, "#RRGGBB"], ascending), for properties with a numeric value. */
export function ramp(stops: [number, string][], value: number): string {
  if (value <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [v1, c1] = stops[i];
    if (value > v1) continue;
    const [v0, c0] = stops[i - 1];
    const t = (value - v0) / (v1 - v0);
    const channel = (c: string, k: number) => parseInt(c.slice(1 + 2 * k, 3 + 2 * k), 16);
    const mixed = [0, 1, 2].map((k) => Math.round(channel(c0, k) + t * (channel(c1, k) - channel(c0, k))));
    return `#${mixed.map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  }
  return stops[stops.length - 1][1];
}

const num = (raw: string | null) => (raw === null || raw.trim() === "" ? null : Number(raw));
const plain = (n: number) => String(Math.round(n * 100) / 100);

/** Depth classes: a null minimum depth is "more than 200 cm", as Web Soil Survey shows it. */
function depth(raw: string | null, stops: [number, string][]): SoilClass {
  const cm = num(raw);
  if (cm === null || !Number.isFinite(cm) || cm > 200) return { label: ">200 cm", color: stops[stops.length - 1][1], rank: 9999 };
  return { label: `${plain(cm)} cm`, color: ramp(stops, cm), rank: cm };
}

const CORROSIVITY: Record<string, SoilClass> = {
  high: { label: "High corrosivity", color: "#D7301F", rank: 0 },
  moderate: { label: "Moderate corrosivity", color: "#FDAE61", rank: 1 },
  low: { label: "Low corrosivity", color: "#A6D96A", rank: 2 },
};
const GROUPS: Record<string, [number, string]> = {
  D: [0, "#D7191C"], "C/D": [1, "#CAB2D6"], C: [2, "#FDAE61"], "B/D": [3, "#9E7BB5"], B: [4, "#A6D96A"], "A/D": [5, "#6A3D9A"], A: [6, "#1A9641"],
};
const FLOODING: Record<string, [number, string]> = {
  "very frequent": [0, "#A50026"], frequent: [1, "#D73027"], occasional: [2, "#FDAE61"], rare: [3, "#FEE08B"], "very rare": [4, "#D9EF8B"], none: [5, "#A6D96A"],
};

/** Per property: the noun used in its note and how a raw value becomes a legend class. */
export const SOIL_PROPERTIES: Record<SoilProperty, { name: string; noun: string; classify: (raw: string | null) => SoilClass }> = {
  mapunit: {
    name: "Soil Map Units on the Site",
    noun: "Soil map units",
    // Ordered by share of the site in ``classify``.
    classify: (raw) => (raw ? { label: `Map unit ${raw}`, color: DISTINCT_COLOURS[0], rank: 0 } : NOT_RATED),
  },
  corrosivity: {
    name: "Corrosion of Steel",
    noun: "Corrosion of steel",
    classify: (raw) => CORROSIVITY[(raw ?? "").trim().toLowerCase()] ?? NOT_RATED,
  },
  ph: {
    name: "Soil pH",
    noun: "Surface soil pH (1:1 water)",
    classify: (raw) => {
      const ph = num(raw);
      if (ph === null || !Number.isFinite(ph)) return NOT_RATED;
      const stops: [number, string][] = [[4.5, "#D7191C"], [5.5, "#FDAE61"], [6.5, "#FFFFBF"], [7.3, "#A6D96A"], [8, "#2C7BB6"], [9, "#2B3990"]];
      return { label: `pH ${plain(ph)}`, color: ramp(stops, ph), rank: ph };
    },
  },
  hydgrp: {
    name: "Hydrologic Soil Group",
    noun: "Hydrologic soil groups",
    classify: (raw) => {
      const group = (raw ?? "").trim().toUpperCase();
      const found = GROUPS[group];
      return found ? { label: `Group ${group}`, color: found[1], rank: found[0] } : NOT_RATED;
    },
  },
  kfactor: {
    name: "K-Factor (Erodibility)",
    noun: "Surface K-factor (erodibility)",
    classify: (raw) => {
      const k = num(raw);
      if (k === null || !Number.isFinite(k)) return NOT_RATED;
      const stops: [number, string][] = [[0.05, "#1A9641"], [0.2, "#A6D96A"], [0.32, "#FDAE61"], [0.5, "#D7191C"]];
      return { label: `K-factor ${plain(k)}`, color: ramp(stops, k), rank: -k };
    },
  },
  flooding: {
    name: "Flooding Frequency",
    noun: "Flooding frequency",
    classify: (raw) => {
      const value = (raw ?? "").trim();
      const found = FLOODING[value.toLowerCase()];
      if (!found) return NOT_RATED;
      return { label: found[0] === 5 ? "None" : `${value[0].toUpperCase()}${value.slice(1).toLowerCase()} flooding`, color: found[1], rank: found[0] };
    },
  },
  watertable: {
    name: "Depth to Water Table",
    noun: "Depth to water table (annual minimum)",
    classify: (raw) => depth(raw, [[0, "#08306B"], [50, "#2171B5"], [100, "#6BAED6"], [200, "#C6DBEF"], [201, "#EAF3FB"]]),
  },
  bedrock: {
    name: "Depth to Bedrock",
    noun: "Depth to bedrock",
    classify: (raw) => depth(raw, [[0, "#7F2704"], [50, "#D94801"], [100, "#FD8D3C"], [200, "#FDD0A2"], [201, "#FFF1E0"]]),
  },
  farmland: {
    name: "Farmland Classification",
    noun: "Farmland classification",
    classify: (raw) => {
      const value = (raw ?? "").trim();
      const lower = value.toLowerCase();
      if (!value) return NOT_RATED;
      if (lower === "all areas are prime farmland") return { label: "Prime farmland", color: "#1A9641", rank: 0 };
      if (lower.startsWith("prime farmland")) return { label: value.slice(0, 70), color: "#A6D96A", rank: 1 };
      if (lower.includes("statewide")) return { label: value.slice(0, 70), color: "#FEE08B", rank: 2 };
      if (lower.includes("local")) return { label: value.slice(0, 70), color: "#FDAE61", rank: 3 };
      if (lower.includes("unique")) return { label: value.slice(0, 70), color: "#F46D43", rank: 4 };
      return { label: value.slice(0, 70), color: "#BDBDBD", rank: 5 };
    },
  },
};

export const isSoilProperty = (key: unknown): key is SoilProperty => typeof key === "string" && key in SOIL_PROPERTIES;

// ------------------------------------------------------------------ query

interface UnitRow {
  symbol: string;
  name: string;
  values: Record<SoilProperty, string | null>;
  area: number;
  polygons: MultiPolygon["coordinates"];
}

const COLUMNS: SoilProperty[] = ["farmland", "hydgrp", "flooding", "watertable", "bedrock", "corrosivity", "ph", "kfactor"];
const cache = new Map<string, Promise<UnitRow[]>>();

function siteUnits(boundary: FeatureCollection): Promise<UnitRow[]> {
  const wkt = boundaryWkt(boundary);
  if (!wkt) return Promise.resolve([]);
  let found = cache.get(wkt);
  if (!found) {
    found = (async () => {
      const site = `geometry::STGeomFromText('${wkt}', 4326).MakeValid()`;
      // The dominant component (largest share), and its top horizon for pH and K-factor.
      const top = (column: string) =>
        `(SELECT TOP 1 ch.${column} FROM component c INNER JOIN chorizon ch ON ch.cokey = c.cokey ` +
        "WHERE c.mukey = mu.mukey ORDER BY c.comppct_r DESC, ch.hzdept_r)";
      const query =
        "SELECT mu.musym, mu.muname, mu.farmlndcl, ma.hydgrpdcd, ma.flodfreqdcd, ma.wtdepannmin, ma.brockdepmin, " +
        "(SELECT TOP 1 c.corsteel FROM component c WHERE c.mukey = mu.mukey ORDER BY c.comppct_r DESC) AS corsteel, " +
        `${top("ph1to1h2o_r")} AS ph, ${top("kwfact")} AS kw, ` +
        `P.mupolygongeo.STIntersection(${site}).STArea() AS a, ` +
        `P.mupolygongeo.STIntersection(${site}).Reduce(0.000002).STAsText() AS wkt ` +
        "FROM mupolygon P INNER JOIN mapunit mu ON P.mukey = mu.mukey LEFT JOIN muaggatt ma ON ma.mukey = mu.mukey " +
        `WHERE P.mupolygongeo.STIntersects(${site}) = 1`;
      const response = await fetch(SDA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, format: "JSON+COLUMNNAME" }),
      });
      if (!response.ok) throw new Error(`USDA Soil Data Access answered ${response.status}`);
      const rows = ((await response.json()) as { Table?: (string | null)[][] }).Table ?? [];
      const units: UnitRow[] = [];
      for (const row of rows.slice(1)) {
        const [symbol, name, ...rest] = row;
        const a = rest[8];
        const text = rest[9];
        const polygons = wktPolygons(text ?? "");
        const area = Number(a) || 0;
        if (!polygons.length || area <= 0) continue;
        const values = { mapunit: symbol ?? null, ...Object.fromEntries(COLUMNS.map((key, i) => [key, rest[i] ?? null])) } as Record<SoilProperty, string | null>;
        units.push({ symbol: symbol ?? "", name: name ?? "", values, area, polygons });
      }
      return units;
    })();
    found.catch(() => cache.delete(wkt));
    cache.set(wkt, found);
  }
  return found;
}

export interface SoilPropertyResult {
  /** Units cut to the site, with symbol, name, class and colour. */
  features: FeatureCollection<MultiPolygon>;
  /** Per class on the site: its share of the site (0–1) and the map units in it. */
  classes: (SoilClass & { share: number; symbols: string[] })[];
}

/** The site's map units classed by ``property``. */
export async function soilProperty(boundary: FeatureCollection, property: SoilProperty): Promise<SoilPropertyResult> {
  return classify(await siteUnits(boundary), property);
}

export function classify(units: UnitRow[], property: SoilProperty): SoilPropertyResult {
  const spec = SOIL_PROPERTIES[property];
  const features: Feature<MultiPolygon>[] = [];
  const byClass = new Map<string, SoilClass & { area: number; symbols: string[] }>();
  let total = 0;
  for (const unit of units) {
    const cls = spec.classify(unit.values[property]);
    total += unit.area;
    features.push({
      type: "Feature",
      properties: { musym: unit.symbol, muname: unit.name, class: cls.label, color: cls.color },
      geometry: { type: "MultiPolygon", coordinates: unit.polygons },
    });
    const entry = byClass.get(cls.label) ?? { ...cls, area: 0, symbols: [] };
    entry.area += unit.area;
    if (unit.symbol && !entry.symbols.includes(unit.symbol)) entry.symbols.push(unit.symbol);
    byClass.set(cls.label, entry);
  }
  const classes = [...byClass.values()]
    .map(({ area, ...c }) => ({ ...c, share: total ? area / total : 0 }))
    .sort((a, b) => a.rank - b.rank || b.share - a.share);
  if (DISTINCT.has(property)) {
    classes.forEach((c, i) => (c.color = c.label === NOT_RATED.label ? NOT_RATED.color : DISTINCT_COLOURS[i % DISTINCT_COLOURS.length]));
    const colour = new Map(classes.map((c) => [c.label, c.color]));
    for (const f of features) f.properties!.color = colour.get(String(f.properties!.class)) ?? NOT_RATED.color;
  }
  return { features: { type: "FeatureCollection", features }, classes };
}

/** Legend rows for the classes on the site, in the property's order. */
export function soilPropertyLegend(result: SoilPropertyResult): LegendItem[] {
  return result.classes.map((c) => ({ label: c.label, kind: "fill", color: "#333333", fill: c.color }));
}

/**
 * The figure note, e.g. "Corrosion of steel on the site: High corrosivity – 62% (BrB, VeB);
 * Moderate corrosivity – 38% (ToD3)."
 */
export function soilPropertyNote(result: SoilPropertyResult, property: SoilProperty): string {
  if (!result.classes.length) return "";
  const pct = (s: number) => (s >= 0.005 ? `${Math.round(s * 100)}%` : "<1%");
  const parts = [...result.classes]
    .sort((a, b) => b.share - a.share)
    .map((c) => `${c.label} – ${pct(c.share)}${c.symbols.length && property !== "mapunit" ? ` (${c.symbols.slice(0, 4).join(", ")}${c.symbols.length > 4 ? " …" : ""})` : ""}`);
  const text = `${SOIL_PROPERTIES[property].noun} on the site: ${parts.join("; ")}.`;
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
