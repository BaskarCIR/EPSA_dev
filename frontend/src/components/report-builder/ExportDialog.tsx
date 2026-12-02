import { useEffect, useMemo, useState } from "react";
import type { FeatureCollection } from "geojson";
import { AlertTriangle, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ReportDocument, ReportType } from "@/services/reportBuilder";
import { exportSections } from "./documentOps";
import { mapIssues } from "./mapStatus";
import { MapIssueList } from "./MapsReadiness";
import { exportFileName } from "./fileName";

export type ExportFormat = "pdf" | "docx";

const FORMAT_NAME: Record<ExportFormat, string> = { pdf: "PDF", docx: "Word" };

/**
 * Choose which appendix sections to export. Pages keep their numbers in the whole report, so a
 * section exported on its own drops straight into the full report; the contents page lists
 * only the chosen sections.
 */
export function ExportDialog({
  doc,
  format,
  onOpenChange,
  onExport,
  boundary,
  values,
  onPrepare,
  onJump,
  reportType,
  projectName,
}: {
  doc: ReportDocument;
  reportType: ReportType;
  /** EPSA project name, used when the title block has none. */
  projectName: string;
  format: ExportFormat | null;
  onOpenChange: (open: boolean) => void;
  /** ``null`` for every section. */
  onExport: (format: ExportFormat, sections: string[] | null) => void;
  boundary: FeatureCollection | null;
  values: Record<string, string>;
  /** Prepare the maps of these sections (open each page so its picture is saved). */
  onPrepare: (sections: Set<string>) => void;
  onJump: (uid: string) => void;
}) {
  const sections = useMemo(() => exportSections(doc), [doc]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(sections.map((s) => s.key)));
  // Every section is ticked each time the dialog opens.
  useEffect(() => {
    if (format) setChosen(new Set(sections.map((s) => s.key)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format]);

  const picked = sections.filter((s) => chosen.has(s.key));
  const pages = picked.reduce((n, s) => n + s.pages, 0);
  const all = picked.length === sections.length;
  // Maps whose picture is missing, out of date or blocked by a failed layer, in the chosen sections.
  const issues = mapIssues(doc, boundary, values, chosen);
  const failed = issues.filter((i) => i.state === "failed").length;
  const toggle = (key: string, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <Dialog open={format !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>Export {format ? FORMAT_NAME[format] : ""}</DialogTitle>
          <DialogDescription>
            Choose the appendix sections to export. Pages keep their page numbers from the full report.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {picked.length} of {sections.length} sections · {pages} page{pages === 1 ? "" : "s"}
          </span>
          <span className="flex gap-1">
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setChosen(new Set(sections.map((s) => s.key)))}>
              Select all
            </Button>
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setChosen(new Set())}>
              Clear
            </Button>
          </span>
        </div>
        <div className="max-h-[50vh] space-y-1 overflow-y-auto rounded-md border p-2">
          {sections.map((s) => (
            <label key={s.key} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
              <Checkbox className="mt-0.5" checked={chosen.has(s.key)} onCheckedChange={(v) => toggle(s.key, v === true)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{s.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {s.pages} page{s.pages === 1 ? "" : "s"}
                  {(() => {
                    const n = issues.filter((i) => i.appendix === s.key).length;
                    return n ? ` · ${n} map${n === 1 ? "" : "s"} not ready` : "";
                  })()}
                </span>
              </span>
            </label>
          ))}
        </div>
        <div className="space-y-1.5 rounded-md border p-2.5 text-xs">
          <div className="text-muted-foreground">File name</div>
          <div className="break-words font-medium">
            {exportFileName(doc.title_block, reportType, format ?? "pdf", all ? null : picked.map((s) => s.key), projectName)}
          </div>
        </div>
        {issues.length ? (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {issues.length} map{issues.length === 1 ? " is" : "s are"} not ready
                {failed ? ` (${failed} with a layer that failed to load)` : ""}. Exported now, {issues.length === 1 ? "it shows" : "they show"} the
                last saved picture, or a blank frame where none was saved.
              </span>
            </div>
            <div className="max-h-40 overflow-y-auto bg-background">
              <MapIssueList issues={issues} onJump={(uid) => { onOpenChange(false); onJump(uid); }} max={20} />
            </div>
          </div>
        ) : null}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {issues.length ? (
            <Button variant="outline" disabled={!picked.length} onClick={() => { onOpenChange(false); onPrepare(chosen); }}>
              Prepare these maps
            </Button>
          ) : null}
          <Button disabled={!picked.length || !format} onClick={() => format && onExport(format, all ? null : picked.map((s) => s.key))}>
            <Download className="mr-1 h-4 w-4" /> {issues.length ? "Export anyway" : `Export ${pages} page${pages === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
