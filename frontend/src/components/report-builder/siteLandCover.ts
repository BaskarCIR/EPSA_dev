/**
 * NLCD land cover inside the site only (Wetland Delineation B1 "Existing Land Cover"): EPSA's
 * NLCD 2025 picture of the site's extent, cleared outside the project boundary, with the acres
 * of each class within the site counted from its pixels.
 */
import { area as turfArea } from "@turf/turf";
import type { FeatureCollection } from "geojson";
import type { LegendItem } from "@/services/reportBuilder";
import { fetchGeoserver, GEOSERVER_BASE_URL } from "@/lib/geoserver";
import { NLCD_CLASSES } from "./mapLayers";
import { sitePolygons, toLngLat, toMerc } from "./slope";

const ACRE_M2 = 4046.8564224;
const BY_RGB = new Map(NLCD_CLASSES.map((c) => [Number.parseInt(c.color.slice(1), 16), c.code] as const));

export interface SiteLandCover {
  /** PNG data URL of the land cover inside the site (clear outside). */
  url: string;
  /** Corners: top-left, top-right, bottom-right, bottom-left (lng, lat). */
  coordinates: [number, number][];
  /** Per NLCD class on the site: its share of the site (0–1) and acres, largest first. */
  classes: { code: number; label: string; color: string; share: number; acres: number }[];
}

const cache = new Map<string, Promise<SiteLandCover | null>>();

export function siteLandCover(boundary: FeatureCollection): Promise<SiteLandCover | null> {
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
      // About 5 m per pixel (NLCD is 30 m), so the cells keep sharp edges; at most 1200 px a side.
      const scale = Math.max((x1 - x0) / 1200, (y1 - y0) / 1200, 5);
      const width = Math.max(1, Math.round((x1 - x0) / scale));
      const height = Math.max(1, Math.round((y1 - y0) / scale));
      const bbox = [x0, y0, x1, y1].map((v) => v.toFixed(1)).join(",");
      const url =
        `${GEOSERVER_BASE_URL}/wms?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.0` +
        "&LAYERS=epsa:Annual_NLCD_LndCov_2025_CU_C1V2&STYLES=epsa:usa_land_cover&FORMAT=image/png&TRANSPARENT=true" +
        `&WIDTH=${width}&HEIGHT=${height}&SRS=EPSG:3857&BBOX=${bbox}`;
      const response = await fetchGeoserver(url);
      if (!response.ok) throw new Error(`Land cover service answered ${response.status}`);
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      if (!g) return null;
      g.imageSmoothingEnabled = false;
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
      const counts = new Map<number, number>();
      let total = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 250) continue; // outside the site, or an edge pixel
        const code = BY_RGB.get((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (code === undefined) continue;
        total++;
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
      const siteAcres = turfArea(boundary) / ACRE_M2;
      const classes = NLCD_CLASSES.filter((c) => counts.has(c.code))
        .map((c) => {
          const share = total ? (counts.get(c.code) ?? 0) / total : 0;
          return { code: c.code, label: c.label, color: c.color, share, acres: share * siteAcres };
        })
        .sort((a, b) => b.share - a.share);
      return {
        url: canvas.toDataURL("image/png"),
        coordinates: [toLngLat([x0, y1]), toLngLat([x1, y1]), toLngLat([x1, y0]), toLngLat([x0, y0])],
        classes,
      };
    })();
    found.catch(() => cache.delete(key));
    cache.set(key, found);
  }
  return found;
}

/** Legend rows for the classes on the site (at least 0.1% of it, as in the note), largest first. */
export function siteLandCoverLegend(found: SiteLandCover): LegendItem[] {
  return found.classes.filter((c) => c.share >= 0.001).map((c) => ({ label: c.label, kind: "fill", color: c.color, fill: c.color }));
}

/**
 * The B1 note, e.g. "NLCD 2025 land cover within the site: Grassland/Herbaceous 120.3 ac (46%);
 * Cultivated Crops 80.1 ac (31%); …".
 */
export function siteLandCoverNote(found: SiteLandCover): string {
  const shown = found.classes.filter((c) => c.share >= 0.001);
  if (!shown.length) return "";
  const parts = shown.map((c) => `${c.label} ${c.acres.toFixed(1)} ac (${(c.share * 100).toFixed(c.share < 0.01 ? 1 : 0)}%)`);
  const text = `NLCD 2025 land cover within the site: ${parts.join("; ")}.`;
  return text.length > 400 ? text.slice(0, 397) + "…" : text;
}
