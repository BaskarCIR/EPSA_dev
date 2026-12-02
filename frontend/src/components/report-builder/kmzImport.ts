/**
 * One project KMZ for a whole report: its folders are matched to the report's figures by the
 * figure number at the start of the folder name ("A1 Regional Location Map" -> A1, "Figure E4 …"
 * -> E4), and each matched folder becomes a layer on that figure.
 */
import type { LegendItem, MapLayer, ReportDocument } from "@/services/reportBuilder";
import { isLegendAuto, KMZ_FOLDER_KEY, newLayerId, type KmzFolder } from "./mapLayers";

/** Colours for the imported folders' layers, one each. */
export const IMPORT_COLOURS = ["#FFD500", "#00B0F0", "#FF3B30", "#34C759", "#AF52DE", "#FF9500", "#FF2D92", "#5AC8FA", "#A2845E", "#FFFFFF"];

/** The figure number a folder name starts with ("D6.1 …", "Figure A2 - …"), upper-cased; null if none. */
export function figureIdOf(folderName: string): string | null {
  const m = /^\s*(?:fig(?:ure)?\.?\s*)?([A-Z]\d{1,2}(?:\.\d{1,2})?)(?=$|[\s:–—-])/i.exec(folderName);
  return m ? m[1].toUpperCase() : null;
}

export interface FolderPlan {
  folder: KmzFolder;
  /** Figure uid the folder goes to; null = not added. */
  figureUid: string | null;
  /** Matched by its name (not chosen by hand). */
  auto: boolean;
}

/**
 * Which folder goes to which figure. A folder named for a figure of the report goes to it (its
 * sub-folders come with it, so they are not listed separately); other folders are listed for the
 * user to place, unless they sit inside a matched folder.
 */
export function planKmzImport(folders: KmzFolder[], figures: ReportDocument["figures"]): FolderPlan[] {
  const byId = new Map(figures.map((f) => [f.figure_id.toUpperCase(), f.uid]));
  const plans: FolderPlan[] = [];
  const matchedPaths: string[] = [];
  const insideMatched = (path: string) => matchedPaths.some((p) => path.startsWith(`${p}.`));
  for (const folder of folders) {
    if (insideMatched(folder.path)) continue;
    const id = figureIdOf(folder.names[folder.names.length - 1]);
    const uid = id ? byId.get(id) ?? null : null;
    if (uid) matchedPaths.push(folder.path);
    plans.push({ folder, figureUid: uid, auto: Boolean(uid) });
  }
  // Container folders (the whole project, "APPENDIX A …") hold matched figures: leave them out.
  const kept = plans.filter((p) => p.figureUid || !matchedPaths.some((m) => m.startsWith(`${p.folder.path}.`)));
  // An unmatched folder already brings its sub-folders ("D6 …" > "Trinity"): list it once.
  return kept.filter((p) => p.figureUid || !kept.some((q) => q !== p && p.folder.path.startsWith(`${q.folder.path}.`)));
}

/**
 * Adds a layer per planned folder to its figure, under the project boundary so the boundary
 * stays on top. A figure that already shows the same folder of a file with the same name keeps
 * it (importing again adds nothing twice). Returns how many layers were added.
 */
export function applyKmzImport(
  doc: ReportDocument,
  plans: FolderPlan[],
  file: { file_id: string; file_name: string }
): number {
  let added = 0;
  plans.forEach((plan, i) => {
    const figure = plan.figureUid ? doc.figures.find((f) => f.uid === plan.figureUid) : null;
    if (!figure) return;
    const key = `${KMZ_FOLDER_KEY}${plan.folder.path}`;
    if (figure.map.layers.some((l) => l.source.kind === "kmz" && l.source.layer_key === key && l.source.file_name === file.file_name)) return;
    const name = plan.folder.names[plan.folder.names.length - 1].slice(0, 80);
    const layer: MapLayer = {
      id: newLayerId(),
      name,
      visible: true,
      color: IMPORT_COLOURS[i % IMPORT_COLOURS.length],
      fill: null,
      opacity: 1,
      line_width: 2,
      source: { kind: "kmz", file_id: file.file_id, file_name: file.file_name, layer_key: key },
    };
    const boundaryAt = figure.map.layers.findIndex((l) => l.source.kind === "project-boundary");
    figure.map.layers.splice(boundaryAt < 0 ? figure.map.layers.length : boundaryAt, 0, layer);
    // An automatic legend follows the map; a hand-made one gets a row while there is room.
    if (!isLegendAuto(figure) && figure.legend.length < 16) {
      const row: LegendItem = { label: name, kind: "line", color: layer.color, fill: null };
      figure.legend.push(row);
    }
    added++;
  });
  return added;
}
