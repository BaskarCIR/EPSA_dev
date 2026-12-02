/**
 * FEMA flood hazard areas around a site (E5 "FEMA Floodland"), from the FEMA National Flood
 * Hazard Layer (NFHL) flood hazard zones (S_FLD_HAZ_AR), coloured by zone as in FEMA's NFHL
 * viewer, with a note naming the community, the zones mapped within the site (acres and share,
 * which side, and the NHD stream they follow) or the nearest zone when none is.
 *
 * Source: Esri Living Atlas "USA Flood Hazard Areas" (FEMA NFHL S_FLD_HAZ_AR, refreshed from
 * FEMA monthly), which allows browser access (CORS *). FEMA's own NFHL service
 * (hazards.fema.gov) refuses connections from many networks, so it is used only to add the
 * FIRM panel numbers when it answers within a few seconds. The community is FEMA's naming for
 * the place the site lies in: an incorporated place (US Census TIGERweb) or the county's
 * unincorporated areas.
 */
import { area, booleanPointInPolygon } from "@turf/turf";
import type { Feature, FeatureCollection, Position } from "geojson";
import type { LegendItem, MapLayer } from "@/services/reportBuilder";
import {
  acres,
  and,
  arcgisQuery,
  clipToSite,
  directionFrom,
  distanceToSite,
  fitNote,
  labelPoint,
  MILE_M,
  miles,
  sideOfSite,
  siteArea,
  siteAreas,
  SQ_M_PER_ACRE,
  type Area,
  type Bbox,
} from "./surfaceWater";

export const FLOOD_SERVICE = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/USA_Flood_Hazard_Reduced_Set_gdb/FeatureServer/0";
export const FEMA_NFHL = "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer";
const FIRM_PANELS = `${FEMA_NFHL}/3`;
const TIGERWEB = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb";
const COUNTIES = `${TIGERWEB}/State_County/MapServer/1`;
const PLACES = `${TIGERWEB}/Places_CouSub_ConCity_SubMCD/MapServer/4`;

export type FloodClass =
  | "1pct"
  | "floodway"
  | "special-floodway"
  | "undetermined"
  | "0.2pct"
  | "future"
  | "levee-reduced"
  | "levee-risk";

/** FEMA NFHL viewer legend, in its order. */
export const FLOOD_STYLE: Record<FloodClass, { label: string; color: string; fill: string }> = {
  "1pct": { label: "1% Annual Chance Flood Hazard", color: "#1A8FB5", fill: "#5CC8E8" },
  floodway: { label: "Regulatory Floodway", color: "#D9536F", fill: "#F29BB3" },
  "special-floodway": { label: "Special Floodway", color: "#E06666", fill: "#F7B6B6" },
  undetermined: { label: "Area of Undetermined Flood Hazard", color: "#C9B85A", fill: "#FCF3C2" },
  "0.2pct": { label: "0.2% Annual Chance Flood Hazard", color: "#E59A5C", fill: "#FFD3B0" },
  future: { label: "Future Conditions 1% Annual Chance Flood Hazard", color: "#7F7F7F", fill: "#BDBDBD" },
  "levee-reduced": { label: "Area with Reduced Risk Due to Levee", color: "#A98A6B", fill: "#E3C9B0" },
  "levee-risk": { label: "Area with Risk Due to Levee", color: "#8F8274", fill: "#D8CFC4" },
};
const ORDER = Object.keys(FLOOD_STYLE) as FloodClass[];

const BY_SYMBOLOGY: Record<string, FloodClass> = Object.fromEntries(
  ORDER.map((c) => [FLOOD_STYLE[c].label.toLowerCase(), c])
) as Record<string, FloodClass>;

/** The NFHL zone class: by Esri's symbology field when present, else from FLD_ZONE / ZONE_SUBTY. Null for minimal hazard. */
export function floodClass(zone: string, subtype: string, symbology?: string | null): FloodClass | null {
  const known = symbology ? BY_SYMBOLOGY[symbology.trim().toLowerCase()] : undefined;
  if (known) return known;
  const z = zone.trim().toUpperCase();
  const sub = subtype.trim().toLowerCase();
  if (/density fringe|special consideration|colorado river floodway/.test(sub)) return "special-floodway";
  if (/floodway/.test(sub) && !/future/.test(sub)) return "floodway";
  if (z === "D") return /levee/.test(sub) ? "levee-risk" : "undetermined";
  if (z === "X" || z === "B" || z === "C") {
    if (/future/.test(sub)) return "future";
    if (/reduced flood (risk|hazard) due to/.test(sub)) return "levee-reduced";
    if (/0\.2|1 percent (depth|drainage|contained)/.test(sub) || z === "B") return "0.2pct";
    return null; // Zone X (minimal) / C
  }
  if (/^(A|V)/.test(z)) return "1pct";
  return null; // open water, area not included
}

/** How a note names a zone: "Zone A (1% annual chance)". */
export function zoneWords(cls: FloodClass, zone: string): string {
  const z = zone.trim().toUpperCase();
  switch (cls) {
    case "1pct":
      return `Zone ${z} (1% annual chance)`;
    case "floodway":
      return `a regulatory floodway (Zone ${z})`;
    case "special-floodway":
      return `a special floodway (Zone ${z})`;
    case "undetermined":
      return "Zone D (undetermined flood hazard)";
    case "0.2pct":
      return `Zone ${z === "B" ? "B" : "X"} (0.2% annual chance)`;
    case "future":
      return "Zone X (future conditions 1% annual chance)";
    case "levee-reduced":
      return `Zone ${z} (reduced risk due to levee)`;
    case "levee-risk":
      return `Zone ${z} (flood risk due to levee)`;
  }
}

export interface FloodWithin {
  cls: FloodClass;
  zone: string;
  sqm: number;
  /** "the east side" / "the centre". */
  side: string;
  /** The named NHD stream the zone follows within / beside the site. */
  stream: string;
}

export interface FloodNearest {
  cls: FloodClass;
  zone: string;
  metres: number;
  direction: string;
  stream: string;
}

export interface FloodPlaced {
  /** Flood polygons (``cls``, ``zone``, ``color``, ``fill``) and zone label points (``label``). */
  features: FeatureCollection;
  /** Zones within the site, largest first. */
  within: FloodWithin[];
  /** Site area in square metres (for shares). */
  siteSqm: number;
  /** The nearest zone within 1 mi when none lies within the site. */
  nearest: FloodNearest | null;
}

const prop = (f: Feature, key: string) => String((f.properties as Record<string, unknown> | null)?.[key] ?? "").trim();

/** Named NHD line that runs through ``polys`` the most, by vertices inside them. */
function streamThrough(polys: Area[], streams: Feature[]): string {
  const counts = new Map<string, number>();
  for (const s of streams) {
    const name = String(s.properties?.name ?? s.properties?.gnis_name ?? "").trim();
    if (!name || name === "null") continue;
    const g = s.geometry;
    const pts: Position[] = g?.type === "LineString" ? g.coordinates : g?.type === "MultiLineString" ? g.coordinates.flat() : [];
    let n = 0;
    for (const p of pts) if (polys.some((poly) => booleanPointInPolygon(p, poly))) n++;
    if (n) counts.set(name, (counts.get(name) ?? 0) + n);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/**
 * Classifies NFHL polygons and measures them against the site (pure). ``streams`` are NHD lines
 * (each with ``name``) for naming the stream a zone follows; ``view`` places the zone labels.
 */
export function placeFloodZones(raw: Feature[], boundary: FeatureCollection, streams: Feature[], view: Bbox): FloodPlaced {
  const site = siteAreas(boundary);
  const features: Feature[] = [];
  const zones: { f: Area; cls: FloodClass; zone: string }[] = [];
  for (const f of raw) {
    const cls = floodClass(prop(f, "FLD_ZONE"), prop(f, "ZONE_SUBTY"), prop(f, "esri_symbology") || null);
    if (!cls || !(f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon")) continue;
    const zone = prop(f, "FLD_ZONE").toUpperCase();
    const s = FLOOD_STYLE[cls];
    features.push({ type: "Feature", geometry: f.geometry, properties: { cls, zone, color: s.color, fill: s.fill } });
    zones.push({ f: f as Area, cls, zone });
    const at = labelPoint(f, view);
    if (at) features.push({ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { cls, zone, label: `Zone ${zone}` } });
  }

  const groups = new Map<string, { cls: FloodClass; zone: string; parts: Area[]; whole: Area[] }>();
  for (const z of zones) {
    const cut = site.length ? clipToSite(z.f, site) : null;
    if (!cut || area(cut) < 1) continue;
    const key = `${z.cls}|${z.zone}`;
    const g = groups.get(key) ?? { cls: z.cls, zone: z.zone, parts: [], whole: [] };
    g.parts.push(cut);
    g.whole.push(z.f);
    groups.set(key, g);
  }
  const within: FloodWithin[] = [...groups.values()]
    .map((g) => {
      const merged: Area = {
        type: "Feature",
        properties: {},
        geometry: { type: "MultiPolygon", coordinates: g.parts.flatMap((p) => (p.geometry.type === "Polygon" ? [p.geometry.coordinates] : p.geometry.coordinates)) },
      };
      return { cls: g.cls, zone: g.zone, sqm: area(merged), side: sideOfSite(boundary, merged), stream: streamThrough(g.whole, streams) };
    })
    .sort((a, b) => ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls) || b.sqm - a.sqm);

  let nearest: FloodNearest | null = null;
  if (!within.length && site.length) {
    for (const z of zones) {
      const d = distanceToSite(z.f, site);
      if (d.metres > MILE_M) continue;
      // Prefer the higher hazard when two are about as near.
      if (!nearest || d.metres < nearest.metres - 50 || (Math.abs(d.metres - nearest.metres) <= 50 && ORDER.indexOf(z.cls) < ORDER.indexOf(nearest.cls))) {
        nearest = { cls: z.cls, zone: z.zone, metres: d.metres, direction: directionFrom(boundary, d.at), stream: streamThrough([z.f], streams) };
      }
    }
  }
  return { features: { type: "FeatureCollection", features }, within, siteSqm: site.length ? siteArea(boundary) : 0, nearest };
}

/** Legend rows by flood class on the map, in the FEMA viewer's order. */
export function floodLegend(features: FeatureCollection): LegendItem[] {
  const present = new Set(features.features.map((f) => f.properties?.cls as FloodClass));
  return ORDER.filter((c) => present.has(c)).map((c) => ({ label: FLOOD_STYLE[c].label, kind: "fill", color: FLOOD_STYLE[c].color, fill: FLOOD_STYLE[c].fill }));
}

export interface FloodContext {
  /** FEMA community: "Hill County unincorporated areas", "City of Hillsboro"; "" when unknown. */
  community: string;
  /** County name ("Hill County"), for the unmapped case. */
  county: string;
  /** Whether NFHL has any flood hazard data for the county (false: unmapped / paper FIRMs only). */
  countyMapped: boolean;
  /** FIRM panels at the site, e.g. "48217C0425D (effective 12/20/2019)", when FEMA answered. */
  panels: string[];
  /** FEMA's NFHL service could not be reached (it refuses many networks outside the US: use the VPN). */
  panelsUnavailable?: boolean;
}

/** Shown on the map (not printed) when the FIRM panel numbers could not be fetched. */
export const FIRM_PANELS_NOTICE =
  "FIRM panel numbers could not be fetched from FEMA (hazards.fema.gov refuses some networks). Connect to the VPN and press Retry to add them to the note.";

/** "about 44 ac", "about 2.5 ac", "0.42 ac". */
export const roughAcres = (sqm: number) => {
  const ac = sqm / SQ_M_PER_ACRE;
  return ac >= 10 ? `about ${Math.round(ac)} ac` : ac >= 1 ? `about ${ac.toFixed(1)} ac` : acres(sqm);
};

const share = (part: number, whole: number) => {
  if (!whole) return "";
  const p = (part / whole) * 100;
  return p < 1 ? ", under 1% of the site" : `, ${Math.round(p)}% of the site`;
};

/**
 * The E5 note, e.g. "Hill County unincorporated areas: Zone A (1% annual chance) is mapped along
 * Cobb Creek on the east side of the site (about 9.84 ac, 4% of the site)."
 */
export function floodNote(placed: Pick<FloodPlaced, "within" | "nearest" | "siteSqm">, ctx: FloodContext): string {
  const prefix = ctx.community ? `${ctx.community}: ` : "";
  const sentences: { text: string; rank: number }[] = [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (placed.within.length) {
    const [first, ...rest] = placed.within;
    const along = first.stream ? ` along ${first.stream}` : "";
    const where = first.side === "the centre" ? "in the centre of the site" : `on ${first.side} of the site`;
    sentences.push({ text: `${prefix}${cap(zoneWords(first.cls, first.zone))} is mapped${along} ${where} (${roughAcres(first.sqm)}${share(first.sqm, placed.siteSqm)}).`, rank: 0 });
    if (rest.length) {
      const items = rest.map((w) => `${zoneWords(w.cls, w.zone)} ${acres(w.sqm)}`);
      sentences.push({ text: `Also within the site: ${and(items)}.`, rank: 1 });
    }
  } else if (placed.nearest) {
    const n = placed.nearest;
    const along = n.stream ? ` along ${n.stream}` : "";
    sentences.push({ text: `${prefix}no FEMA flood hazard area is mapped within the site.`, rank: 0 });
    sentences.push({ text: `The nearest, ${zoneWords(n.cls, n.zone)}${along}, lies ${miles(n.metres)} ${n.direction} of the site.`, rank: 0 });
  } else if (ctx.countyMapped) {
    sentences.push({ text: `${prefix}no 1% or 0.2% annual chance flood hazard area is mapped within 1 mi of the site.`, rank: 0 });
  } else {
    const where = ctx.county || "this area";
    sentences.push({ text: `No FEMA NFHL flood hazard mapping was found for ${where}; flood risk may be unmapped or shown only on paper FIRMs.`, rank: 0 });
  }
  if (ctx.panels.length) sentences.push({ text: `FIRM panel${ctx.panels.length > 1 ? "s" : ""} ${and(ctx.panels)}.`, rank: 2 });
  return fitNote(sentences);
}

// ----------------------------------------------------------------------------- loading

async function attributes(url: string, params: Record<string, string>, signal?: AbortSignal): Promise<Record<string, unknown>[]> {
  const response = await fetch(`${url}/query?${new URLSearchParams({ returnGeometry: "false", f: "json", ...params })}`, { signal });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const body = (await response.json()) as { features?: { attributes: Record<string, unknown> }[]; count?: number; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? "query failed");
  return (body.features ?? []).map((f) => f.attributes);
}

const pointParams = ([lng, lat]: Position) => ({
  geometry: `${lng.toFixed(6)},${lat.toFixed(6)}`,
  geometryType: "esriGeometryPoint",
  inSR: "4326",
  spatialRel: "esriSpatialRelIntersects",
});

/** FEMA's name for a place: "Hillsboro city" → "City of Hillsboro". */
export function communityName(place: string | null, county: string): string {
  const m = place?.match(/^(.*) (city|town|village|borough)$/i);
  if (m) return `${m[2].charAt(0).toUpperCase()}${m[2].slice(1).toLowerCase()} of ${m[1]}`;
  if (place) return place;
  return county ? `${county} unincorporated areas` : "";
}

/** Community, county coverage and FIRM panels at ``centre``. */
export async function floodContext(centre: Position, view: Bbox): Promise<FloodContext> {
  const [counties, places] = await Promise.all([
    attributes(COUNTIES, { ...pointParams(centre), outFields: "NAME,GEOID" }).catch(() => []),
    attributes(PLACES, { ...pointParams(centre), outFields: "NAME" }).catch(() => []),
  ]);
  const county = String(counties[0]?.NAME ?? "");
  const geoid = String(counties[0]?.GEOID ?? "").replace(/[^0-9]/g, "");
  const [countyMapped, panels] = await Promise.all([
    geoid
      ? fetch(`${FLOOD_SERVICE}/query?${new URLSearchParams({ where: `DFIRM_ID LIKE '${geoid}%'`, returnCountOnly: "true", f: "json" })}`)
          .then((r) => r.json() as Promise<{ count?: number }>)
          .then((b) => (b.count ?? 0) > 0)
          .catch(() => true) // unknown: don't claim it is unmapped
      : Promise.resolve(true),
    firmPanels(view),
  ]);
  return {
    community: communityName(places[0] ? String(places[0].NAME) : null, county),
    county,
    countyMapped,
    panels: panels ?? [],
    panelsUnavailable: panels === null,
  };
}

/** FIRM panels over the site from FEMA's NFHL service; null when it can't be reached within 8 s. */
async function firmPanels(site: Bbox): Promise<string[] | null> {
  try {
    const rows = await attributes(
      FIRM_PANELS,
      {
        geometry: site.map((v) => v.toFixed(5)).join(","),
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "FIRM_PAN,EFF_DATE",
      },
      AbortSignal.timeout(8000)
    );
    return rows
      .filter((r) => r.FIRM_PAN)
      .map((r) => {
        const d = Number(r.EFF_DATE);
        const when = Number.isFinite(d) && d > 0 ? new Date(d) : null;
        const eff = when ? ` (effective ${when.getUTCMonth() + 1}/${when.getUTCDate()}/${when.getUTCFullYear()})` : "";
        return `${r.FIRM_PAN}${eff}`;
      })
      .slice(0, 3);
  } catch {
    return null;
  }
}

const cache = new Map<string, Promise<Feature[]>>();

/** NFHL flood hazard polygons in ``view``. */
export function floodPolygons(view: Bbox): Promise<Feature[]> {
  const key = view.map((v) => v.toFixed(4)).join(",");
  let found = cache.get(key);
  if (!found) {
    found = arcgisQuery(FLOOD_SERVICE, view, {
      fields: "OBJECTID,DFIRM_ID,FLD_ZONE,ZONE_SUBTY,SFHA_TF,esri_symbology",
      offset: (view[2] - view[0]) / 4000,
      publisher: "FEMA NFHL (Esri Living Atlas)",
      pageSize: 750,
      maxPages: 6,
    });
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Map layers for a ``flood-zones`` source with id ``id``: zones filled and outlined by class, "Zone A" labels. */
export function floodLayers(id: string, layer: MapLayer): mapboxgl.AnyLayer[] {
  const visibility = layer.visible ? "visible" : "none";
  const polygon = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false];
  return [
    { id: `${id}-fill`, type: "fill", source: id, filter: polygon, layout: { visibility }, paint: { "fill-color": ["get", "fill"], "fill-opacity": layer.opacity } },
    { id: `${id}-line`, type: "line", source: id, filter: polygon, layout: { visibility }, paint: { "line-color": ["get", "color"], "line-width": layer.line_width, "line-opacity": 0.9 } },
    {
      id: `${id}-label`,
      type: "symbol",
      source: id,
      filter: ["has", "label"],
      layout: { visibility, "text-field": ["get", "label"], "text-font": ["Open Sans Bold"], "text-size": 11 },
      paint: { "text-color": "#0B4F6C", "text-halo-color": "#FFFFFF", "text-halo-width": 1.4 },
    },
  ] as unknown as mapboxgl.AnyLayer[];
}
