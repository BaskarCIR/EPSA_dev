import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { doc as firestoreDoc, getDoc } from "firebase/firestore";
import type { FeatureCollection } from "geojson";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  ChevronDown,
  CloudOff,
  Download,
  Eye,
  FileText,
  FileType2,
  FileUp,
  LayoutTemplate,
  ListTree,
  Loader2,
  Search,
  Palette,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { resetFigureFromTemplate, resetSectionFromTemplate, syncAutoLegends } from "@/components/report-builder/documentOps";
import { projectFacts } from "@/components/report-builder/projectFacts";
import { CONFLICT_BANNER, CONFLICT_BUTTON } from "@/components/report-builder/conflictStyles";
import { adjoiningParcels } from "@/components/report-builder/mapRender";
import { PagesEditor, scrollToFigure } from "@/components/report-builder/PagesEditor";
import { ProjectDetailsDialog } from "@/components/report-builder/ProjectDetailsDialog";
import { SectionsDialog } from "@/components/report-builder/SectionsDialog";
import { ExportDialog, type ExportFormat } from "@/components/report-builder/ExportDialog";
import { ThemeDialog } from "@/components/report-builder/ThemeDialog";
import { KmzImportDialog } from "@/components/report-builder/KmzImportDialog";
import { exportFileName } from "@/components/report-builder/fileName";
import { MapsReadiness } from "@/components/report-builder/MapsReadiness";
import { usePrepareMaps } from "@/components/report-builder/usePrepareMaps";
import { variableValues } from "@/components/report-builder/variables";
import { useReportDocument, type SyncStatus } from "@/components/report-builder/useReportDocument";
import { db } from "@/lib/firebase";
import { REPORT_BUILDER_PATH, reportPath } from "@/lib/cirAccess";
import {
  createReport,
  createTemplate,
  DEFAULT_TEMPLATE_BY_TYPE,
  isReportType,
  REPORT_TYPES,
  reportTypeInfo,
  type ReportType,
  describeReportBuilderError,
  fetchTemplate,
  fetchTemplates,
  renderReport,
  type AdjoiningSummary,
  type SiteParcel,
  type FileScope,
  type ReportDocument,
  type TemplateSummary,
} from "@/services/reportBuilder";
import { getAOIFeatures } from "@/utils/fileUploadHandler";

// pdf.js loads only when the preview opens.
const PdfPagesView = lazy(() => import("@/components/report-builder/PdfPagesView"));

export function StatusBadge({
  status,
  lastSyncedAt,
  error,
  textClassName,
}: {
  status: SyncStatus;
  lastSyncedAt: number | null;
  error: string | null;
  /** Classes for the words, e.g. to hide them in a narrow toolbar (the icon and tooltip stay). */
  textClassName?: string;
}) {
  const time = lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
  const content: Record<SyncStatus, { icon: ReactElement; text: string; className: string }> = {
    loading: { icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: "Loading…", className: "text-muted-foreground" },
    empty: { icon: <FileText className="h-3.5 w-3.5" />, text: "Not started", className: "text-muted-foreground" },
    synced: { icon: <CheckCircle2 className="h-3.5 w-3.5" />, text: time ? `Saved ${time}` : "Saved", className: "text-emerald-600" },
    pending: { icon: <Loader2 className="h-3.5 w-3.5" />, text: "Saved in browser", className: "text-muted-foreground" },
    syncing: { icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: "Saving…", className: "text-muted-foreground" },
    offline: { icon: <CloudOff className="h-3.5 w-3.5" />, text: "Not synced – saved in browser", className: "text-amber-600" },
    conflict: { icon: <AlertTriangle className="h-3.5 w-3.5" />, text: "Changed elsewhere", className: "text-red-600" },
    error: { icon: <AlertTriangle className="h-3.5 w-3.5" />, text: "Error", className: "text-red-600" },
  };
  const c = content[status];
  return (
    <span
      className={`flex shrink-0 items-center gap-1.5 text-xs ${c.className}`}
      title={status === "offline" && error ? `${c.text}: ${error}` : c.text}
      role="status"
      aria-label={c.text}
    >
      {c.icon}
      <span className={textClassName}>{c.text}</span>
    </span>
  );
}

/** Searchable figure list grouped by section; picking one scrolls to its page. */
export function JumpToFigure({ document: doc }: { document: ReportDocument }) {
  const [open, setOpen] = useState(false);
  // Ctrl+K / Cmd+K opens the search from anywhere in the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" role="combobox" aria-expanded={open} aria-label="Jump to figure"
          className="h-8 w-full justify-start gap-2 bg-muted/40 px-2.5 font-normal text-muted-foreground hover:bg-muted">
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 truncate text-left">Jump to figure…</span>
          <kbd className="hidden shrink-0 rounded border bg-background px-1.5 font-mono text-[10px] lg:inline">{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </Button>
      </PopoverTrigger>
      {/* The list only renders while open, so it adds nothing to each keystroke. */}
      <PopoverContent align="center" className="w-[420px] p-0">
        {/* Plain "contains" matching: the default fuzzy match also lists unrelated titles. */}
        <Command
          filter={(_value, search, keywords) =>
            (keywords ?? []).join(" ").toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
          }
        >
          <CommandInput placeholder="Search by figure number or title…" />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>No figure matches.</CommandEmpty>
            {doc.sections.map((section) => {
              const figures = doc.figures.filter((f) => f.appendix === section.key);
              if (!figures.length) return null;
              return (
                <CommandGroup key={section.key} heading={`${section.key} · ${section.title || "Untitled section"}`}>
                  {figures.map((f) => (
                    <CommandItem
                      key={f.uid}
                      value={f.uid}
                      keywords={[f.figure_id, f.title]}
                      onSelect={() => {
                        setOpen(false);
                        scrollToFigure(f.uid);
                      }}
                      className="gap-2"
                    >
                      <span className="w-10 shrink-0 font-medium tabular-nums">{f.figure_id}</span>
                      <span className="min-w-0 flex-1 truncate" title={f.title}>{f.title}</span>
                      {f.include ? null : <span className="shrink-0 text-[11px] text-muted-foreground">excluded</span>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}


function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function StartReport({ reportType, onCreate }: { reportType: ReportType; onCreate: (templateId: string) => Promise<void> }) {
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [choice, setChoice] = useState(DEFAULT_TEMPLATE_BY_TYPE[reportType]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Only templates that make this kind of report.
    fetchTemplates().then((all) => setTemplates(all.filter((t) => (t.report_type ?? "phase1_esa") === reportType)), () => setTemplates([]));
  }, [reportType]);
  const chosen = templates?.find((t) => t.id === choice);
  const info = reportTypeInfo(reportType);
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-lg bg-background p-8 shadow">
      <FileText className="mx-auto mb-3 h-8 w-8 text-sky-600" />
      <h2 className="text-center text-lg font-semibold">Start the {info.short} appendix report</h2>
      <p className="mt-1 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">{info.label}</p>
      <p className="mt-2 text-center text-sm text-muted-foreground">
        Choose a template. Its sections, figures, theme and defaults are copied into this project's report, and you can change anything afterwards.
      </p>
      <div className="mt-5 space-y-2">
        <Label className="text-xs">Template</Label>
        <Select value={choice} onValueChange={setChoice} disabled={!templates}>
          <SelectTrigger className="w-full" aria-label="Template">
            <SelectValue placeholder="Loading templates…" />
          </SelectTrigger>
          <SelectContent position="popper" sideOffset={4}>
            {(templates ?? []).map((t) => (
              <SelectItem key={t.id} value={t.id}>
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: t.theme.primary }} />
                {t.name}
                {t.builtin ? <span className="text-xs text-muted-foreground">built-in</span> : null}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {chosen ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="h-3 w-3 rounded-sm" style={{ background: chosen.theme.primary }} />
            <span className="h-3 w-3 rounded-sm" style={{ background: chosen.theme.accent }} />
            {chosen.theme.name} · {chosen.section_count} sections · {chosen.figure_count} figures
          </div>
        ) : null}
      </div>
      <div className="mt-5 flex items-center justify-between">
        <Link to={`${REPORT_BUILDER_PATH}/templates`} className="text-xs text-sky-700 hover:underline">
          Manage templates
        </Link>
        <Button disabled={busy || !templates} onClick={async () => { setBusy(true); await onCreate(choice); setBusy(false); }}>
          {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Create appendix report
        </Button>
      </div>
    </div>
  );
}

/** Switch between the project's reports (one of each type). */
/** A square icon button for the toolbar, named by its tooltip (and for screen readers). */
function ToolbarIcon({ label, onClick, asChild, children }: { label: string; onClick?: () => void; asChild?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={label} onClick={onClick} asChild={asChild}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function ReportTypeSwitch({ projectId, reportType }: { projectId: string; reportType: ReportType }) {
  const navigate = useNavigate();
  return (
    <Select value={reportType} onValueChange={(next) => navigate(reportPath(projectId, next as ReportType))}>
      <SelectTrigger
        className="h-auto w-auto shrink-0 gap-0.5 border-0 bg-transparent p-0 text-xs dark:bg-transparent dark:hover:bg-transparent font-medium text-sky-700 shadow-none hover:underline focus:ring-0 focus:ring-offset-0 dark:text-sky-400"
        aria-label="Report type"
        title={`${reportTypeInfo(reportType).label} – switch report`}
      >
        {/* Short name in the toolbar; the full names are in the list. */}
        <SelectValue>{reportTypeInfo(reportType).short}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        {REPORT_TYPES.map((t) => (
          <SelectItem key={t.key} value={t.key} className="text-xs">
            {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Each project + report type is its own editor (fresh state when switching reports). */
export default function ReportBuilderEditorPage() {
  const { projectId = "", reportType } = useParams<{ projectId: string; reportType?: string }>();
  const type: ReportType = isReportType(reportType) ? reportType : "phase1_esa";
  return <ReportEditor key={`${projectId}/${type}`} projectId={projectId} reportType={type} />;
}

function ReportEditor({ projectId, reportType }: { projectId: string; reportType: ReportType }) {
  const navigate = useNavigate();
  const report = useReportDocument(projectId, reportType);
  const { document: doc, status, update } = report;
  const scope = useMemo<FileScope>(() => ({ kind: "project", id: projectId }), [projectId]);

  const [projectName, setProjectName] = useState<string>("");
  const [projectData, setProjectData] = useState<Record<string, unknown> | null>(null);
  const [boundary, setBoundary] = useState<FeatureCollection | null>(null);
  const [preview, setPreview] = useState<{ blob: Blob | null; title: string; loading: boolean; error: string | null } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [dialog, setDialog] = useState<"details" | "theme" | "sections" | "kmz" | "save-template" | null>(null);
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Project name and site boundary from EPSA.
  useEffect(() => {
    let alive = true;
    getDoc(firestoreDoc(db, "projects", projectId))
      .then((snap) => {
        if (!alive) return;
        setProjectName((snap.data()?.projectName as string) || "Project");
        setProjectData(snap.data() ?? {});
      })
      .catch(() => alive && setProjectName("Project"));
    getAOIFeatures(projectId)
      .then((features) => {
        if (!alive) return;
        setBoundary({
          type: "FeatureCollection",
          features: features
            // Exclusion areas share this list; the boundary is everything else.
            .filter((f) => f.geometry && f.properties?.epsaFeatureType !== "exclusion")
            .map((f) => ({ type: "Feature", geometry: f.geometry, properties: { ...(f.properties ?? {}) } })) as FeatureCollection["features"],
        });
      })
      .catch(() => alive && setBoundary({ type: "FeatureCollection", features: [] }));
    return () => {
      alive = false;
    };
  }, [projectId]);

  // Once per open: automatic legends catch up with their map layers (older reports had fixed legends).
  // Keep EPSA facts (county, state, parcels …) current, so {{county}} etc. and the Census outlines follow the project.
  // Surrounding parcels (A5) from ReportAll, only when a figure maps them; feeds {{adjoining_parcels}}.
  const usesAdjoining = Boolean(
    doc?.figures.some(
      (f) =>
        f.include &&
        (f.map.layers.some((l) => l.source.kind === "adjoining-parcels") ||
          f.notes.some((n) => n.includes("{{adjoining_"))) // e.g. B2's "{{adjoining_main_cover}}"
    )
  );
  // An uploaded boundary (KMZ, drawn shape) carries no parcel records: the same parcel lookup
  // then names the parcels under it (IDs, owners, place, land cover for the notes).
  const uploadedBoundary = Boolean(boundary?.features.length && !boundary.features.some((f) => f.properties?.source === "parcel"));
  const [adjoining, setAdjoining] = useState<AdjoiningSummary | null>(null);
  const [siteParcels, setSiteParcels] = useState<SiteParcel[] | null>(null);
  useEffect(() => {
    if (!(usesAdjoining || uploadedBoundary) || !boundary?.features.length) return;
    let alive = true;
    adjoiningParcels(boundary)
      .then((collection) => {
        if (!alive) return;
        setAdjoining(collection.summary ?? null);
        setSiteParcels(collection.site_parcels ?? null);
      })
      .catch(() => undefined); // the map layer shows the error
    return () => {
      alive = false;
    };
  }, [usesAdjoining, uploadedBoundary, boundary]);

  useEffect(() => {
    if (!doc || !projectData || !boundary || status === "conflict") return;
    // Keep the last adjoining summary until a new one arrives, so the note doesn't flicker to empty.
    const facts = projectFacts(projectData, boundary, adjoining, siteParcels);
    if (!adjoining && doc.facts?.adjoining_parcels) {
      for (const key of ["adjoining_parcels", "adjoining_count", "adjoining_land_use", "adjoining_land_cover", "adjoining_main_cover"]) {
        if (doc.facts[key]) facts[key] = doc.facts[key];
      }
    }
    if (JSON.stringify(facts) !== JSON.stringify(doc.facts ?? {})) update((d) => void (d.facts = facts));
  }, [doc, projectData, boundary, adjoining, siteParcels, status, update]);

  const legendsSynced = useRef(false);
  useEffect(() => {
    if (!doc || legendsSynced.current || status === "conflict") return;
    legendsSynced.current = true;
    update((d) => void syncAutoLegends(d));
  }, [doc, status, update]);

  // Reset a figure or section to the template the report was made from.
  const templateId = doc?.template_id ?? null;
  const withTemplate = useCallback(
    async (apply: (d: ReportDocument, template: ReportDocument) => boolean, what: string) => {
      if (!templateId) return;
      try {
        const template = await fetchTemplate(templateId);
        let ok = false;
        update((d) => void (ok = apply(d, template.body)));
        if (ok) toast.success(`${what} reset to “${template.name}”`);
        else toast.error(`“${template.name}” has no matching ${what.toLowerCase()}`);
      } catch (err) {
        toast.error(await describeReportBuilderError(err));
      }
    },
    [templateId, update]
  );
  const resetFigure = useCallback(
    (uid: string) => void withTemplate((d, t) => resetFigureFromTemplate(d, uid, t), "Figure"),
    [withTemplate]
  );
  const resetSection = useCallback(
    (key: string) => void withTemplate((d, t) => resetSectionFromTemplate(d, key, t), "Section"),
    [withTemplate]
  );

  const create = async (templateId: string) => {
    try {
      const created = await createReport(projectId, reportType, templateId);
      report.open(created.document, created.version);
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    }
  };

  const openPreview = useCallback(
    async (figureUid?: string) => {
      if (!doc) return;
      const figure = figureUid ? doc.figures.find((f) => f.uid === figureUid) : null;
      setPreview({ blob: null, title: figure ? `Figure ${figure.figure_id}` : "All included figures", loading: true, error: null });
      try {
        const blob = await renderReport(projectId, reportType, doc, { figureUid });
        setPreview((p) => p && { ...p, blob, loading: false });
      } catch (err) {
        const message = await describeReportBuilderError(err);
        setPreview((p) => p && { ...p, loading: false, error: message });
      }
    },
    [doc, projectId, reportType]
  );

  const [exportFormat, setExportFormat] = useState<ExportFormat | null>(null);
  /** ``sections`` null exports every section. */
  const exportReport = async (format: ExportFormat, sections: string[] | null) => {
    if (!doc) return;
    setExportFormat(null);
    setExporting(true);
    try {
      const blob = await renderReport(projectId, reportType, doc, { download: true, format, sections: sections ?? undefined });
      downloadBlob(blob, exportFileName(doc.title_block, reportType, format, sections, projectName));
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setExporting(false);
    }
  };

  const saveAsTemplate = async () => {
    setSavingTemplate(true);
    try {
      await report.syncNow(); // the template is made from the saved report
      const created = await createTemplate({ name: templateName.trim(), fromProjectId: projectId, reportType });
      toast.success(`Template “${created.name}” created`);
      setDialog(null);
      navigate(`${REPORT_BUILDER_PATH}/templates/${created.id}`);
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setSavingTemplate(false);
    }
  };

  const included = doc ? doc.figures.filter((f) => f.include).length : 0;
  // Project values for the map fingerprints (which maps have an up-to-date picture for the PDF).
  const values = useMemo(() => (doc ? variableValues(doc) : {}), [doc?.title_block, doc?.theme, doc?.variables, doc?.facts]); // eslint-disable-line react-hooks/exhaustive-deps
  const jumpTo = (uid: string) => window.document.getElementById(`figure-${uid}`)?.scrollIntoView({ block: "start" });
  const prepareMaps = usePrepareMaps(doc, boundary, values, jumpTo);

  return (
    <div className="flex h-[calc(100vh-var(--header-height,0px))] min-h-0 flex-col bg-neutral-200 dark:bg-neutral-900">
      {/* Toolbar: where you are (left), find a figure (middle), what you can do (right). */}
      <TooltipProvider delayDuration={250}>
        <div className="@container shrink-0 border-b bg-background">
        <header className="flex h-14 items-center gap-3 px-3">
          <div className="flex min-w-32 flex-1 items-center gap-2">
            <ToolbarIcon label="All projects" asChild>
              <Link to={REPORT_BUILDER_PATH}>
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </ToolbarIcon>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold leading-tight" title={projectName}>
                {projectName || "…"}
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <ReportTypeSwitch projectId={projectId} reportType={reportType} />
                {doc ? (
                  <span className="truncate" title={doc.template_name ? `From “${doc.template_name}”` : undefined}>
                    · {included} of {doc.figures.length} pages
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {doc ? (
            <div className="hidden min-w-40 max-w-xs flex-1 @4xl:block">
              <JumpToFigure document={doc} />
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-2">
            {doc ? <MapsReadiness doc={doc} boundary={boundary} values={values} prepare={prepareMaps} onJump={scrollToFigure} /> : null}
            <StatusBadge status={status} lastSyncedAt={report.lastSyncedAt} error={report.error} textClassName="hidden @6xl:inline" />
            {status === "offline" ? (
              <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => void report.syncNow()}>
                <RefreshCw className="mr-1 h-3.5 w-3.5" /> Retry
              </Button>
            ) : null}
            {doc ? (
              <>
                {/* Report set-up: one group of icon buttons, each named in its tooltip. */}
                <div className="flex items-center rounded-md border bg-muted/30 p-0.5" role="group" aria-label="Report set-up">
                  <ToolbarIcon label="Project details" onClick={() => setDialog("details")}>
                    <ClipboardList className="h-4 w-4" />
                  </ToolbarIcon>
                  <ToolbarIcon label="Sections and page numbers" onClick={() => setDialog("sections")}>
                    <ListTree className="h-4 w-4" />
                  </ToolbarIcon>
                  <ToolbarIcon label="Theme" onClick={() => setDialog("theme")}>
                    <span className="relative">
                      <Palette className="h-4 w-4" />
                      <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-background" style={{ background: doc.theme.primary }} />
                    </span>
                  </ToolbarIcon>
                  <ToolbarIcon label="Import KMZ – add a project KMZ's folders to the figures they are named for" onClick={() => setDialog("kmz")}>
                    <FileUp className="h-4 w-4" />
                  </ToolbarIcon>
                </div>
                <Separator orientation="vertical" className="mx-1 h-6" />
                <Button variant="outline" size="sm" className="h-8" onClick={() => void openPreview()} disabled={included === 0}>
                  <Eye className="h-4 w-4 @2xl:mr-1" />
                  <span className="hidden @2xl:inline">Preview</span>
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" className="h-8" disabled={exporting}>
                      {exporting ? <Loader2 className="h-4 w-4 animate-spin @2xl:mr-1" /> : <Download className="h-4 w-4 @2xl:mr-1" />}
                      <span className="hidden @2xl:inline">Export</span>
                      <ChevronDown className="ml-1 h-3.5 w-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={included === 0} onSelect={() => setExportFormat("pdf")}>
                      <FileText className="mr-2 h-4 w-4" /> PDF (.pdf)
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={included === 0} onSelect={() => setExportFormat("docx")}>
                      <FileType2 className="mr-2 h-4 w-4" /> Microsoft Word (.docx)
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => {
                        setTemplateName(`${doc.theme.name} – ${projectName}`.slice(0, 80));
                        setDialog("save-template");
                      }}
                    >
                      <LayoutTemplate className="mr-2 h-4 w-4" /> Save as template…
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}
          </div>
        </header>
        </div>
      </TooltipProvider>

      {report.localSaveFailed ? (
        <div className="bg-amber-100 px-4 py-1.5 text-xs text-amber-900">
          This browser could not store a local copy (storage full or blocked). Edits are still saved to the server when online.
        </div>
      ) : null}

      {report.conflict ? (
        <div className={CONFLICT_BANNER}>
          <AlertTriangle className="h-4 w-4" />
          Someone else saved this report while you had unsynced edits. Which copy should be kept?
          <Button size="sm" variant="outline" className={CONFLICT_BUTTON} onClick={report.keepMine}>
            Keep my edits
          </Button>
          <Button size="sm" variant="outline" className={CONFLICT_BUTTON} onClick={report.takeServerCopy}>
            Use the saved copy
          </Button>
        </div>
      ) : null}

      {status === "loading" && !doc ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening report…
        </div>
      ) : status === "empty" ? (
        <div className="flex-1 overflow-auto">
          <StartReport reportType={reportType} onCreate={create} />
        </div>
      ) : status === "error" && !doc ? (
        <div className="mx-auto mt-16 max-w-md rounded-lg bg-background p-6 text-center text-sm text-destructive shadow" role="alert">
          {report.error ?? "The report could not be opened."}
        </div>
      ) : doc ? (
        <PagesEditor
          document={doc}
          update={update}
          scope={scope}
          projectId={projectId}
          boundary={boundary}
          onPreviewPage={(uid) => void openPreview(uid)}
          onResetFigure={templateId ? resetFigure : undefined}
        />
      ) : null}

      {doc ? (
        <>
          <ThemeDialog
            open={dialog === "theme"}
            onOpenChange={(open) => setDialog(open ? "theme" : null)}
            theme={doc.theme}
            scope={scope}
            onChange={(theme) => update((d) => void (d.theme = theme))}
          />
          <ProjectDetailsDialog
            open={dialog === "details"}
            onOpenChange={(open) => setDialog(open ? "details" : null)}
            document={doc}
            update={update}
          />
          <KmzImportDialog
            open={dialog === "kmz"}
            onOpenChange={(open) => setDialog(open ? "kmz" : null)}
            projectId={projectId}
            document={doc}
            update={update}
          />
          <SectionsDialog
            open={dialog === "sections"}
            onOpenChange={(open) => setDialog(open ? "sections" : null)}
            document={doc}
            update={update}
            onResetSection={templateId ? resetSection : undefined}
            onJump={(key) => {
              const first = doc.figures.find((f) => f.appendix === key);
              if (first) scrollToFigure(first.uid);
            }}
          />
        </>
      ) : null}

      {doc ? (
        <ExportDialog
          doc={doc}
          format={exportFormat}
          onOpenChange={(open) => !open && setExportFormat(null)}
          onExport={(format, sections) => void exportReport(format, sections)}
          boundary={boundary}
          values={values}
          onPrepare={(sections) => void prepareMaps.start(sections)}
          onJump={scrollToFigure}
          reportType={reportType}
          projectName={projectName}
        />
      ) : null}

      <Dialog open={dialog === "save-template"} onOpenChange={(open) => setDialog(open ? "save-template" : null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              Copies this report's theme, sections, figures, legends, notes and map layers into a new template. Project details,
              map pictures and uploaded KMZ files stay with this project.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">Template name</Label>
            <Input value={templateName} maxLength={80} onChange={(e) => setTemplateName(e.target.value)} autoFocus />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button>
            <Button disabled={!templateName.trim() || savingTemplate} onClick={() => void saveAsTemplate()}>
              {savingTemplate ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null} Create template
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="flex h-[92vh] max-w-[96vw] flex-col sm:max-w-[min(1500px,96vw)]">
          <DialogHeader>
            <DialogTitle>Preview – {preview?.title}</DialogTitle>
            <DialogDescription>Exactly as the PDF will print. Maps show the last saved picture of each map.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto rounded bg-neutral-200 p-4 dark:bg-neutral-800">
            {preview?.loading ? (
              <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Building the PDF…
              </div>
            ) : preview?.error ? (
              <p className="text-sm text-destructive">{preview.error}</p>
            ) : preview?.blob ? (
              <Suspense fallback={<Loader2 className="mx-auto h-5 w-5 animate-spin" />}>
                <PdfPagesView file={preview.blob} />
              </Suspense>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
