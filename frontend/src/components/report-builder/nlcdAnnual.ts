/**
 * USGS Annual NLCD land cover for a chosen year, 1985–2024 (Appendix C "Historical Development
 * and Land-Use – 1985 …").
 *
 * Drawn from the USDA Forest Service's copy of Annual NLCD Collection 1.1 on GeoPlatform, a
 * time-enabled image service that allows browser access. Its colour function gives each
 * class the standard NLCD colour, the same ones the 2025 layer uses, so the legend and the
 * class shares are read from the picture the same way.
 */
import type { MapLayer } from "@/services/reportBuilder";
import { NLCD_CLASSES } from "./mapLayers";

export const NLCD_ANNUAL_SERVICE = "https://imagery.geoplatform.gov/iipp/rest/services/Vegetation/USFS_EDW_NLCD_Landcover_CONUS/ImageServer";
export const NLCD_FIRST_YEAR = 1985;
export const NLCD_LAST_YEAR = 2024;

export const isNlcdYearLayer = (layer: MapLayer) => layer.source.kind === "nlcd-year";
export const nlcdLayerYear = (layer: MapLayer) => Number(layer.source.layer_key) || NLCD_LAST_YEAR;

const RENDERING = encodeURIComponent(JSON.stringify({ rasterFunction: "NLCDLC_AttTbl1" }));
/** The service stores one map per year; any instant within the year picks it. */
const yearTime = (year: number) => Date.UTC(year, 5, 1);

/** exportImage URL for an EPSG:3857 box ("{bbox-epsg-3857}" for map tiles). */
export function nlcdYearImageUrl(year: number, bbox3857: string, width: number, height: number): string {
  return (
    `${NLCD_ANNUAL_SERVICE}/exportImage?bbox=${bbox3857}&bboxSR=3857&imageSR=3857&size=${width},${height}` +
    `&format=png&transparent=true&time=${yearTime(year)}&renderingRule=${RENDERING}&interpolation=RSP_NearestNeighbor&f=image`
  );
}

export const nlcdYearTiles = (year: number) => nlcdYearImageUrl(year, "{bbox-epsg-3857}", 512, 512);

/**
 * Woodland as solid green, everything else clear: the NLCD forest (41–43) and woody wetland
 * (90) classes of ``year``, for a "Tree Canopy" layer over imagery (C6). The tree-canopy
 * raster tints every pixel, even bare fields, so it hid the imagery.
 */
export function woodlandTiles(year: number, color = "#228B22"): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));
  const rule = {
    rasterFunction: "Colormap",
    rasterFunctionArguments: {
      Colormap: [[1, r, g, b]],
      Raster: {
        rasterFunction: "Remap",
        rasterFunctionArguments: { InputRanges: [41, 44, 90, 91], OutputValues: [1, 1], AllowUnmatched: false },
        outputPixelType: "U8",
      },
    },
  };
  return (
    `${NLCD_ANNUAL_SERVICE}/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512` +
    `&format=png&transparent=true&time=${yearTime(year)}&renderingRule=${encodeURIComponent(JSON.stringify(rule))}` +
    "&interpolation=RSP_NearestNeighbor&f=image"
  );
}

/** How the note names a class: "cultivated crops", "grassland", "low-intensity development". */
function className(label: string): string {
  const dev = /^Developed, (\w+) Intensity$/.exec(label);
  if (dev) return `${dev[1].toLowerCase()}-intensity development`;
  const special: Record<string, string> = {
    "Developed, Open Space": "developed open space",
    "Grassland/Herbaceous": "grassland",
    "Barren Land (Rock/Sand/Clay)": "barren land",
    "Perennial Ice/Snow": "ice and snow",
    "Emergent Herbaceous Wetlands": "emergent wetlands",
  };
  return special[label] ?? label.toLowerCase();
}

// Farmland and grassland together: land moving between crops and grazing is still agricultural use.
const AGRICULTURE = new Set([71, 81, 82]); // grassland, pasture/hay, cultivated crops
const DEVELOPED = new Set([21, 22, 23, 24]);
const pct = (share: number) => Math.round(share * 100);
const sumOf = (shares: Map<number, number>, codes: Set<number>) =>
  [...shares.entries()].filter(([c]) => codes.has(c)).reduce((n, [, s]) => n + s, 0);

/**
 * The C5 note, e.g. "Map extent: 48% cultivated crops and 42% grassland in 1985." Later years
 * add how agriculture and development changed since ``baseline`` (the earliest year).
 */
export function annualLandCoverText(
  shares: Map<number, number>,
  year: number,
  baseline?: { year: number; shares: Map<number, number> } | null
): string {
  const whole = [...shares.values()].reduce((a, b) => a + b, 0);
  if (whole <= 0) return "";
  const norm = new Map([...shares.entries()].map(([c, s]) => [c, s / whole]));
  const labels = new Map(NLCD_CLASSES.map((c) => [c.code, c.label]));
  const ranked = [...norm.entries()].sort((a, b) => b[1] - a[1]);
  let main = ranked.filter(([, s]) => s >= 0.1).slice(0, 3);
  if (!main.length) main = ranked.slice(0, 1);
  const parts = main.map(([code, s]) => `${pct(s)}% ${className(labels.get(code) ?? "other")}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  let text = `Map extent: ${list} in ${year}.`;

  if (baseline && baseline.year < year) {
    const baseWhole = [...baseline.shares.values()].reduce((a, b) => a + b, 0);
    if (baseWhole > 0) {
      const base = new Map([...baseline.shares.entries()].map(([c, s]) => [c, s / baseWhole]));
      const [agNow, agThen] = [pct(sumOf(norm, AGRICULTURE)), pct(sumOf(base, AGRICULTURE))];
      const [devNow, devThen] = [pct(sumOf(norm, DEVELOPED)), pct(sumOf(base, DEVELOPED))];
      const changes: string[] = [];
      if (Math.abs(agNow - agThen) >= 5) changes.push(`farmland and grassland ${agNow > agThen ? "rose" : "fell"} from ${agThen}% to ${agNow}%`);
      if (Math.abs(devNow - devThen) >= 3) changes.push(`developed land ${devNow > devThen ? "rose" : "fell"} from ${devThen}% to ${devNow}%`);
      text += changes.length
        ? ` Since ${baseline.year}, ${changes.join(" and ")}.`
        : ` Agricultural use has been stable since ${baseline.year}.`;
    }
  }
  return text;
}
