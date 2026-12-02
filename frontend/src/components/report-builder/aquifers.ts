/**
 * Aquifers around a site (D8 "Groundwater Setting and Available Hydrogeological Information").
 *
 * Texas: the Texas Water Development Board's major and minor aquifers, each split into outcrop
 * (formations exposed at the surface, the recharge zone) and subcrop (the same formations at
 * depth beneath younger ones). TWDB's own services don't carry that split, so this uses the
 * Houston Advanced Research Center's copy of TWDB's layers, which does and allows browser
 * access. Elsewhere: the USGS principal aquifers (Ground Water Atlas of the United States), from
 * the US Department of Energy NETL copy, which covers the whole country (others are cut to
 * the western states) and allows browser access.
 */
import { booleanIntersects } from "@turf/turf";
import { clipToBox } from "./clip";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";

const TWDB_MAJOR = "https://harcags.harcresearch.org/arcgisserver/rest/services/Hydrology/TWDB_Major_Aquifers/MapServer/0";
const TWDB_MINOR = "https://harcags.harcresearch.org/arcgisserver/rest/services/Hydrology/TWDB_Minor_Aquifers/MapServer/0";
const USGS_PRINCIPAL = "https://arcgis.netl.doe.gov/server/rest/services/Hosted/Ground_Water_WFL1/FeatureServer/49";
/** USGS marks land over no principal aquifer as "Other rocks". */
const NOT_AN_AQUIFER = /^other rocks$/i;

/** TWDB names as the State Water Plan writes them, with the colours of TWDB's major aquifer map. */
const MAJOR: Record<string, { name: string; outcrop: string; subcrop: string }> = {
  "PECOS VALLEY": { name: "Pecos Valley", outcrop: "#F9C98A", subcrop: "#FBE0BD" },
  SEYMOUR: { name: "Seymour", outcrop: "#C7B3E6", subcrop: "#E1D6F2" },
  GULF_COAST: { name: "Gulf Coast", outcrop: "#F5E08A", subcrop: "#FAEFC4" },
  CARRIZO: { name: "Carrizo-Wilcox", outcrop: "#7CC98A", subcrop: "#C7E8CF" },
  HUECO_BOLSON: { name: "Hueco-Mesilla Bolson", outcrop: "#F2A9C7", subcrop: "#F8D4E3" },
  OGALLALA: { name: "Ogallala", outcrop: "#DCC3A4", subcrop: "#EDE0D0" },
  "EDWARDS-TRINITY": { name: "Edwards-Trinity (Plateau)", outcrop: "#7CC5D6", subcrop: "#C5E6EC" },
  EDWARDS: { name: "Edwards (Balcones Fault Zone)", outcrop: "#8FA6DF", subcrop: "#CBD6F2" },
  TRINITY: { name: "Trinity", outcrop: "#E8908F", subcrop: "#F3C6C6" },
};

/** USGS principal aquifers coloured by rock type, so neighbouring aquifers can be told apart. */
const ROCK_COLOURS: [RegExp, string][] = [
  [/^unconsolidated/i, "#F5E08A"],
  [/^semiconsolidated/i, "#F9C98A"],
  [/^sandstone and carbonate/i, "#DCC3A4"],
  [/^sandstone/i, "#E8908F"],
  [/^carbonate/i, "#8FA6DF"],
  [/igneous|metamorphic/i, "#C7B3E6"],
  [/basalt|volcanic/i, "#F2A9C7"],
];

const titleCase = (s: string) =>
  s.toLowerCase().replace(/_/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());

export interface Aquifer {
  name: string;
  /** "major" / "minor" (TWDB), "principal" (USGS). */
  rank: "major" | "minor" | "principal";
  /** TWDB: "outcrop" or "subcrop"; USGS: the rock type ("Sandstone aquifers"). */
  zone: string;
  color: string;
}

function describe(rank: Aquifer["rank"], props: Record<string, unknown>): Aquifer {
  if (rank === "principal") {
    const name = String(props.AQ_NAME ?? props.aq_name ?? "Principal aquifer").trim();
    const name1 = name.charAt(0).toUpperCase() + name.slice(1);
    const zone = String(props.ROCK_NAME ?? props.rock_name ?? "").trim();
    return { name: name1, rank, zone, color: ROCK_COLOURS.find(([re]) => re.test(zone))?.[1] ?? "#9EC9F0" };
  }
  const raw = String(props.AQ_NAME ?? props.AQU_NAME ?? "").trim().toUpperCase();
  const zone = Number(props.AQUIFER) === 1 ? "outcrop" : "subcrop";
  const known = rank === "major" ? MAJOR[raw] : undefined;
  return {
    name: known?.name ?? titleCase(raw),
    rank,
    zone,
    color: known ? known[zone] : zone === "outcrop" ? "#B8A3D9" : "#DED3EF",
  };
}

async function query(url: string, bbox: [number, number, number, number], fields: string): Promise<Feature[]> {
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bbox.map((v) => v.toFixed(5)).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: fields,
    outSR: "4326",
    maxAllowableOffset: String(((bbox[2] - bbox[0]) / 1500).toFixed(6)),
    geometryPrecision: "6",
    f: "geojson",
  });
  const response = await fetch(`${url}/query?${params}`);
  if (!response.ok) throw new Error(`Aquifer service answered ${response.status}`);
  const body = (await response.json()) as FeatureCollection & { error?: { message?: string } };
  if (body.error) throw new Error(`Aquifer service: ${body.error.message ?? "query failed"}`);
  return body.features ?? [];
}

/** Aquifer polygons cut to ``bbox``, each with its name, rank, zone and colour. */
export interface AquiferMap {
  /** Major (Texas) or principal (elsewhere) aquifers, for the map. */
  features: FeatureCollection;
  /** Every aquifer the site lies over, major and minor. */
  atSite: Aquifer[];
  source: "twdb" | "usgs";
}

const cache = new Map<string, Promise<AquiferMap>>();

export function aquiferMap(bbox: [number, number, number, number], boundary: FeatureCollection): Promise<AquiferMap> {
  const key = bbox.map((v) => v.toFixed(4)).join(",");
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const [major, minor] = await Promise.all([
        query(TWDB_MAJOR, bbox, "AQUIFER,AQ_NAME").catch(() => [] as Feature[]),
        query(TWDB_MINOR, bbox, "AQUIFER,AQU_NAME").catch(() => [] as Feature[]),
      ]);
      const texas = major.length + minor.length > 0;
      const principal = texas
        ? []
        : (await query(USGS_PRINCIPAL, bbox, "aq_name,rock_name")).filter((f) => !NOT_AN_AQUIFER.test(String(f.properties?.aq_name ?? "").trim()));
      const site = boundary.features.filter(
        (f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
      );
      const cut = (f: Feature, a: Aquifer): Feature | null => {
        if (f.geometry?.type !== "Polygon" && f.geometry?.type !== "MultiPolygon") return null;
        try {
          const clipped = clipToBox(f, bbox);
          if (!clipped) return null;
          return { ...clipped, properties: { ...a, label: `${a.name} (${a.zone === "outcrop" ? "Outcrop" : a.zone === "subcrop" ? "Subcrop" : a.zone})` } };
        } catch {
          return null;
        }
      };
      const atSite: Aquifer[] = [];
      const seen = new Set<string>();
      const shown: Feature[] = [];
      const add = (f: Feature, rank: Aquifer["rank"], draw: boolean) => {
        const a = describe(rank, (f.properties ?? {}) as Record<string, unknown>);
        if (draw) {
          const c = cut(f, a);
          if (c) shown.push(c);
        }
        const key = `${a.rank}|${a.name}|${a.zone}`;
        if (!seen.has(key) && site.some((s) => booleanIntersects(f, s))) {
          seen.add(key);
          atSite.push(a);
        }
      };
      major.forEach((f) => add(f, "major", true));
      minor.forEach((f) => add(f, "minor", false));
      principal.forEach((f) => add(f, "principal", true));
      return { features: { type: "FeatureCollection", features: shown }, atSite, source: texas ? "twdb" : "usgs" };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Legend rows: each aquifer and zone on the map ("Trinity (Subcrop)"). */
export function aquiferLegend(features: FeatureCollection): LegendItem[] {
  const rows = new Map<string, string>();
  for (const f of features.features) {
    const label = String(f.properties?.label ?? "");
    if (label && !rows.has(label)) rows.set(label, String(f.properties?.color ?? "#CCCCCC"));
  }
  return [...rows.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, color]) => ({ label, kind: "fill" as const, color: "#888888", fill: color }));
}

/**
 * The D8 note, e.g. "The assessment area overlies the subcrop of the Trinity Aquifer (major
 * aquifer), where it lies at depth beneath younger formations, and the subcrop of the Woodbine
 * Aquifer (minor aquifer)."
 */
export function aquiferNote(atSite: Aquifer[], source: AquiferMap["source"]): string {
  if (!atSite.length) {
    return source === "twdb"
      ? "No TWDB major or minor aquifer is mapped beneath the assessment area."
      : "No USGS principal aquifer is mapped beneath the assessment area.";
  }
  if (source === "usgs") {
    const parts = atSite.map((a) => `the ${a.name}${a.zone ? ` (${a.zone.toLowerCase()})` : ""}`);
    return `The assessment area overlies ${parts.join(" and ")}, mapped by USGS as a principal aquifer.`;
  }
  const what = (a: Aquifer) => `the ${a.zone} of the ${a.name} Aquifer (${a.rank} aquifer)`;
  const majors = atSite.filter((a) => a.rank === "major");
  const minors = atSite.filter((a) => a.rank === "minor");
  const first = majors[0] ?? minors[0];
  const meaning =
    first.zone === "subcrop"
      ? ", where it lies at depth beneath younger formations"
      : ", where its formations are exposed at the surface (its recharge zone)";
  const rest = [...majors, ...minors].filter((a) => a !== first).map(what);
  const text = `The assessment area overlies ${what(first)}${meaning}${rest.length ? `, and ${rest.join(" and ")}` : ""}.`;
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
