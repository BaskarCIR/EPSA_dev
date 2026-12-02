import { useState } from "react";
import { Check, ClipboardList, Copy, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ReportDocument, TitleBlock } from "@/services/reportBuilder";
import { FACT_LABELS } from "./projectFacts";
import { BUILTIN_VARIABLES, keyForLabel } from "./variables";

const MAX_LENGTH: Partial<Record<keyof TitleBlock, number>> = {
  project: 80,
  client: 40,
  location: 80,
  date: 20,
  revision: 12,
  prepared_by: 20,
  checked_by: 20,
};
const MAX_VARIABLES = 30;

function Token({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  const token = `{{${name}}}`;
  return (
    <button
      type="button"
      className="inline-flex shrink-0 items-center gap-1 rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
      title="Copy, then paste into any text on a page"
      onClick={() => {
        void navigator.clipboard?.writeText(token).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {token}
      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  document: ReportDocument;
  readOnly?: boolean;
  /** Template editor: values here are defaults for new reports. */
  isTemplate?: boolean;
  update: (edit: (draft: ReportDocument) => void) => void;
}

/** Values shared by every page: change them here and every page (and the PDF) updates. */
export function ProjectDetailsDialog({ open, onOpenChange, document: doc, readOnly, isTemplate, update }: Props) {
  const variables = doc.variables ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5" /> Project details
          </DialogTitle>
          <DialogDescription>
            {isTemplate
              ? "Defaults for reports made from this template. Project, location and date are filled in for each project."
              : "Set once for the whole report. The title block on every page uses these, and any page text can include a value by typing its name in double braces, e.g. {{client}}."}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={readOnly} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {BUILTIN_VARIABLES.map((v) => (
              <div key={v.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs">{v.label}</Label>
                  <Token name={v.key} />
                </div>
                {v.field === "company" ? (
                  <Input value={doc.theme.name} disabled aria-label="Company (from the theme)" />
                ) : (
                  <Input
                    value={String(doc.title_block[v.field] ?? "")}
                    maxLength={MAX_LENGTH[v.field]}
                    aria-label={v.label}
                    onChange={(e) => update((d) => void ((d.title_block as unknown as Record<string, string>)[v.field] = e.target.value))}
                  />
                )}
                {v.hint ? <p className="text-[11px] text-muted-foreground">{v.hint}</p> : null}
              </div>
            ))}
          </div>

          {Object.keys(doc.facts ?? {}).length ? (
            <div className="space-y-2 border-t pt-3">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">From EPSA</Label>
              <p className="text-[11px] text-muted-foreground">
                Read from the project and its parcels; kept up to date. Add a variable with the same name below to override one.
              </p>
              <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                {Object.entries(doc.facts ?? {}).map(([key, value]) => (
                  <div key={key} className="flex min-w-0 items-center gap-2 text-xs">
                    <span className="w-24 shrink-0 text-muted-foreground">{FACT_LABELS[key] ?? key}</span>
                    <span className="min-w-0 flex-1 truncate" title={value}>{value}</span>
                    <Token name={key} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your variables</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={variables.length >= MAX_VARIABLES}
                onClick={() =>
                  update((d) => {
                    const list = (d.variables ??= []);
                    list.push({ key: keyForLabel("New value", list.map((x) => x.key)), label: "New value", value: "" });
                  })
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Add variable
              </Button>
            </div>
            {variables.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Add values used in several places, such as site acreage, capacity or the APN, then use them in titles and notes.
              </p>
            ) : null}
            {variables.map((v, i) => (
              <div key={v.key} className="flex items-center gap-2">
                <Input
                  value={v.label}
                  maxLength={40}
                  placeholder="Name"
                  aria-label="Variable name"
                  className="w-40"
                  onChange={(e) =>
                    update((d) => {
                      const item = d.variables?.[i];
                      if (item) item.label = e.target.value;
                    })
                  }
                  onBlur={() =>
                    // The {{key}} follows the name until the variable is used, so keep it stable once set.
                    update((d) => {
                      const item = d.variables?.[i];
                      if (!item || !item.label.trim()) return;
                      const others = (d.variables ?? []).filter((_, j) => j !== i).map((x) => x.key);
                      const wanted = keyForLabel(item.label, others);
                      if (item.key.startsWith("new_value") && wanted !== item.key) item.key = wanted;
                    })
                  }
                />
                <Input
                  value={v.value}
                  maxLength={200}
                  placeholder="Value"
                  aria-label={`Value of ${v.label}`}
                  className="flex-1"
                  onChange={(e) =>
                    update((d) => {
                      const item = d.variables?.[i];
                      if (item) item.value = e.target.value;
                    })
                  }
                />
                <Token name={v.key} />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive"
                  aria-label={`Remove ${v.label}`}
                  onClick={() => update((d) => void d.variables?.splice(i, 1))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
        </fieldset>
        {readOnly ? <p className="text-xs text-muted-foreground">Built-in templates can't be changed. Clone it to make your own.</p> : null}
      </DialogContent>
    </Dialog>
  );
}

export default ProjectDetailsDialog;
