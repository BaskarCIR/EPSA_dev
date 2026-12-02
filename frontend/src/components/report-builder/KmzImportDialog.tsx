/**
 * Import one project KMZ into the whole report: each folder named for a figure ("A1 …", "E4 …")
 * becomes a layer on that figure. The user checks the matches, places or skips the rest, and the
 * file is uploaded once for all of them.
 */
import { useRef, useState } from "react";
import { CheckCircle2, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { describeReportBuilderError, uploadReportFile, type ReportDocument } from "@/services/reportBuilder";
import { applyKmzImport, planKmzImport, type FolderPlan } from "./kmzImport";
import { readKmz } from "./mapLayers";

const SKIP = "skip";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  document: ReportDocument;
  update: (edit: (draft: ReportDocument) => void) => void;
}

export function KmzImportDialog({ open, onOpenChange, projectId, document: doc, update }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [plans, setPlans] = useState<FolderPlan[] | null>(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setFile(null);
    setPlans(null);
    if (fileRef.current) fileRef.current.value = "";
  };
  const close = (next: boolean) => {
    if (saving) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const read = async (picked: File | undefined) => {
    if (!picked) return;
    setReading(true);
    setPlans(null);
    try {
      const { collection, folders } = await readKmz(picked, picked.name);
      if (!collection.features.length) throw new Error("The file has no map features");
      if (!folders.length) throw new Error("The file has no folders. Add it to a figure from that figure's Layers panel.");
      setFile(picked);
      setPlans(planKmzImport(folders, doc.figures));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "The file could not be read");
      reset();
    } finally {
      setReading(false);
    }
  };

  const chosen = plans?.filter((p) => p.figureUid) ?? [];
  const figureCount = new Set(chosen.map((p) => p.figureUid)).size;

  const importNow = async () => {
    if (!file || !chosen.length) return;
    setSaving(true);
    try {
      const uploaded = await uploadReportFile(projectId, file, file.name);
      let added = 0;
      update((d) => void (added = applyKmzImport(d, chosen, uploaded)));
      toast.success(
        added
          ? `Added ${added} layer${added > 1 ? "s" : ""} to ${figureCount} figure${figureCount > 1 ? "s" : ""}`
          : "Those folders are already on their figures"
      );
      setSaving(false);
      close(false);
    } catch (err) {
      toast.error(err instanceof Error && !("isAxiosError" in err) ? err.message : await describeReportBuilderError(err));
      setSaving(false);
    }
  };

  const setFigure = (index: number, uid: string) =>
    setPlans((list) => list && list.map((p, i) => (i === index ? { ...p, figureUid: uid === SKIP ? null : uid, auto: false } : p)));

  const matched = plans?.filter((p) => p.auto).length ?? 0;
  // The file's own top folder (usually the project) is on every row: leave it out of the breadcrumbs.
  const rootName = plans?.length && plans.every((p) => p.folder.names.length > 1 && p.folder.names[0] === plans[0].folder.names[0]) ? 1 : 0;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import project KMZ</DialogTitle>
          <DialogDescription>
            Upload one KMZ for the whole report. Folders named for a figure (for example “A1 Regional Location Map” or
            “E4 NWI Map”) go to that figure as a layer; check the matches and place or skip the other folders.
          </DialogDescription>
        </DialogHeader>

        <input ref={fileRef} type="file" accept=".kmz,.kml" className="hidden" onChange={(e) => void read(e.target.files?.[0])} />
        {!plans ? (
          <button
            type="button"
            disabled={reading}
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-sm text-muted-foreground transition-colors hover:border-sky-600/60 hover:bg-muted/40"
          >
            {reading ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileUp className="h-6 w-6" />}
            {reading ? "Reading the file… a whole-project KMZ can take a few seconds" : "Choose a KMZ or KML file"}
          </button>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate" title={file?.name}>
                {file?.name}
              </span>
              <span className="shrink-0">
                {matched} of {plans.length} folders matched to figures
              </span>
            </div>
            <div className="max-h-[55vh] overflow-y-auto rounded-md border">
              <table className="w-full table-fixed text-sm">
                <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">KMZ folder</th>
                    <th className="w-20 px-2 py-2 text-right font-medium">Features</th>
                    <th className="w-[19rem] px-3 py-2 text-left font-medium">Add to figure</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {plans.map((plan, i) => (
                    <tr key={plan.folder.path} className={plan.figureUid ? "" : "text-muted-foreground"}>
                      <td className="px-3 py-1.5">
                        <div className="flex items-center gap-1.5">
                          {plan.auto ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Matched by name" /> : null}
                          <span className="truncate" title={plan.folder.names.join(" › ")}>
                            {plan.folder.names[plan.folder.names.length - 1]}
                          </span>
                        </div>
                        {plan.folder.names.length - 1 > rootName ? (
                          <div className="truncate pl-5 text-[11px] text-muted-foreground">{plan.folder.names.slice(rootName, -1).join(" › ")}</div>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{plan.folder.count}</td>
                      <td className="px-3 py-1.5">
                        <Select value={plan.figureUid ?? SKIP} onValueChange={(uid) => setFigure(i, uid)}>
                          <SelectTrigger className="h-8 w-full text-xs [&>span]:truncate">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="max-h-72">
                            <SelectItem value={SKIP} className="text-xs text-muted-foreground">
                              Don’t add
                            </SelectItem>
                            {doc.figures.map((f) => (
                              <SelectItem key={f.uid} value={f.uid} className="text-xs">
                                {f.figure_id} – {f.title}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Picture overlays in the file (e.g. scanned topo maps) are not imported. Each layer can be recoloured or
              removed later in its figure’s Layers panel.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {plans ? (
            <Button variant="ghost" disabled={saving} onClick={reset}>
              Choose another file
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" disabled={saving} onClick={() => close(false)}>
              Cancel
            </Button>
            <Button disabled={!chosen.length || saving} onClick={() => void importNow()}>
              {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              {chosen.length ? `Add to ${figureCount} figure${figureCount > 1 ? "s" : ""}` : "Add to figures"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
