import type { ReportDocument, ReportFigure, Section } from "@/services/reportBuilder";
import { DEFAULT_BASEMAP, isLegendAuto, legendFromLayers, classRowsInLegend, sameLegend } from "./mapLayers";

/** Edits on a report or template body. Each changes ``doc`` in place (it is already a draft copy). */

const uid = () => crypto.randomUUID().replace(/-/g, "");

/** Next free figure number in a section: A1, A2 … (ignores odd IDs such as "C2.3"). */
export function nextFigureId(doc: ReportDocument, sectionKey: string): string {
  const pattern = new RegExp(`^${sectionKey}(\\d+)`, "i");
  let max = 0;
  for (const f of doc.figures) {
    if (f.appendix !== sectionKey) continue;
    const m = pattern.exec(f.figure_id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${sectionKey}${max + 1}`;
}

function blankFigure(doc: ReportDocument, sectionKey: string): ReportFigure {
  return {
    uid: uid(),
    figure_id: nextFigureId(doc, sectionKey),
    title: "New figure",
    appendix: sectionKey,
    include: true,
    legend: [{ label: "Project Boundary", kind: "fill", color: "#C00000", fill: null }],
    legend_auto: true,
    notes: [],
    map_information: {
      assessment_type: "Desktop Screening Only",
      coordinate_system: "NAD83 / UTM Zone 14N",
      coordinate_note: "Coordinate system to be verified against the source GIS data",
    },
    map: {
      mode: "live",
      view: { bearing: 0, basemap: DEFAULT_BASEMAP },
      layers: [
        {
          id: uid(),
          name: "Project Boundary",
          source: { kind: "project-boundary" },
          visible: true,
          color: "#C00000",
          fill: null,
          opacity: 1,
          line_width: 2.5,
        },
      ],
      image_pdf_page: 1,
    },
  };
}

/** Insert after ``afterUid``, or at the end of the section. Returns the new uid. */
export function addFigure(doc: ReportDocument, sectionKey: string, afterUid?: string): string {
  const figure = blankFigure(doc, sectionKey);
  let index = afterUid ? doc.figures.findIndex((f) => f.uid === afterUid) + 1 : 0;
  if (!afterUid || index === 0) {
    const last = doc.figures.map((f) => f.appendix).lastIndexOf(sectionKey);
    index = last >= 0 ? last + 1 : sectionInsertIndex(doc, sectionKey);
  }
  doc.figures.splice(index, 0, figure);
  return figure.uid;
}

/** Where a section's first figure goes so figures stay in section order. */
function sectionInsertIndex(doc: ReportDocument, sectionKey: string): number {
  const order = doc.sections.map((s) => s.key);
  const rank = order.indexOf(sectionKey);
  const after = doc.figures.findIndex((f) => order.indexOf(f.appendix) > rank);
  return after === -1 ? doc.figures.length : after;
}

export function duplicateFigure(doc: ReportDocument, figureUid: string): string | null {
  const index = doc.figures.findIndex((f) => f.uid === figureUid);
  if (index < 0) return null;
  const copy: ReportFigure = structuredClone(doc.figures[index]);
  copy.uid = uid();
  copy.figure_id = nextFigureId(doc, copy.appendix);
  copy.title = `${copy.title} (copy)`.slice(0, 120);
  copy.map.layers = copy.map.layers.map((l) => ({ ...l, id: uid() }));
  copy.map.snapshot_file_id = null; // the copy gets its own picture
  doc.figures.splice(index + 1, 0, copy);
  return copy.uid;
}

export function removeFigure(doc: ReportDocument, figureUid: string): void {
  doc.figures = doc.figures.filter((f) => f.uid !== figureUid);
}

export function moveFigure(doc: ReportDocument, figureUid: string, delta: -1 | 1): void {
  const index = doc.figures.findIndex((f) => f.uid === figureUid);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= doc.figures.length) return;
  if (doc.figures[target].appendix !== doc.figures[index].appendix) return; // stay inside the section
  const [figure] = doc.figures.splice(index, 1);
  doc.figures.splice(target, 0, figure);
}

/** Next unused single letter, then A1…, for a new section. */
export function nextSectionKey(doc: ReportDocument): string {
  const used = new Set(doc.sections.map((s) => s.key.toUpperCase()));
  for (const letter of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.has(letter)) return letter;
  let n = 1;
  while (used.has(`S${n}`)) n++;
  return `S${n}`;
}

/** Adds a section with one blank figure. Returns the section key. */
export function addSection(doc: ReportDocument, title?: string): string {
  const key = nextSectionKey(doc);
  doc.sections.push({ key, title: title ?? `Appendix ${key} – New section` });
  addFigure(doc, key);
  return key;
}

/**
 * Forgets the saved view of every live map (not uploaded pictures), so each is framed again by
 * the current rules: on the site, or on the layer it is fitted to (search ring, county, state).
 * Returns how many maps were reset.
 */
export function refitMaps(doc: ReportDocument): number {
  let count = 0;
  for (const figure of doc.figures) {
    const view = figure.map.view;
    if (figure.map.mode !== "live" || (view.center == null && view.zoom == null)) continue;
    view.center = null;
    view.zoom = null;
    count++;
  }
  return count;
}

/** Removes a section and every figure in it. */
export function removeSection(doc: ReportDocument, key: string): void {
  doc.sections = doc.sections.filter((s) => s.key !== key);
  doc.figures = doc.figures.filter((f) => f.appendix !== key);
}

/** Moves a section and keeps figures grouped in section order. */
export function moveSection(doc: ReportDocument, key: string, delta: -1 | 1): void {
  const index = doc.sections.findIndex((s) => s.key === key);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= doc.sections.length) return;
  const [section] = doc.sections.splice(index, 1);
  doc.sections.splice(target, 0, section);
  sortFiguresBySection(doc);
}

/** Change a section's key; its figures follow (and figure IDs starting with the old key are renamed). */
export function renameSectionKey(doc: ReportDocument, oldKey: string, newKey: string): boolean {
  const key = newKey.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,4}$/.test(key) || doc.sections.some((s) => s.key === key)) return false;
  const section = doc.sections.find((s) => s.key === oldKey);
  if (!section) return false;
  section.key = key;
  for (const f of doc.figures) {
    if (f.appendix !== oldKey) continue;
    f.appendix = key;
    if (f.figure_id.toUpperCase().startsWith(oldKey.toUpperCase())) f.figure_id = key + f.figure_id.slice(oldKey.length);
  }
  return true;
}

export function sortFiguresBySection(doc: ReportDocument): void {
  const rank = new Map(doc.sections.map((s, i) => [s.key, i]));
  doc.figures = doc.figures
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (rank.get(a.f.appendix) ?? 999) - (rank.get(b.f.appendix) ?? 999) || a.i - b.i)
    .map(({ f }) => f);
}

/**
 * Bring every automatic legend in line with its map's layers (e.g. after a
 * report opens, or after layers change). Returns how many legends changed.
 */
export function syncAutoLegends(doc: ReportDocument): number {
  let changed = 0;
  for (const f of doc.figures) {
    if (!isLegendAuto(f)) continue;
    // Land-cover and crop classes come from the live map; keep the ones already listed.
    const next = legendFromLayers(f.map.layers, {}, classRowsInLegend(f.map.layers, f.legend));
    if (!sameLegend(next, f.legend)) {
      f.legend = next;
      changed++;
    }
    f.legend_auto = true;
  }
  return changed;
}

export function figureCounts(doc: ReportDocument): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of doc.figures) counts.set(f.appendix, (counts.get(f.appendix) ?? 0) + 1);
  return counts;
}

// --------------------------------------------------------------------------- export

/** A figure that would export with the "Map image" placeholder. */
export const hasNoMap = (f: ReportDocument["figures"][number]) =>
  f.map.mode === "image" ? !f.map.image_file_id : !f.map.snapshot_file_id;

export interface ExportSection {
  key: string;
  label: string;
  pages: number;
  missing: string[];
}

/** The sections with included pages, in report order. */
export function exportSections(doc: ReportDocument): ExportSection[] {
  return doc.sections
    .map((s) => {
      const figures = doc.figures.filter((f) => f.include && f.appendix === s.key);
      const title = s.title.trim();
      return {
        key: s.key,
        label: !title ? `Appendix ${s.key}` : /^appendix/i.test(title) ? title : `Appendix ${s.key} – ${title}`,
        pages: figures.length,
        missing: figures.filter(hasNoMap).map((f) => f.figure_id),
      };
    })
    .filter((s) => s.pages > 0);
}

export type { Section };

// --------------------------------------------------------------------------- reset from template

/** A fresh copy of a template figure for this report: new layer ids, no saved map view or picture. */
function freshCopy(source: ReportFigure): ReportFigure {
  const copy: ReportFigure = structuredClone(source);
  const renamed = new Map<string, string>();
  copy.map.layers = copy.map.layers.map((l) => {
    const id = uid();
    renamed.set(l.id, id);
    return { ...l, id };
  });
  copy.map.view = {
    ...copy.map.view,
    center: null,
    zoom: null,
    fit_to: copy.map.view.fit_to ? renamed.get(copy.map.view.fit_to) ?? null : null,
  };
  copy.map.snapshot_file_id = null;
  copy.map.width_m = null;
  return copy;
}

/** Put one figure back to its template version (matched by figure number); keeps its place and Include. */
export function resetFigureFromTemplate(doc: ReportDocument, figureUid: string, template: ReportDocument): boolean {
  const index = doc.figures.findIndex((f) => f.uid === figureUid);
  if (index < 0) return false;
  const current = doc.figures[index];
  const source = template.figures.find((f) => f.figure_id === current.figure_id);
  if (!source) return false;
  doc.figures[index] = { ...freshCopy(source), uid: current.uid, include: current.include, appendix: current.appendix };
  return true;
}

/** Replace a section's figures (and title) with the template's version of that section. */
export function resetSectionFromTemplate(doc: ReportDocument, key: string, template: ReportDocument): boolean {
  const sourceFigures = template.figures.filter((f) => f.appendix === key);
  const sourceSection = template.sections.find((s) => s.key === key);
  if (!sourceSection || sourceFigures.length === 0) return false;
  const section = doc.sections.find((s) => s.key === key);
  if (section) section.title = sourceSection.title;
  else doc.sections.push({ ...sourceSection });
  const first = doc.figures.findIndex((f) => f.appendix === key);
  const replacement = sourceFigures.map((f) => ({ ...freshCopy(f), uid: uid() }));
  doc.figures = doc.figures.filter((f) => f.appendix !== key);
  doc.figures.splice(first >= 0 ? first : doc.figures.length, 0, ...replacement);
  sortFiguresBySection(doc);
  return true;
}
