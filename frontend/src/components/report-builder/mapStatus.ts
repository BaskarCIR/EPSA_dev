/**
 * Whether each figure's export picture is ready, and what its map is doing right now.
 *
 * The PDF uses a picture of each live map, taken by the editor. A picture records the
 * fingerprint of the map it shows (``snapshot_key``), so a figure's state is known even when its
 * page is not open: ready, changed since the picture (needs refreshing), never saved, or a layer
 * failed to load (no picture is saved then). While a map is open it also reports what it is
 * doing (loading layers, saving the picture), shared here for the page bar and the toolbar.
 */
import { useSyncExternalStore } from "react";
import type { FeatureCollection } from "geojson";
import type { FigureMap, ReportDocument, ReportFigure } from "@/services/reportBuilder";
import { usedValuesKey } from "./mapLayers";

/** What the export picture depends on; a new picture is taken when this changes. */
export function snapshotKey(map: FigureMap, boundary: FeatureCollection | null, valuesKey: string): string {
  return JSON.stringify([map.view, map.layers, boundary ? boundary.features.length : 0, valuesKey]);
}

/** A short fingerprint of a snapshot key (two FNV-1a hashes, 16 hex digits). */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

/** The fingerprint of a figure map as it is now. */
export function currentKey(map: FigureMap, boundary: FeatureCollection | null, values: Record<string, string>): string {
  return fingerprint(snapshotKey(map, boundary, usedValuesKey(map.layers, values)));
}

export type MapState =
  | "ready" // the picture shows the map as it is
  | "stale" // the map changed since the picture: open the page to refresh it
  | "missing" // no picture yet
  | "failed" // a layer could not be loaded the last time (no picture saved)
  | "uploaded" // an uploaded image or PDF fills the frame
  | "no-image"; // image mode with nothing uploaded

export function mapState(figure: Pick<ReportFigure, "map">, boundary: FeatureCollection | null, values: Record<string, string>): MapState {
  const map = figure.map;
  if (map.mode === "image") return map.image_file_id ? "uploaded" : "no-image";
  if (map.load_errors?.length) return "failed";
  if (!map.snapshot_file_id) return "missing";
  // Pictures saved before fingerprints were kept are taken as they are.
  if (map.snapshot_key && boundary && map.snapshot_key !== currentKey(map, boundary, values)) return "stale";
  return "ready";
}

/** States that need the user's attention before an export. */
export const NOT_READY: ReadonlySet<MapState> = new Set<MapState>(["stale", "missing", "failed", "no-image"]);

export interface MapIssue {
  uid: string;
  figureId: string;
  appendix: string;
  title: string;
  state: MapState;
  errors: string[];
}

/** Included figures whose map is not ready for export, in report order. */
export function mapIssues(doc: ReportDocument, boundary: FeatureCollection | null, values: Record<string, string>, sections?: Set<string> | null): MapIssue[] {
  return doc.figures
    .filter((f) => f.include && (!sections || sections.has(f.appendix)))
    .map((f) => ({ uid: f.uid, figureId: f.figure_id, appendix: f.appendix, title: f.title, state: mapState(f, boundary, values), errors: f.map.load_errors ?? [] }))
    .filter((i) => NOT_READY.has(i.state));
}

export const STATE_TEXT: Record<MapState, string> = {
  ready: "Map ready",
  stale: "Map changed – needs refresh",
  missing: "Map not saved yet",
  failed: "Layer failed to load",
  uploaded: "Uploaded image",
  "no-image": "No image uploaded",
};

// ------------------------------------------------------------------ live activity

export type MapActivity = "loading" | "saving" | null;

const activity = new Map<string, MapActivity>();
const listeners = new Set<() => void>();
let version = 0;

/** Called by an open map: what it is doing now (null when idle). */
export function setMapActivity(uid: string, state: MapActivity): void {
  if ((activity.get(uid) ?? null) === state) return;
  if (state) activity.set(uid, state);
  else activity.delete(uid);
  version++;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What one figure's map is doing now. */
export function useMapActivity(uid: string): MapActivity {
  return useSyncExternalStore(subscribe, () => activity.get(uid) ?? null);
}

/** How many open maps are loading or saving (re-renders when that changes). */
export function useBusyMaps(): number {
  useSyncExternalStore(subscribe, () => version);
  return activity.size;
}

/** The activity of a figure now (outside React, e.g. while preparing all maps). */
export const mapActivityOf = (uid: string): MapActivity => activity.get(uid) ?? null;

/**
 * The backend says the file does not exist: its JSON 404, not a proxy's HTML 404 page (nginx
 * once answered every .jpg URL itself) or a storage failure (502), which must not forget a
 * picture that is still there.
 */
export const isMissingFile = (err: unknown) => {
  const response = (err as { response?: { status?: number; headers?: Record<string, unknown> } } | null)?.response;
  return response?.status === 404 && String(response.headers?.["content-type"] ?? "").includes("application/json");
};
