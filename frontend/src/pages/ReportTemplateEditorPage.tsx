import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, ClipboardList, Copy, ListTree, Loader2, Lock, Palette, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { syncAutoLegends } from "@/components/report-builder/documentOps";
import { CONFLICT_BANNER, CONFLICT_BUTTON } from "@/components/report-builder/conflictStyles";
import { PagesEditor } from "@/components/report-builder/PagesEditor";
import { ProjectDetailsDialog } from "@/components/report-builder/ProjectDetailsDialog";
import { SectionsDialog } from "@/components/report-builder/SectionsDialog";
import { ThemeDialog } from "@/components/report-builder/ThemeDialog";
import { useTemplateDocument } from "@/components/report-builder/useReportDocument";
import { JumpToFigure, StatusBadge } from "@/pages/ReportBuilderEditorPage";
import { REPORT_BUILDER_PATH } from "@/lib/cirAccess";
import { createTemplate, describeReportBuilderError, type FileScope, type ReportDocument } from "@/services/reportBuilder";

/** Edit a template the same way as a report: every figure page in place, plus theme and sections. */
export default function ReportTemplateEditorPage() {
  const { templateId = "" } = useParams<{ templateId: string }>();
  const navigate = useNavigate();
  const template = useTemplateDocument(templateId);
  const { document: draft, status } = template;
  const readOnly = Boolean(draft?.builtin);
  const scope = useMemo<FileScope>(() => ({ kind: "template", id: templateId }), [templateId]);
  const [dialog, setDialog] = useState<"details" | "theme" | "sections" | null>(null);
  const [cloning, setCloning] = useState(false);

  const templateUpdate = template.update;
  // The page editor edits the body; built-in templates can't be changed.
  const updateBody = useCallback(
    (edit: (body: ReportDocument) => void) => {
      if (!readOnly) templateUpdate((d) => edit(d.body));
    },
    [readOnly, templateUpdate]
  );

  // Once per open: automatic legends catch up with their default map layers.
  const legendsSynced = useRef(false);
  useEffect(() => {
    if (!draft || readOnly || legendsSynced.current || status === "conflict") return;
    legendsSynced.current = true;
    updateBody((b) => void syncAutoLegends(b));
  }, [draft, readOnly, status, updateBody]);

  const clone = async () => {
    if (!draft) return;
    setCloning(true);
    try {
      const created = await createTemplate({
        name: `${draft.name} (copy)`.slice(0, 80),
        description: draft.description,
        cloneFrom: templateId,
      });
      toast.success("Copy created – you can edit it now");
      navigate(`${REPORT_BUILDER_PATH}/templates/${created.id}`);
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setCloning(false);
    }
  };

  const body = draft?.body ?? null;

  return (
    <div className="flex h-[calc(100vh-var(--header-height,0px))] min-h-0 flex-col bg-neutral-200 dark:bg-neutral-900">
      <div className="flex flex-wrap items-center gap-2 border-b bg-background px-4 py-2">
        <Button asChild variant="ghost" size="sm" className="px-2">
          <Link to={`${REPORT_BUILDER_PATH}/templates`}>
            <ArrowLeft className="mr-1 h-4 w-4" /> Templates
          </Link>
        </Button>
        {draft ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Input
              value={draft.name}
              maxLength={80}
              disabled={readOnly}
              aria-label="Template name"
              className="h-8 max-w-sm font-semibold"
              onChange={(e) => templateUpdate((d) => void (d.name = e.target.value))}
            />
            <Input
              value={draft.description}
              maxLength={300}
              disabled={readOnly}
              placeholder="Description"
              aria-label="Template description"
              className="hidden h-8 max-w-md text-xs lg:block"
              onChange={(e) => templateUpdate((d) => void (d.description = e.target.value))}
            />
          </div>
        ) : (
          <div className="flex-1" />
        )}
        <div className="flex flex-wrap items-center gap-2">
          {readOnly ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Lock className="h-3.5 w-3.5" /> Built-in (read-only)
            </span>
          ) : (
            <StatusBadge status={status} lastSyncedAt={template.lastSyncedAt} error={template.error} />
          )}
          {status === "offline" ? (
            <Button variant="ghost" size="sm" onClick={() => void template.syncNow()}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" /> Retry
            </Button>
          ) : null}
          {body ? (
            <>
              <JumpToFigure document={body} />
              <Button variant="outline" size="sm" onClick={() => setDialog("details")}>
                <ClipboardList className="mr-1 h-4 w-4" /> Project details
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDialog("sections")}>
                <ListTree className="mr-1 h-4 w-4" /> Sections
              </Button>
              <Button variant="outline" size="sm" onClick={() => setDialog("theme")}>
                <span className="mr-1.5 h-3.5 w-3.5 rounded-sm border" style={{ background: body.theme.primary }} />
                <Palette className="mr-1 h-4 w-4" /> Theme
              </Button>
              <Button size="sm" variant={readOnly ? "default" : "outline"} disabled={cloning} onClick={() => void clone()}>
                {cloning ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Copy className="mr-1 h-4 w-4" />} Clone
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {readOnly ? (
        <div className="border-b bg-sky-50 px-4 py-1.5 text-xs text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          This is a built-in template. Clone it to change the theme, sections or figures.
        </div>
      ) : (
        <div className="border-b bg-background/60 px-4 py-1.5 text-xs text-muted-foreground">
          Edit figure titles, legends, notes, map information and title-block defaults on the pages. Default map layers are set with
          <strong> Layers</strong> on each map. Project name and date are filled in when a report is created.
        </div>
      )}

      {template.conflict ? (
        <div className={CONFLICT_BANNER}>
          <AlertTriangle className="h-4 w-4" />
          Someone else saved this template while you had unsynced edits.
          <Button size="sm" variant="outline" className={CONFLICT_BUTTON} onClick={template.keepMine}>Keep my edits</Button>
          <Button size="sm" variant="outline" className={CONFLICT_BUTTON} onClick={template.takeServerCopy}>Use the saved copy</Button>
        </div>
      ) : null}

      {status === "loading" && !body ? (
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening template…
        </div>
      ) : status === "error" && !body ? (
        <div className="mx-auto mt-16 max-w-md rounded-lg bg-background p-6 text-center text-sm text-destructive shadow" role="alert">
          {template.error ?? "The template could not be opened."}
        </div>
      ) : body ? (
        <PagesEditor document={body} update={updateBody} scope={scope} projectId={null} boundary={null} readOnly={readOnly} />
      ) : null}

      {body ? (
        <>
          <ThemeDialog
            open={dialog === "theme"}
            onOpenChange={(open) => setDialog(open ? "theme" : null)}
            theme={body.theme}
            scope={scope}
            readOnly={readOnly}
            onChange={(theme) => updateBody((b) => void (b.theme = theme))}
          />
          <ProjectDetailsDialog
            open={dialog === "details"}
            onOpenChange={(open) => setDialog(open ? "details" : null)}
            document={body}
            readOnly={readOnly}
            isTemplate
            update={updateBody}
          />
          <SectionsDialog
            open={dialog === "sections"}
            onOpenChange={(open) => setDialog(open ? "sections" : null)}
            document={body}
            readOnly={readOnly}
            update={updateBody}
          />
        </>
      ) : null}
    </div>
  );
}
