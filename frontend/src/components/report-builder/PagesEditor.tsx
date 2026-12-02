import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import type { FeatureCollection } from "geojson";
import { ArrowDown, ArrowUp, Copy, Eye, MoreHorizontal, Plus, RotateCcw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { contentsOf, type FileScope, type ReportDocument, type ReportFigure } from "@/services/reportBuilder";
import { confirmAction, ConfirmHost } from "./confirm";
import { addFigure, duplicateFigure, moveFigure, removeFigure } from "./documentOps";
import { FigurePage, PAGE_H, PAGE_W } from "./FigurePage";
import { ContentsPageView } from "./ContentsPage";
import { computePageNumbers, CONTENTS_UID, PageNumberContext, PageNumberStore, usePageNumber } from "./pageNumbers";
import { usePageInUrl } from "./usePageInUrl";
import { MapStatusChip } from "./MapStatusChip";
import { variableValues } from "./variables";

/** "Page 43" / "Not in the report" above a page; updates on renumbering without redrawing the page. */
function PageStatus({ uid, include }: { uid: string; include: boolean }) {
  const pageNumber = usePageNumber(uid);
  return <span>{include ? "Page " + pageNumber : "Not in the report"}</span>;
}

const MAX_SCALE = 1.7;

/**
 * Let the browser skip style, layout and paint for pages that are off screen.
 * The editor holds ~70 pages (~9,000 elements); without this, anything that
 * restyles the document (every dialog, menu and popover sets pointer-events on
 * <body>) recalculated all of them: 250 ms to over a second per click. The
 * placeholder size is a page plus its header row; "auto" then remembers the
 * real size once a page has been drawn, so the scrollbar stays steady.
 */
const OFFSCREEN_SKIP: CSSProperties = {
  contentVisibility: "auto",
  containIntrinsicSize: `auto calc(var(--s) * ${PAGE_H}px + 40px)`,
};

/** Mounts the page's live map only while the page is near the screen. */
function NearScreen({ root, children }: { root: HTMLElement | null; children: (near: boolean) => ReactElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root, rootMargin: "150px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);
  return <div ref={ref}>{children(near)}</div>;
}

/** Page number of every included figure (the contents page, when included, comes first). */
export function pageNumbersFor(doc: ReportDocument): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const [uid, n] of computePageNumbers(doc, true, contentsOf(doc).include)) if (n !== null && uid !== CONTENTS_UID) numbers.set(uid, n);
  return numbers;
}

export function scrollToFigure(uid: string) {
  window.document.getElementById(`figure-${uid}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

interface PageBlockProps {
  figure: ReportFigure;
  document: ReportDocument;
  /** Set on the first figure of a section: the section heading to show above it. */
  sectionTitle: string | null;
  lastInSection: boolean;
  isReport: boolean;
  readOnly: boolean;
  scope: FileScope;
  projectId: string | null;
  boundary: FeatureCollection | null;
  scroller: HTMLElement | null;
  update: (edit: (draft: ReportDocument) => void) => void;
  onPreviewPage?: (figureUid: string) => void;
  onAdded: (uid: string | null) => void;
  /** Put the figure back to its template version (reports made from a template only). */
  onReset?: (figureUid: string) => void;
}

/** One figure: its header row (include, preview, actions) and its page. */
function PageBlockInner({
  figure,
  document: doc,
  sectionTitle,
  lastInSection,
  isReport,
  readOnly,
  scope,
  projectId,
  boundary,
  scroller,
  update,
  onPreviewPage,
  onAdded,
  onReset,
}: PageBlockProps) {
  const firstInSection = sectionTitle !== null;
  return (
    <section id={"figure-" + figure.uid} className="scroll-mt-4" style={OFFSCREEN_SKIP}>
      {firstInSection ? (
        <div id={"section-" + figure.appendix} className="mb-3 mt-2 flex items-center gap-3 border-b border-neutral-400/60 pb-1 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
          <span className="rounded bg-neutral-700 px-1.5 text-xs text-white">{figure.appendix}</span>
          {sectionTitle}
        </div>
      ) : null}
      <div className="mb-1.5 flex items-center gap-3 text-xs text-neutral-600 dark:text-neutral-300">
        <span className="font-semibold">Figure {figure.figure_id}</span>
        {isReport ? <PageStatus uid={figure.uid} include={figure.include} /> : null}
        {isReport && figure.include ? <MapStatusChip figure={figure} boundary={boundary} values={variableValues(doc)} /> : null}
        <div className="ml-auto flex items-center gap-1.5">
          {isReport ? (
            <label className="mr-2 flex items-center gap-1.5">
              Include
              <Switch
                checked={figure.include}
                aria-label={"Include figure " + figure.figure_id}
                onCheckedChange={(on) =>
                  update((d) => {
                    const f = d.figures.find((x) => x.uid === figure.uid);
                    if (f) f.include = on;
                  })
                }
              />
            </label>
          ) : null}
          {isReport && onPreviewPage ? (
            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={!figure.include}
              onClick={() => onPreviewPage(figure.uid)}>
              <Eye className="mr-1 h-3.5 w-3.5" /> Preview page
            </Button>
          ) : null}
          {!readOnly ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0" aria-label={"Actions for figure " + figure.figure_id}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => update((d) => onAdded(addFigure(d, figure.appendix, figure.uid)))}>
                  <Plus className="mr-2 h-4 w-4" /> Add figure after
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => update((d) => onAdded(duplicateFigure(d, figure.uid)))}>
                  <Copy className="mr-2 h-4 w-4" /> Duplicate
                </DropdownMenuItem>
                <DropdownMenuItem disabled={firstInSection} onSelect={() => update((d) => moveFigure(d, figure.uid, -1))}>
                  <ArrowUp className="mr-2 h-4 w-4" /> Move up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={lastInSection} onSelect={() => update((d) => moveFigure(d, figure.uid, 1))}>
                  <ArrowDown className="mr-2 h-4 w-4" /> Move down
                </DropdownMenuItem>
                {onReset ? (
                  <DropdownMenuItem
                    onSelect={async () => {
                      const ok = await confirmAction({
                        title: "Reset figure " + figure.figure_id + " to the template?",
                        description: "Its title, map layers, legend, notes and map information are replaced by the template's version.",
                        confirmLabel: "Reset figure",
                        destructive: true,
                      });
                      if (ok) onReset(figure.uid);
                    }}
                  >
                    <RotateCcw className="mr-2 h-4 w-4" /> Reset to template
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onSelect={async () => {
                    const ok = await confirmAction({
                      title: "Delete figure " + figure.figure_id + "?",
                      description: "“" + figure.title + "” is removed from the report.",
                      confirmLabel: "Delete figure",
                      destructive: true,
                    });
                    if (ok) update((d) => removeFigure(d, figure.uid));
                  }}
                >
                  <Trash2 className="mr-2 h-4 w-4" /> Delete figure
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      <NearScreen root={scroller}>
        {(near) => (
          <FigurePage
            scope={scope}
            projectId={projectId}
            document={doc}
            figure={figure}
            boundary={boundary}
            live={near && isReport}
            update={update}
          />
        )}
      </NearScreen>
    </section>
  );
}

/**
 * Re-render a page only when its own figure, its position or the shared parts
 * of the document (theme, sections, title block) change. Without this every
 * keystroke re-rendered all 71 pages' header controls (about 200-300 ms).
 */
const PageBlock = memo(PageBlockInner, (a, b) =>
  a.figure === b.figure &&
  a.sectionTitle === b.sectionTitle &&
  a.lastInSection === b.lastInSection &&
  a.isReport === b.isReport &&
  a.readOnly === b.readOnly &&
  a.scope.kind === b.scope.kind &&
  a.scope.id === b.scope.id &&
  a.projectId === b.projectId &&
  a.boundary === b.boundary &&
  a.scroller === b.scroller &&
  a.update === b.update &&
  a.onPreviewPage === b.onPreviewPage &&
  a.onAdded === b.onAdded &&
  a.onReset === b.onReset &&
  a.document.theme === b.document.theme &&
  a.document.sections === b.document.sections &&
  a.document.title_block === b.document.title_block &&
  a.document.variables === b.document.variables &&
  a.document.facts === b.document.facts
);

/** The contents page with its header row (include switch), above the first figure. */
function ContentsBlock({
  document: doc,
  scope,
  numbers,
  isReport,
  readOnly,
  update,
}: {
  document: ReportDocument;
  scope: FileScope;
  numbers: Map<string, number | null>;
  isReport: boolean;
  readOnly: boolean;
  update: (edit: (draft: ReportDocument) => void) => void;
}) {
  const include = contentsOf(doc).include;
  const ownNumber = numbers.get(CONTENTS_UID);
  return (
    <section id={"figure-" + CONTENTS_UID} className="scroll-mt-4">
      <div className="mb-1.5 flex items-center gap-3 text-xs text-neutral-600 dark:text-neutral-300">
        <span className="font-semibold">Contents</span>
        {isReport ? <span>{include ? "Page " + ownNumber : "Not in the report"}</span> : null}
        <span className="text-neutral-500">Click an appendix to go to it; type over a page number to renumber the report.</span>
        {!readOnly ? (
          <label className="ml-auto mr-2 flex items-center gap-1.5">
            Include
            <Switch
              checked={include}
              aria-label="Include the contents page"
              onCheckedChange={(on) => update((d) => void (d.contents = { ...contentsOf(d), include: on }))}
            />
          </label>
        ) : null}
      </div>
      <ContentsPageView document={doc} scope={scope} numbers={numbers} readOnly={readOnly} update={update} onOpenAppendix={scrollToFigure} />
    </section>
  );
}

interface Props {
  document: ReportDocument;
  update: (edit: (draft: ReportDocument) => void) => void;
  scope: FileScope;
  /** Null for templates (no project map, no include/preview). */
  projectId: string | null;
  boundary: FeatureCollection | null;
  readOnly?: boolean;
  onPreviewPage?: (figureUid: string) => void;
  onResetFigure?: (figureUid: string) => void;
}

/** Every page of the document, stacked like Word, each edited in place. */
export function PagesEditor({ document: doc, update, scope, projectId, boundary, readOnly, onPreviewPage, onResetFigure }: Props) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const pendingScroll = useRef<string | null>(null);
  const isReport = projectId !== null;

  useEffect(() => {
    if (!scroller) return;
    const ro = new ResizeObserver(([entry]) => {
      setScale(Math.max(0.5, Math.min(MAX_SCALE, (entry.contentRect.width - 64) / PAGE_W)));
    });
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller]);

  // After adding or duplicating a figure, bring it into view.
  useEffect(() => {
    if (pendingScroll.current) {
      const uid = pendingScroll.current;
      pendingScroll.current = null;
      requestAnimationFrame(() => scrollToFigure(uid));
    }
  });

  // Stable callbacks so unchanged pages can skip re-rendering.
  const previewRef = useRef(onPreviewPage);
  previewRef.current = onPreviewPage;
  const previewPage = useCallback((uid: string) => previewRef.current?.(uid), []);
  const scrollAfterAdd = useCallback((uid: string | null) => void (pendingScroll.current = uid), []);
  const resetRef = useRef(onResetFigure);
  resetRef.current = onResetFigure;
  const resetFigure = useCallback((uid: string) => resetRef.current?.(uid), []);

  // Page numbers go through a store, so renumbering updates only the labels, not every page.
  const [numberStore] = useState(() => new PageNumberStore());
  const { figures, start_page: startPage } = doc;
  const contentsIncluded = contentsOf(doc).include;
  const numbers = useMemo(
    () => computePageNumbers({ figures, start_page: startPage }, isReport, contentsIncluded),
    [figures, startPage, contentsIncluded, isReport]
  );
  numberStore.replace(numbers);
  useLayoutEffect(() => numberStore.notify(), [numberStore, numbers]);
  // ?page=7 (or ?figure=B2) in the address bar: open there, and follow the page in view.
  usePageInUrl(scroller, figures, numbers, scale);
  const sectionTitles = useMemo(() => new Map(doc.sections.map((s) => [s.key, s.title])), [doc.sections]);

  return (
    <PageNumberContext.Provider value={numberStore}>
    <div ref={setScroller} className="min-h-0 flex-1 overflow-auto">
      <ConfirmHost />
      <div className="flex flex-col items-center gap-6 py-6" style={{ "--s": scale } as CSSProperties}>
        <ContentsBlock
          document={doc}
          scope={scope}
          numbers={numbers}
          isReport={isReport}
          readOnly={Boolean(readOnly)}
          update={update}
        />
        {doc.figures.length === 0 ? (
          <div className="rounded bg-background p-6 text-sm text-muted-foreground shadow">
            No figures. Open <strong>Sections</strong> to add a section or figure.
          </div>
        ) : null}
        {doc.figures.map((figure, index) => {
          const firstInSection = index === 0 || doc.figures[index - 1].appendix !== figure.appendix;
          const lastInSection = index === doc.figures.length - 1 || doc.figures[index + 1].appendix !== figure.appendix;
          return (
            <PageBlock
              key={figure.uid}
              figure={figure}
              document={doc}
              sectionTitle={firstInSection ? sectionTitles.get(figure.appendix) || "Untitled section" : null}
              lastInSection={lastInSection}
              isReport={isReport}
              readOnly={Boolean(readOnly)}
              scope={scope}
              projectId={projectId}
              boundary={boundary}
              scroller={scroller}
              update={update}
              onPreviewPage={onPreviewPage ? previewPage : undefined}
              onAdded={scrollAfterAdd}
              onReset={onResetFigure ? resetFigure : undefined}
            />
          );
        })}
      </div>
    </div>
    </PageNumberContext.Provider>
  );
}

export default PagesEditor;
