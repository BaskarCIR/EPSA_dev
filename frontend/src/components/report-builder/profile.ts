/**
 * Elevation profiles across a site (D6.1 "DEM N–S Direction", D6.2 "E–W Direction"): a line
 * through the middle of the site from boundary to boundary, elevations sampled along it from
 * the USGS 3DEP DEM, a chart drawn on the map (as the TNM 3D Viewer shows it) and a note on
 * how the ground rises or falls.
 */
import { centroid, distance, lineIntersect, lineString, polygonToLine } from "@turf/turf";
import type { Feature, FeatureCollection, LineString, MultiPolygon, Polygon } from "geojson";
import { ELEVATION_SERVICE } from "./slope";

export type ProfileDirection = "ns" | "ew";

export interface Profile {
  direction: ProfileDirection;
  /** Start and end of the line (north → south, or west → east). */
  line: [[number, number], [number, number]];
  /** Distance along the line (m) and elevation (m). */
  samples: [number, number][];
}

const ENDS: Record<ProfileDirection, [string, string, string, string]> = {
  ns: ["N", "S", "north", "south"],
  ew: ["W", "E", "west", "east"],
};

/** The line across the site through its centre: where a meridian (N–S) or parallel (E–W) meets the boundary. */
export function profileLine(boundary: FeatureCollection, direction: ProfileDirection): [[number, number], [number, number]] | null {
  const areas = boundary.features.filter(
    (f): f is Feature<Polygon | MultiPolygon> => f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon"
  );
  if (!areas.length) return null;
  const [cx, cy] = centroid({ type: "FeatureCollection", features: areas }).geometry.coordinates;
  const probe = direction === "ns" ? lineString([[cx, cy + 1], [cx, cy - 1]]) : lineString([[cx - 1, cy], [cx + 1, cy]]);
  const hits: [number, number][] = [];
  for (const a of areas) {
    const edges = polygonToLine(a);
    const lines = edges.type === "FeatureCollection" ? edges.features : [edges];
    for (const l of lines) for (const p of lineIntersect(probe, l as Feature<LineString>).features) hits.push(p.geometry.coordinates as [number, number]);
  }
  if (hits.length < 2) return null;
  if (direction === "ns") {
    hits.sort((a, b) => b[1] - a[1]); // north first
  } else {
    hits.sort((a, b) => a[0] - b[0]); // west first
  }
  return [hits[0], hits[hits.length - 1]];
}

const cache = new Map<string, Promise<Profile>>();

/** Elevations along the line from USGS 3DEP (about 200 samples). */
export function elevationProfile(line: [[number, number], [number, number]], direction: ProfileDirection): Promise<Profile> {
  const key = JSON.stringify(line);
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const params = new URLSearchParams({
        geometry: JSON.stringify({ paths: [line], spatialReference: { wkid: 4326 } }),
        geometryType: "esriGeometryPolyline",
        sampleCount: "200",
        returnFirstValueOnly: "true",
        outFields: "",
        f: "json",
      });
      const response = await fetch(`${ELEVATION_SERVICE}/getSamples?${params}`);
      if (!response.ok) throw new Error(`USGS 3DEP elevation answered ${response.status}`);
      const body = (await response.json()) as { error?: { message?: string }; samples?: { location: { x: number; y: number; spatialReference?: { wkid?: number } }; value: string }[] };
      if (body.error) throw new Error(`USGS 3DEP elevation: ${body.error.message ?? "sampling failed"}`);
      const start = line[0];
      const samples = (body.samples ?? [])
        .map((s) => {
          // Locations come back in the service's Web Mercator unless asked otherwise.
          const lngLat: [number, number] =
            s.location.spatialReference?.wkid === 4326 || Math.abs(s.location.x) <= 180
              ? [s.location.x, s.location.y]
              : [(s.location.x / 6378137) * (180 / Math.PI), (2 * Math.atan(Math.exp(s.location.y / 6378137)) - Math.PI / 2) * (180 / Math.PI)];
          return [distance(start, lngLat, { units: "meters" }), Number(s.value)] as [number, number];
        })
        .filter(([, z]) => Number.isFinite(z))
        .sort((a, b) => a[0] - b[0]);
      return { direction, line, samples };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

export function profileStats(samples: [number, number][]) {
  const zs = samples.map(([, z]) => z);
  let gain = 0;
  let loss = 0;
  let maxSlope = 0;
  for (let i = 1; i < samples.length; i++) {
    const dz = samples[i][1] - samples[i - 1][1];
    const dx = samples[i][0] - samples[i - 1][0];
    if (dz > 0) gain += dz;
    else loss -= dz;
    if (dx > 0) maxSlope = Math.max(maxSlope, Math.abs(dz / dx));
  }
  return {
    length: samples.length ? samples[samples.length - 1][0] : 0,
    start: zs[0] ?? 0,
    end: zs[zs.length - 1] ?? 0,
    min: Math.min(...zs),
    max: Math.max(...zs),
    gain,
    loss,
    maxSlope,
  };
}

/**
 * "Elevation falls gently from about 216 m in the north to about 210 m in the south (profile
 * length about 1.06 km)."
 */
export function profileNote(profile: Profile): string {
  if (profile.samples.length < 2) return "";
  const s = profileStats(profile.samples);
  const [, , from, to] = ENDS[profile.direction];
  const m = (v: number) => Math.round(v);
  const km = `${(s.length / 1000).toFixed(2)} km`;
  const change = s.end - s.start;
  const grade = Math.abs(change) / Math.max(s.length, 1);
  let text: string;
  if (Math.abs(change) < 1.5) text = `Elevation is nearly level along the profile, at about ${m(s.start)} m`;
  else {
    const verb = change < 0 ? "falls" : "rises";
    text = `Elevation ${verb}${grade < 0.02 ? " gently" : ""} from about ${m(s.start)} m in the ${from} to about ${m(s.end)} m in the ${to}`;
  }
  // Mention a high or low point well outside the ends' range.
  const lo = Math.min(s.start, s.end);
  const hi = Math.max(s.start, s.end);
  const range = s.min < lo - 2 || s.max > hi + 2 ? `, ranging ${m(s.min)}–${m(s.max)} m` : "";
  return `${text}${range} (profile length about ${km}).`;
}

/** The end labels for a profile line ("N", "S"). */
export const profileEnds = (direction: ProfileDirection) => ENDS[direction].slice(0, 2) as [string, string];

/**
 * The profile chart, drawn into ``g`` at (x, y, w, h): white panel, the elevation line, its
 * range and length, as the TNM 3D Viewer's profile tool shows it.
 */
export function drawProfileChart(g: CanvasRenderingContext2D, profile: Profile, x: number, y: number, w: number, h: number, scale = 1) {
  const s = profileStats(profile.samples);
  if (profile.samples.length < 2) return;
  const [a, b] = profileEnds(profile.direction);
  const font = (px: number, bold = false) => `${bold ? "bold " : ""}${Math.round(px * scale)}px "Avenir Next LT Pro", Arial, sans-serif`;
  g.save();
  g.fillStyle = "rgba(255,255,255,0.93)";
  g.strokeStyle = "#9A9A9A";
  g.lineWidth = 1 * scale;
  g.fillRect(x, y, w, h);
  g.strokeRect(x, y, w, h);
  const pad = 8 * scale;
  const title = `Elevation profile ${a}–${b}`;
  g.fillStyle = "#333333";
  g.font = font(10, true);
  g.textBaseline = "top";
  g.fillText(title, x + pad, y + pad);
  const summary = `Length ${(s.length / 1000).toFixed(2)} km · Min ${s.min.toFixed(1)} m · Max ${s.max.toFixed(1)} m`;
  g.font = font(8.5);
  g.fillStyle = "#555555";
  g.fillText(summary, x + pad, y + pad + 13 * scale);
  // Plot area.
  const left = x + pad + 30 * scale;
  const right = x + w - pad;
  const top = y + pad + 30 * scale;
  const bottom = y + h - pad - 12 * scale;
  const span = Math.max(s.max - s.min, 2);
  const zLo = s.min - span * 0.15;
  const zHi = s.max + span * 0.15;
  const px = (d: number) => left + (d / Math.max(s.length, 1)) * (right - left);
  const py = (z: number) => bottom - ((z - zLo) / (zHi - zLo)) * (bottom - top);
  g.strokeStyle = "#D0D0D0";
  g.beginPath();
  g.moveTo(left, top);
  g.lineTo(left, bottom);
  g.lineTo(right, bottom);
  g.stroke();
  // Filled profile.
  g.beginPath();
  profile.samples.forEach(([d, z], i) => (i ? g.lineTo(px(d), py(z)) : g.moveTo(px(d), py(z))));
  g.lineTo(px(s.length), bottom);
  g.lineTo(px(0), bottom);
  g.closePath();
  g.fillStyle = "rgba(244,140,40,0.18)";
  g.fill();
  g.beginPath();
  profile.samples.forEach(([d, z], i) => (i ? g.lineTo(px(d), py(z)) : g.moveTo(px(d), py(z))));
  g.strokeStyle = "#E8771E";
  g.lineWidth = 1.6 * scale;
  g.stroke();
  // Axis labels.
  g.fillStyle = "#666666";
  g.font = font(8);
  g.textBaseline = "middle";
  g.textAlign = "right";
  g.fillText(`${Math.round(s.max)} m`, left - 3 * scale, py(s.max));
  g.fillText(`${Math.round(s.min)} m`, left - 3 * scale, py(s.min));
  g.textBaseline = "top";
  g.textAlign = "left";
  g.fillText(a, left, bottom + 2 * scale);
  g.textAlign = "right";
  g.fillText(b, right, bottom + 2 * scale);
  g.textAlign = "center";
  g.fillText(`${Math.round(s.length)} m`, (left + right) / 2, bottom + 2 * scale);
  g.restore();
}
