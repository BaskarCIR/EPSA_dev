import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Loader2, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { confirmAction, ConfirmHost } from "@/components/report-builder/confirm";
import { ThemeLogo } from "@/components/report-builder/FigurePage";
import { ReportBuilderTabs } from "@/pages/ReportBuilderPage";
import { REPORT_BUILDER_PATH } from "@/lib/cirAccess";
import {
  createTemplate,
  deleteTemplate,
  describeReportBuilderError,
  fetchTemplates,
  REPORT_TYPES,
  reportTypeInfo,
  type ReportType,
  type TemplateSummary,
} from "@/services/reportBuilder";

function TemplateCard({
  template,
  onClone,
  onDelete,
}: {
  template: TemplateSummary;
  onClone: () => void;
  onDelete: () => void;
}) {
  const t = template.theme;
  const href = `${REPORT_BUILDER_PATH}/templates/${encodeURIComponent(template.id)}`;
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border bg-card">
      {/* Miniature of the page header in the template's theme */}
      <Link to={href} className="block bg-white p-3 hover:opacity-90" aria-label={`Open ${template.name}`}>
        <div className="flex h-20 items-center justify-between gap-2 rounded-sm px-3" style={{ border: `2px solid ${t.primary}` }}>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-bold" style={{ color: t.primary }}>Figure A1: Site Location</div>
            <div className="truncate text-[10px] font-bold uppercase text-neutral-600">Appendix A</div>
            <div className="mt-1 flex gap-1">
              <span className="h-2 w-8 rounded-sm" style={{ background: t.primary }} />
              <span className="h-2 w-8 rounded-sm" style={{ background: t.accent }} />
              <span className="h-2 w-8 rounded-sm border" style={{ background: t.label_fill }} />
            </div>
          </div>
          <div className="flex h-12 w-24 shrink-0 items-center justify-center">
            <ThemeLogo theme={t} scope={template.builtin ? null : { kind: "template", id: template.id }} fontSize="11px" />
          </div>
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-2 border-t p-3">
        <div className="flex items-start gap-2">
          <Link to={href} className="flex-1 font-medium leading-tight hover:underline">{template.name}</Link>
          {template.builtin ? (
            <Badge variant="secondary" className="shrink-0">
              <Lock className="mr-1 h-3 w-3" /> Built-in
            </Badge>
          ) : null}
        </div>
        <Badge variant="outline" className="w-fit text-[10px] font-medium">{reportTypeInfo(template.report_type).label}</Badge>
        {template.description ? <p className="line-clamp-2 text-xs text-muted-foreground">{template.description}</p> : null}
        <p className="text-xs text-muted-foreground">
          {template.theme.name} · {template.section_count} section{template.section_count === 1 ? "" : "s"} · {template.figure_count} figure
          {template.figure_count === 1 ? "" : "s"}
          {template.updated_at ? ` · updated ${new Date(template.updated_at).toLocaleDateString()}` : ""}
        </p>
        <div className="mt-auto flex gap-1 pt-1">
          <Button asChild variant="outline" size="sm" className="h-8">
            <Link to={href}>
              <Pencil className="mr-1 h-3.5 w-3.5" /> {template.builtin ? "View" : "Edit"}
            </Link>
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={onClone}>
            <Copy className="mr-1 h-3.5 w-3.5" /> Clone
          </Button>
          {!template.builtin ? (
            <Button variant="ghost" size="sm" className="ml-auto h-8 text-destructive" onClick={onDelete} aria-label={`Delete ${template.name}`}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Report templates: built-in ones to start from, and the team's own (white-label) templates. */
export default function ReportTemplatesPage() {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cloning, setCloning] = useState<{
    source: TemplateSummary | null;
    name: string;
    description: string;
    /** The kind of report a new (blank) template makes; a clone keeps its source's. */
    reportType: ReportType;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Show all templates, or only those for one report type. */
  const [typeFilter, setTypeFilter] = useState<ReportType | "all">("all");

  const load = useCallback(() => {
    fetchTemplates().then(
      (list) => {
        setTemplates(list);
        setError(null);
      },
      async (err) => setError(await describeReportBuilderError(err))
    );
  }, []);
  useEffect(load, [load]);

  const create = async () => {
    if (!cloning) return;
    setBusy(true);
    try {
      const created = await createTemplate({
        name: cloning.name.trim(),
        description: cloning.description.trim(),
        cloneFrom: cloning.source?.id ?? "builtin-blank",
        reportType: cloning.source ? undefined : cloning.reportType,
      });
      toast.success(`Template “${created.name}” created`);
      navigate(`${REPORT_BUILDER_PATH}/templates/${created.id}`);
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (template: TemplateSummary) => {
    const ok = await confirmAction({
      title: `Delete the template “${template.name}”?`,
      description: "Reports already made from it are not affected.",
      confirmLabel: "Delete template",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteTemplate(template.id);
      toast.success("Template deleted");
      load();
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    }
  };

  const shown = (templates ?? []).filter((t) => typeFilter === "all" || (t.report_type ?? "phase1_esa") === typeFilter);
  const builtins = shown.filter((t) => t.builtin);
  const own = shown.filter((t) => !t.builtin);
  const cloneOf = (t: TemplateSummary) => ({
    source: t,
    name: `${t.name} (copy)`.slice(0, 80),
    description: t.description,
    reportType: t.report_type ?? "phase1_esa",
  });

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-8">
      <ConfirmHost />
      <ReportBuilderTabs active="templates" />
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">Templates</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            A template sets the theme (company name, colours, logo), the sections and the figures a new report starts with.
            Clone one to make a white-label version for another company.
          </p>
        </div>
        <Button onClick={() => setCloning({ source: null, name: "", description: "", reportType: typeFilter === "all" ? "phase1_esa" : typeFilter })}>
          <Plus className="mr-1 h-4 w-4" /> New template
        </Button>
      </div>

      {error ? (
        <div className="mb-4 rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {error}
        </div>
      ) : null}

      {templates === null && !error ? (
        <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading templates…
        </div>
      ) : templates ? (
        <>
          <div className="mb-5 flex flex-wrap gap-1.5" role="group" aria-label="Report type">
            {([{ key: "all", short: "All report types" }, ...REPORT_TYPES] as { key: ReportType | "all"; short: string }[]).map((t) => (
              <Button key={t.key} size="sm" className="h-7 text-xs" variant={typeFilter === t.key ? "default" : "outline"}
                onClick={() => setTypeFilter(t.key)}>
                {t.short}
              </Button>
            ))}
          </div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Your templates</h2>
          {own.length === 0 ? (
            <div className="mb-8 rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
              No templates yet. Clone a built-in template below, or start from <strong>New template</strong>.
            </div>
          ) : (
            <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {own.map((t) => (
                <TemplateCard key={t.id} template={t}
                  onClone={() => setCloning(cloneOf(t))}
                  onDelete={() => void remove(t)} />
              ))}
            </div>
          )}
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Built-in</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {builtins.map((t) => (
              <TemplateCard key={t.id} template={t}
                onClone={() => setCloning(cloneOf(t))}
                onDelete={() => undefined} />
            ))}
          </div>
        </>
      ) : null}

      <Dialog open={cloning !== null} onOpenChange={(open) => !open && setCloning(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{cloning?.source ? "Clone template" : "New template"}</DialogTitle>
            <DialogDescription>
              {cloning?.source
                ? `Starts as a copy of “${cloning.source.name}”. You can then change its theme, sections and figures.`
                : "Starts from the blank white-label template: one section, one figure and a neutral theme."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Report type</Label>
              {cloning?.source ? (
                <p className="text-sm">{reportTypeInfo(cloning.reportType).label}</p>
              ) : (
                <Select value={cloning?.reportType ?? "phase1_esa"}
                  onValueChange={(value) => setCloning((c) => c && { ...c, reportType: value as ReportType })}>
                  <SelectTrigger className="w-full" aria-label="Report type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" sideOffset={4}>
                    {REPORT_TYPES.map((t) => (
                      <SelectItem key={t.key} value={t.key}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Name</Label>
              <Input value={cloning?.name ?? ""} maxLength={80} autoFocus placeholder="e.g. Acme Renewables – ESA appendices"
                onChange={(e) => setCloning((c) => c && { ...c, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Description (optional)</Label>
              <Textarea value={cloning?.description ?? ""} maxLength={300} rows={2}
                onChange={(e) => setCloning((c) => c && { ...c, description: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCloning(null)}>Cancel</Button>
            <Button disabled={busy || !cloning?.name.trim()} onClick={() => void create()}>
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Create and edit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
