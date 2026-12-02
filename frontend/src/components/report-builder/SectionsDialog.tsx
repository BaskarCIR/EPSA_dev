import { useState } from "react";
import { ArrowDown, ArrowUp, Crosshair, ListTree, Plus, RotateCcw, Trash2 } from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ReportDocument } from "@/services/reportBuilder";
import { confirmAction } from "./confirm";
import { addFigure, addSection, figureCounts, moveSection, refitMaps, removeSection, renameSectionKey } from "./documentOps";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  document: ReportDocument;
  readOnly?: boolean;
  update: (edit: (draft: ReportDocument) => void) => void;
  onJump?: (sectionKey: string) => void;
  /** Put a section back to its template version (reports made from a template only). */
  onResetSection?: (sectionKey: string) => void;
}

function KeyInput({ value, onCommit }: { value: string; onCommit: (key: string) => boolean }) {
  const [text, setText] = useState(value);
  return (
    <Input
      value={text}
      maxLength={4}
      className="h-8 w-14 text-center font-semibold uppercase"
      aria-label="Section letter"
      onChange={(e) => setText(e.target.value.toUpperCase())}
      onBlur={() => {
        if (text !== value && !onCommit(text)) setText(value);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** Add, rename, reorder and remove sections (appendices). */
export function SectionsDialog({ open, onOpenChange, document: doc, readOnly, update, onJump, onResetSection }: Props) {
  const counts = figureCounts(doc);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListTree className="h-5 w-5" /> Sections and page numbers
          </DialogTitle>
          <DialogDescription>
            Each section is an appendix with its own figures. Removing a section removes its figures.
          </DialogDescription>
        </DialogHeader>
        <fieldset disabled={readOnly} className="flex items-center justify-between gap-3 rounded border bg-muted/30 p-2 text-sm">
          <label htmlFor="first-page" className="min-w-0">
            <span className="font-medium">First page number</span>
            <span className="block text-xs text-muted-foreground">The appendices start at this page number; the rest follow on.</span>
          </label>
          <Input
            id="first-page"
            type="number"
            min={1}
            max={9999}
            value={doc.start_page}
            className="h-8 w-20 shrink-0"
            onChange={(e) => update((draft) => void (draft.start_page = Math.min(9999, Math.max(1, Number(e.target.value) || 1))))}
          />
        </fieldset>
        <fieldset disabled={readOnly} className="space-y-2">
          {doc.sections.map((section, index) => {
            const count = counts.get(section.key) ?? 0;
            return (
              <div key={section.key} className="flex items-center gap-2 rounded border p-2">
                <KeyInput
                  value={section.key}
                  onCommit={(key) => {
                    let ok = false;
                    update((d) => void (ok = renameSectionKey(d, section.key, key)));
                    return ok;
                  }}
                />
                <Input
                  value={section.title}
                  maxLength={120}
                  className="h-8 flex-1 text-sm"
                  aria-label={`Section ${section.key} title`}
                  onChange={(e) =>
                    update((d) => {
                      const s = d.sections.find((x) => x.key === section.key);
                      if (s) s.title = e.target.value;
                    })
                  }
                />
                <button type="button" className="w-20 shrink-0 text-xs text-sky-700 hover:underline disabled:text-muted-foreground"
                  disabled={!onJump || count === 0} onClick={() => { onJump?.(section.key); onOpenChange(false); }}>
                  {count} figure{count === 1 ? "" : "s"}
                </button>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Add a figure to this section" title="Add a figure"
                  onClick={() => update((d) => void addFigure(d, section.key))}>
                  <Plus className="h-4 w-4" />
                </Button>
                {onResetSection ? (
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Reset section ${section.key} to the template`}
                    title="Reset to template"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: `Reset section ${section.key} to the template?`,
                        description: `Its ${count} figure${count === 1 ? "" : "s"} are replaced by the template's version, including maps, legends and notes. Edits you made in this section are lost.`,
                        confirmLabel: "Reset section",
                        destructive: true,
                      });
                      if (ok) onResetSection(section.key);
                    }}>
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                ) : null}
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Move section up" disabled={index === 0}
                  onClick={() => update((d) => moveSection(d, section.key, -1))}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Move section down" disabled={index === doc.sections.length - 1}
                  onClick={() => update((d) => moveSection(d, section.key, 1))}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={`Remove section ${section.key}`}
                  disabled={doc.sections.length === 1}
                  onClick={async () => {
                    const ok =
                      count === 0 ||
                      (await confirmAction({
                        title: `Remove section ${section.key}?`,
                        description: `Its ${count} figure${count === 1 ? "" : "s"} are removed from the report.`,
                        confirmLabel: "Remove section",
                        destructive: true,
                      }));
                    if (ok) update((d) => removeSection(d, section.key));
                  }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={() => update((d) => void addSection(d))} disabled={doc.sections.length >= 40}>
              <Plus className="mr-1 h-4 w-4" /> Add section
            </Button>
            <Button
              variant="outline"
              size="sm"
              title="Frame every map again as a new report would: on the site, its search ring, county or state"
              onClick={async () => {
                const ok = await confirmAction({
                  title: "Refit all maps to the project?",
                  description:
                    "Every map is framed again as a new report would be: site maps close in on the boundary, land cover, imagery and topo with a little ground around it, search figures on their ring (wider when nothing was found within it), regional maps on the county or state. Zooming and panning you did by hand is lost; uploaded map pictures are not changed.",
                  confirmLabel: "Refit maps",
                });
                if (!ok) return;
                let count = 0;
                update((d) => void (count = refitMaps(d)));
                toast.success(count ? `Refitted ${count} map${count === 1 ? "" : "s"} to the project` : "Every map is already framed by default");
              }}
            >
              <Crosshair className="mr-1 h-4 w-4" /> Refit all maps to the project
            </Button>
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}

export default SectionsDialog;
