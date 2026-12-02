/**
 * Slope classes within a site (D5 "Topography and Digital Elevation Model"): slope from the
 * USGS 3D Elevation Program (3DEP) DEM, grouped as the CIR figures show it (below 10%,
 * 10–15%, above 15%) and drawn only inside the site boundary.
 *
 * The 3DEP image service works out slope itself ("Slope Degrees") and accepts a remap and
 * colour map on top, from the browser. The picture is cut to the boundary on a canvas, and
 * the same pixels give each class's share of the site for the note.
 */
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";

export const ELEVATION_SERVICE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer";

/** 10% and 15% slope in degrees. */
const DEG_10 = (Math.atan(0.1) * 180) / Math.PI;
const DEG_15 = (Math.atan(0.15) * 180) / Math.PI;

export const SLOPE_CLASSES = [
  { label: "Slope < 10%", color: "#2ECC40", rgb: [46, 204, 64] },
  { label: "Slope 10% – 15%", color: "#FFD700", rgb: [255, 215, 0] },
  { label: "Slope > 15%", color: "#FF0000", rgb: [255, 0, 0] },
] as const;

export const slopeLegend = (): LegendItem[] =>
  SLOPE_CLASSES.map((c) => ({ label: c.label, kind: "fill", color: c.color, fill: c.color }));

const RULE = JSON.stringify({
  rasterFunction: "Colormap",
  rasterFunctionArguments: {
    Colormap: SLOPE_CLASSES.map((c, i) => [i + 1, ...c.rgb]),
    Raster: {
      rasterFunction: "Remap",
      rasterFunctionArguments: {
        InputRanges: [0, DEG_10, DEG_10, DEG_15, DEG_15, 90],
        OutputValues: [1, 2, 3],
        AllowUnmatched: false,
        Raster: { rasterFunction: "Slope Degrees" },
      },
      outputPixelType: "U8",
    },
  },
});

const R = 6378137;
export const toMerc = ([lng, lat]: Position): [number, number] => [
  (lng * Math.PI * R) / 180,
  R * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360)),
];
export const toLngLat = ([x, y]: [number, number]): [number, number] => [
  (x / R) * (180 / Math.PI),
  (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI),
];

export interface SiteSlope {
  /** PNG data URL of the classes inside the site (clear outside). */
  url: string;
  /** Corners: top-left, top-right, bottom-right, bottom-left (lng, lat). */
  coordinates: [number, number][];
  /** Share of the site (0–1) in each class: < 10%, 10–15%, > 15%. */
  shares: [number, number, number];
  /** Where the slope is 10% or more: up to 1500 sampled points (lng, lat). */
  steep: [number, number][];
}

export function sitePolygons(boundary: FeatureCollection): Position[][][] {
  const out: Position[][][] = [];
  for (const f of boundary.features) {
    const g = (f as Feature<Polygon | MultiPolygon>).geometry;
    if (g?.type === "Polygon") out.push(g.coordinates);
    else if (g?.type === "MultiPolygon") out.push(...g.coordinates);
  }
  return out;
}

const cache = new Map<string, Promise<SiteSlope | null>>();

export function siteSlope(boundary: FeatureCollection): Promise<SiteSlope | null> {
  const polygons = sitePolygons(boundary);
  if (!polygons.length) return Promise.resolve(null);
  const key = JSON.stringify(polygons);
  let found = cache.get(key);
  if (!found) {
    found = (async () => {
      const pts = polygons.flat(2).map(toMerc);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const pad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.02;
      const [x0, y0, x1, y1] = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
      // About 2 m per pixel (3DEP is 1 m where lidar exists), at most 1600 px a side.
      const scale = Math.max((x1 - x0) / 1600, (y1 - y0) / 1600, 2);
      const width = Math.max(1, Math.round((x1 - x0) / scale));
      const height = Math.max(1, Math.round((y1 - y0) / scale));
      const params = new URLSearchParams({
        bbox: [x0, y0, x1, y1].map((v) => v.toFixed(2)).join(","),
        bboxSR: "3857",
        imageSR: "3857",
        size: `${width},${height}`,
        format: "png",
        transparent: "true",
        renderingRule: RULE,
        interpolation: "RSP_BilinearInterpolation",
        f: "image",
      });
      const response = await fetch(`${ELEVATION_SERVICE}/exportImage?${params}`);
      if (!response.ok) throw new Error(`USGS 3DEP elevation answered ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(bitmap, 0, 0);
      // Keep only the pixels inside the site.
      const path = new Path2D();
      for (const polygon of polygons) {
        for (const ring of polygon) {
          ring.forEach((p, i) => {
            const [x, y] = toMerc(p);
            const px = ((x - x0) / (x1 - x0)) * canvas.width;
            const py = ((y1 - y) / (y1 - y0)) * canvas.height;
            if (i === 0) path.moveTo(px, py);
            else path.lineTo(px, py);
          });
          path.closePath();
        }
      }
      g.globalCompositeOperation = "destination-in";
      g.fill(path, "evenodd");
      g.globalCompositeOperation = "source-over";
      const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
      const counts = [0, 0, 0];
      const steepPixels: number[] = [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        let best = 0;
        let dist = Infinity;
        SLOPE_CLASSES.forEach((c, k) => {
          const d = Math.abs(data[i] - c.rgb[0]) + Math.abs(data[i + 1] - c.rgb[1]) + Math.abs(data[i + 2] - c.rgb[2]);
          if (d < dist) [best, dist] = [k, d];
        });
        counts[best]++;
        if (best > 0) steepPixels.push(i / 4);
      }
      // A spread-out sample of the steep pixels, as map points.
      const step = Math.max(1, Math.ceil(steepPixels.length / 1500));
      const steep: [number, number][] = [];
      for (let k = 0; k < steepPixels.length; k += step) {
        const p = steepPixels[k];
        const px = (p % canvas.width) + 0.5;
        const py = Math.floor(p / canvas.width) + 0.5;
        steep.push(toLngLat([x0 + (px / canvas.width) * (x1 - x0), y1 - (py / canvas.height) * (y1 - y0)]));
      }
      const total = counts.reduce((a, b) => a + b, 0);
      const [w, n] = toLngLat([x0, y1]);
      const [e, s] = toLngLat([x1, y0]);
      return {
        url: canvas.toDataURL("image/png"),
        coordinates: [[w, n], [e, n], [e, s], [w, s]],
        shares: (total ? counts.map((c) => c / total) : [0, 0, 0]) as [number, number, number],
        steep,
      };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/**
 * 3DEP's own slope rendering (grey, yellow to red with steepness) as map tiles (D7), or with
 * ``tinted`` its hillshade coloured by elevation (Wetland C1).
 */
export const slopeMapTiles = (tinted = false) =>
  `${ELEVATION_SERVICE}/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true` +
  `&renderingRule=${encodeURIComponent(JSON.stringify({ rasterFunction: tinted ? "Hillshade Elevation Tinted" : "Slope Map" }))}&f=image`;

/** Whether a slope-map layer shows the elevation-tinted hillshade rather than slope. */
export const isTintedHillshade = (layerKey: string | null | undefined) => layerKey === "tinted";

/**
 * The D7 note, e.g. "Gently undulating terrain: slopes are below 10% across 97% of the site.
 * Steeper slopes are confined to the banks of Cobb Creek and other drainages."
 * ``nearStream`` is the share of the steep ground within 50 m of a stream, and ``names`` the
 * named streams it lies along.
 */
export function terrainNote(shares: [number, number, number], nearStream: number, names: string[], unnamedToo: boolean): string {
  const flat = shares[0];
  const pct = (s: number) => Math.round(s * 100);
  const first =
    flat >= 0.995
      ? "Gently undulating terrain: slopes are below 10% across the site."
      : flat >= 0.9
        ? `Gently undulating terrain: slopes are below 10% across ${pct(flat)}% of the site.`
        : `Varied terrain: slopes are below 10% across ${pct(flat)}% of the site.`;
  const steep = 1 - flat;
  if (steep < 0.005) return first;
  const drains = names.length
    ? `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}${unnamedToo ? " and other mapped streams" : ""}`
    : "the mapped streams";
  const share = `${pct(steep) || "<1"}% of the site`;
  let where: string;
  if (nearStream >= 0.6) where = `Steeper slopes (${share}) are confined to the banks of ${drains}.`;
  else if (nearStream >= 0.2)
    where = `Steeper slopes cover ${share}; about ${Math.round(nearStream * 10) * 10}% of that lies along ${drains} and the rest elsewhere on the site.`;
  else where = `Steeper slopes (${share}) lie away from the mapped streams.`;
  return `${first} ${where}`;
}

/**
 * The D5 note, e.g. "Slopes are below 10% across the assessment area." or "Slopes are below
 * 10% across 97% of the assessment area; 2% is 10–15% and 1% is steeper than 15%."
 */
export function slopeNote([flat, mid, steep]: [number, number, number]): string {
  const pct = (s: number) => (s > 0 && s < 0.005 ? "<1" : String(Math.round(s * 100)));
  if (flat >= 0.995) return "Slopes are below 10% across the assessment area.";
  const rest: string[] = [];
  if (mid >= 0.0005) rest.push(`${pct(mid)}% is 10–15%`);
  if (steep >= 0.0005) rest.push(`${pct(steep)}% is steeper than 15%`);
  return `Slopes are below 10% across ${pct(flat)}% of the assessment area${rest.length ? `; ${rest.join(" and ")}` : ""}.`;
}
