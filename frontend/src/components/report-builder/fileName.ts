/**
 * File names for exported reports: the date, the project and the report type, e.g.
 *
 *   261127 - USS Rock Island - Phase I ESA.pdf
 *   261127 - USS Rock Island - Wetland Delineation (Appendices C, D).pdf
 *
 * The date is the report date (title block) or today.
 */
import { REPORT_TYPES, type ReportType, type TitleBlock } from "@/services/reportBuilder";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "YYMMDD" from a title-block date ("26-Nov-2026", "2026-11-26", "11/26/2026", "Nov 26, 2026"), else from ``today``. */
export function fileDate(text: string, today: Date = new Date()): string {
  const t = text.trim();
  let y: number | null = null;
  let m: number | null = null;
  let d: number | null = null;
  let hit: RegExpMatchArray | null;
  if ((hit = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, m, d] = [+hit[1], +hit[2], +hit[3]];
  else if ((hit = t.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})$/))) [d, m, y] = [+hit[1], MONTHS.indexOf(hit[2].toLowerCase()) + 1, +hit[3]];
  else if ((hit = t.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})$/))) [m, d, y] = [MONTHS.indexOf(hit[1].toLowerCase()) + 1, +hit[2], +hit[3]];
  else if ((hit = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [m, d, y] = [+hit[1], +hit[2], +hit[3]];
  const valid = y && m && d && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  const [yy, mm, dd] = valid ? [y!, m!, d!] : [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  return `${String(yy % 100).padStart(2, "0")}${String(mm).padStart(2, "0")}${String(dd).padStart(2, "0")}`;
}

/** Characters Windows and macOS don't allow in file names, removed. */
const safe = (text: string) => text.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();

export function exportFileName(
  tb: TitleBlock,
  reportType: ReportType,
  format: string,
  sections: string[] | null = null,
  projectName = "",
  today: Date = new Date()
): string {
  const project = safe(tb.project || projectName) || "Project";
  const type = REPORT_TYPES.find((t) => t.key === reportType)?.short ?? "Report";
  const part = sections?.length ? ` (Appendi${sections.length > 1 ? "ces" : "x"} ${sections.join(", ")})` : "";
  return `${fileDate(tb.date ?? "", today)} - ${project} - ${type}${part}.${format}`;
}
