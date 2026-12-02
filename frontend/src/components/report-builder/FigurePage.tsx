import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import type { FeatureCollection } from "geojson";
import { Crosshair, ImageUp, Layers, Loader2, Map as MapIcon, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  describeReportBuilderError,
  uploadReportFile,
  type FileScope,
  type LegendItem,
  type MapLayer,
  type ReportDocument,
  type ReportFigure,
  type Theme,
} from "@/services/reportBuilder";
import { EditableText } from "./EditableText";
import { usePageNumber } from "./pageNumbers";
import { MapLayersPanel } from "./MapLayersPanel";
import { BASEMAPS, isLegendAuto, legendFromLayers, classRowsInLegend, sameLegend } from "./mapLayers";
import { setMapActivity } from "./mapStatus";
import { scopedFileUrl } from "./mapRender";
import { fillVariables, variableValues } from "./variables";
import { ReportMapView } from "./ReportMapView";

/** The report font everywhere on the page (and in the PDF): Avenir Next LT Pro. */
export const REPORT_FONT = '"Avenir Next LT Pro", sans-serif';

/** Page geometry in points; mirrors backend appendix_page.py. */
export const PAGE_W = 780;
export const PAGE_H = 540;

/** Logos shipped with EPSA, by Theme.logo_builtin. */
const BUILTIN_LOGOS: Record<string, string> = { cir: "/img/cir-logo.png" };

const TEXT = "#262626";
const MAX_LEGEND = 16;
const MAX_NOTES = 8;
const MAP_FILE_TYPES = "image/png,image/jpeg,application/pdf";

/** `n` points on the page, in screen pixels. */
const u = (n: number) => `calc(var(--s) * ${n}px)`;

function box(x0: number, top: number, x1: number, bottom: number): CSSProperties {
  return { position: "absolute", left: u(x0), top: u(top), width: u(x1 - x0), height: u(bottom - top) };
}

/**
 * Legends longer than this use compact rows (smaller text and swatches), as the
 * PDF does (appendix_page.py): B2 lists the boundary plus up to 15 land-cover classes.
 */
const COMPACT_LEGEND_ROWS = 12;

function Swatch({ item, compact }: { item: LegendItem; compact?: boolean }) {
  const w = compact ? 22 : 26;
  if (item.kind === "line") {
    return <span style={{ display: "block", width: u(w), height: u(1.75), background: item.color }} />;
  }
  if (item.kind === "dashed") {
    return <span style={{ display: "block", width: u(w), height: u(1.75), background: `repeating-linear-gradient(90deg, ${item.color} 0 ${u(4)}, transparent ${u(4)} ${u(7)})` }} />;
  }
  if (item.kind === "point") {
    return (
      <span style={{ display: "block", width: u(8), height: u(8), borderRadius: "50%", background: item.color, border: `${u(0.6)} solid #000`, margin: `0 ${u(9)}` }} />
    );
  }
  return (
    <span style={{ display: "block", width: u(w), height: u(compact ? 10 : 13), border: `${u(compact ? 1.25 : 1.75)} solid ${item.color}`, background: item.fill ?? "transparent", boxSizing: "border-box" }} />
  );
}

function LegendRow({
  item,
  onChange,
  onRemove,
  display,
  compact,
}: {
  item: LegendItem;
  onChange: (item: LegendItem) => void;
  onRemove: () => void;
  display?: (value: string) => string;
  compact?: boolean;
}) {
  return (
    <div className="group/row relative flex shrink-0 items-center" style={{ gap: u(5), minHeight: `calc(var(--s) * ${compact ? 11 : 14}px * var(--lk, 1))` }}>
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="flex shrink-0 items-center justify-center rounded-[2px] hover:outline hover:outline-1 hover:outline-sky-500/60"
            style={{ width: u(26), height: u(compact ? 11 : 14) }} aria-label={`Change symbol for ${item.label}`}>
            <Swatch item={item} compact={compact} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-56 space-y-2 text-xs" align="start">
          <div className="flex gap-1">
            {(["fill", "line", "dashed", "point"] as const).map((kind) => (
              <Button key={kind} size="sm" variant={item.kind === kind ? "default" : "outline"} className="h-7 flex-1 text-xs"
                onClick={() => onChange({ ...item, kind, fill: kind === "fill" ? item.fill ?? null : null })}>
                {kind === "fill" ? "Area" : kind === "line" ? "Line" : kind === "dashed" ? "Dashed" : "Point"}
              </Button>
            ))}
          </div>
          <label className="flex items-center justify-between">
            {item.kind === "fill" ? "Outline colour" : "Colour"}
            <input type="color" value={item.color} onChange={(e) => onChange({ ...item, color: e.target.value.toUpperCase() })} />
          </label>
          {item.kind === "fill" ? (
            <label className="flex items-center justify-between">
              <span className="flex items-center gap-1">
                <input type="checkbox" checked={Boolean(item.fill)} onChange={(e) => onChange({ ...item, fill: e.target.checked ? item.color : null })} />
                Fill colour
              </span>
              {item.fill ? <input type="color" value={item.fill} onChange={(e) => onChange({ ...item, fill: e.target.value.toUpperCase() })} /> : null}
            </label>
          ) : null}
        </PopoverContent>
      </Popover>
      <EditableText
        multiline
        value={item.label}
        maxLength={80}
        ariaLabel="Legend label"
        display={display}
        onChange={(label) => onChange({ ...item, label })}
        style={{ fontSize: `calc(var(--s) * ${compact ? 7 : 8}px * var(--lk, 1))`, lineHeight: compact ? 1.2 : 1.25, color: TEXT }}
      />
      <button type="button" onClick={onRemove} aria-label={`Remove ${item.label} from legend`}
        className="absolute -right-1 top-1/2 hidden -translate-y-1/2 rounded bg-white/90 p-0.5 text-neutral-500 shadow hover:text-red-600 group-hover/row:block">
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

/** Smallest text scale for a crowded legend (as the PDF, appendix_page.py). */
const MIN_LEGEND_SCALE = 0.65;

/**
 * The legend's rows, spaced like the PDF: 7 pt apart when there is room, closer
 * (down to 1.5 pt) when a long legend would otherwise run out of the box, and with smaller
 * text when even that is not enough (long labels wrapping over two or three lines), so every
 * row shows in full and none overlap.
 */
function LegendRows({ count, children }: { count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [gapPx, setGapPx] = useState<number | null>(null);
  const [textScale, setTextScale] = useState(1);
  const textScaleRef = useRef(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const rows = [...el.children] as HTMLElement[];
      if (!rows.length) return setGapPx(null);
      const scale = Number.parseFloat(getComputedStyle(el).getPropertyValue("--s")) || 1;
      const rowsHeight = rows.reduce((sum, r) => sum + r.offsetHeight, 0);
      const room = el.clientHeight - rowsHeight; // the list fills the space left in the legend box
      const ideal = 7 * scale;
      const minGap = 1.5 * scale;
      const gap = Math.max(minGap, Math.min(ideal, room / Math.max(rows.length - 1, 1)));
      setGapPx((prev) => (prev !== null && Math.abs(prev - gap) < 0.25 ? prev : gap));
      // Too tall even at the closest spacing: shrink the text (rows resize, and this runs again).
      const needed = rowsHeight + minGap * (rows.length - 1);
      const k = textScaleRef.current;
      let next = k;
      if (needed > el.clientHeight + 0.5) next = Math.max(MIN_LEGEND_SCALE, k * Math.max(0.9, el.clientHeight / needed));
      else if (k < 1 && needed < el.clientHeight * 0.85) next = Math.min(1, k * 1.05);
      if (Math.abs(next - k) > 0.005) {
        textScaleRef.current = next;
        setTextScale(next);
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    for (const row of el.children) ro.observe(row);
    return () => ro.disconnect();
  }, [count]);
  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ marginTop: u(9), gap: gapPx === null ? u(7) : `${gapPx}px`, ["--lk" as string]: textScale } as CSSProperties}>
      {children}
    </div>
  );
}

function NorthArrow({ color = "#000" }: { color?: string }) {
  return (
    <svg viewBox="0 0 31 30" style={{ width: "100%", height: "100%" }} aria-hidden>
      <text x="15.5" y="7" textAnchor="middle" fontSize="8" fontWeight="700" fill={color}>N</text>
      <polygon points="15.5,9 9.5,30 15.5,25" fill={color} stroke={color} strokeWidth="0.6" />
      <polygon points="15.5,9 21.5,30 15.5,25" fill="#fff" stroke={color} strokeWidth="0.6" />
    </svg>
  );
}

/** The theme's logo: uploaded file, built-in logo, or the company wordmark. */
export function ThemeLogo({ theme, scope, fontSize }: { theme: Theme; scope: FileScope | null; fontSize: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const fileId = theme.logo_file_id;
  const scopeKind = scope?.kind;
  const scopeId = scope?.id;
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (fileId && scopeKind && scopeId) {
      scopedFileUrl({ kind: scopeKind, id: scopeId } as FileScope, fileId).then(
        (u) => alive && setUrl(u),
        () => alive && setUrl(null)
      );
    }
    return () => {
      alive = false;
    };
  }, [fileId, scopeKind, scopeId]);

  const src = fileId ? url : theme.logo_builtin ? BUILTIN_LOGOS[theme.logo_builtin] : null;
  if (src) return <img src={src} alt={theme.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />;
  if (fileId) return null; // still loading
  return (
    <span style={{ color: theme.primary, fontWeight: 700, fontSize, textAlign: "center", lineHeight: 1.1 }}>
      {theme.wordmark || theme.name}
    </span>
  );
}

/** Map frame in a template: there is no project yet, so show what the map will contain. */
function TemplateMapFrame({ figure }: { figure: ReportFigure }) {
  const visible = figure.map.layers.filter((l) => l.visible);
  const basemap = BASEMAPS.find((b) => b.key === figure.map.view.basemap)?.label ?? "Google satellite";
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#eef2f5] text-center text-[#6b7785]" style={{ fontSize: u(9) }}>
      <MapIcon style={{ width: u(22), height: u(22) }} />
      <div style={{ fontWeight: 700, fontSize: u(11) }}>Project map</div>
      <div>
        {visible.length ? "Layers: " + visible.map((l) => l.name).join(", ") : "No default layers"} · {basemap} basemap
      </div>
    </div>
  );
}

export interface FigurePageProps {
  /** Files (logo, maps) live with a project's report or with a template. */
  scope: FileScope;
  /** Project the report belongs to; null when editing a template. */
  projectId: string | null;
  document: ReportDocument;
  figure: ReportFigure;
  boundary: FeatureCollection | null;
  live: boolean;
  update: (edit: (draft: ReportDocument) => void) => void;
}

/** "Page | 43" in the corner; reads its number from the store so renumbering doesn't redraw pages. */
function PageNumberLabel({ uid, style }: { uid: string; style: CSSProperties }) {
  const pageNumber = usePageNumber(uid);
  return pageNumber !== null ? <div style={style}>Page | {pageNumber}</div> : null;
}

function FigurePageInner({ scope, projectId, document: doc, figure, boundary, live, update }: FigurePageProps) {
  const theme = { primary: doc.theme.primary, accent: doc.theme.accent, label: doc.theme.label_fill };
  const sectionTitle = doc.sections.find((sec) => sec.key === figure.appendix)?.title ?? "";
  // {{variables}} in page text show their values (and the raw text while being edited).
  const values = useMemo(() => variableValues(doc), [doc.title_block, doc.theme, doc.variables, doc.facts]); // eslint-disable-line react-hooks/exhaustive-deps
  // The figure's own map values (e.g. {{map_land_cover}}) on top of the report's.
  const figureValues = useMemo(() => ({ ...values, ...(figure.map_facts ?? {}) }), [values, figure.map_facts]);
  const fill = useCallback((text: string) => fillVariables(text, figureValues), [figureValues]);
  // Long notes shrink to fit their box, as the PDF does (8.5 pt down to 6.5 pt).
  const notesBoxRef = useRef<HTMLDivElement>(null);
  const notesKey = figure.notes.map(fill).join("\n");
  const [notesFit, setNotesFit] = useState({ key: notesKey, size: 8.5 });
  const noteSize = notesFit.key === notesKey ? notesFit.size : 8.5;
  useLayoutEffect(() => {
    const box = notesBoxRef.current;
    if (box && box.scrollHeight > box.clientHeight + 1 && noteSize > 6.5) setNotesFit({ key: notesKey, size: noteSize - 0.5 });
  }, [notesKey, noteSize]);
  const [layerErrors, setLayerErrors] = useState<Record<string, string>>({});
  /** Geometry kinds the live map found in each layer (so a KMZ with points gets a point symbol). */
  const kindsRef = useRef<Record<string, LegendItem["kind"][]>>({});
  const classesRef = useRef<Record<string, LegendItem[]>>({});
  const legendAuto = isLegendAuto(figure);
  const [uploading, setUploading] = useState(false);
  /** Keep the map toolbar visible while one of its menus is open (they render outside the map). */
  const [layersOpen, setLayersOpen] = useState(false);
  const [basemapOpen, setBasemapOpen] = useState(false);
  const fitRef = useRef<(() => void) | null>(null);
  const mapFileRef = useRef<HTMLInputElement>(null);
  const noteRefs = useRef<(HTMLTextAreaElement | HTMLInputElement | null)[]>([]);
  const focusNote = useRef<number | null>(null);

  const edit = useCallback(
    (change: (f: ReportFigure, d: ReportDocument) => void) =>
      update((d) => {
        const f = d.figures.find((x) => x.uid === figure.uid);
        if (f) change(f, d);
      }),
    [figure.uid, update]
  );

  useEffect(() => {
    if (focusNote.current !== null) {
      noteRefs.current[focusNote.current]?.focus();
      focusNote.current = null;
    }
  });

  const onMapFile = async (file: File | undefined) => {
    if (!file || !projectId) return;
    setUploading(true);
    try {
      const uploaded = await uploadReportFile(projectId, file, file.name);
      edit((f) => {
        f.map.mode = "image";
        f.map.image_file_id = uploaded.file_id;
        f.map.image_file_name = uploaded.file_name;
        f.map.image_pdf_page = 1;
      });
    } catch (err) {
      toast.error(await describeReportBuilderError(err));
    } finally {
      setUploading(false);
      if (mapFileRef.current) mapFileRef.current.value = "";
    }
  };

  const onNoteKey = (index: number) => (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (figure.notes.length >= MAX_NOTES) return;
      edit((f) => f.notes.splice(index + 1, 0, ""));
      focusNote.current = index + 1;
    } else if (e.key === "Backspace" && figure.notes[index] === "" && figure.notes.length > 0) {
      e.preventDefault();
      edit((f) => f.notes.splice(index, 1));
      focusNote.current = Math.max(0, index - 1);
    }
  };

  const tb = doc.title_block;
  const setTb = (key: keyof typeof tb) => (value: string) => update((d) => void (d.title_block[key] = value));
  const cellText: CSSProperties = { fontSize: u(9), color: TEXT, textAlign: "center" };
  const label = (text: string, x0: number, x1: number, top: number) => (
    <div style={{ ...box(x0, top, x1, top + 24), background: theme.label, color: theme.primary, fontSize: u(9), fontWeight: 700, display: "flex", alignItems: "center", paddingLeft: u(11) }}>
      {text}
    </div>
  );
  const valueCell = (x0: number, x1: number, top: number, value: string, onChange: (v: string) => void, aria: string, max: number, bold = false) => (
    <div style={{ ...box(x0, top, x1, top + 24), display: "flex", alignItems: "center", padding: `0 ${u(3)}` }}>
      <EditableText value={value} onChange={onChange} ariaLabel={aria} maxLength={max} style={{ ...cellText, fontWeight: bold ? 700 : 400 }} />
    </div>
  );

  const line = (x0: number, y0: number, x1: number, y1: number, color: string, w: number) => (
    <div style={{ position: "absolute", left: u(Math.min(x0, x1) - (x0 === x1 ? w / 2 : 0)), top: u(Math.min(y0, y1) - (y0 === y1 ? w / 2 : 0)), width: x0 === x1 ? u(w) : u(Math.abs(x1 - x0)), height: y0 === y1 ? u(w) : u(Math.abs(y1 - y0)), background: color, pointerEvents: "none", zIndex: 30 }} />
  );

  return (
    <div
      className="relative select-text bg-white shadow-md"
      // The page is always printed paper: its own text colour and light form controls, even in dark mode.
      style={{ width: u(PAGE_W), height: u(PAGE_H), fontFamily: REPORT_FONT, color: TEXT, colorScheme: "light", opacity: figure.include ? 1 : 0.45 }}
    >
      {/* Map */}
      <div className="group/map" style={{ ...box(16, 86, 621, 426), background: "#eee", overflow: "hidden" }}>
        {projectId === null ? <TemplateMapFrame figure={figure} /> : <ReportMapView
          projectId={projectId}
          figureLabel={figure.figure_id}
          map={figure.map}
          boundary={boundary}
          values={values}
          live={live}
          registerFit={(fit) => (fitRef.current = fit)}
          imagery={figure.map_facts?.map_imagery ?? ""}
          onActivity={(activity) => setMapActivity(figure.uid, activity)}
          onLayerInfo={(info) => {
            setLayerErrors(info.errors);
            // Kept on the figure, so its status is known when the page is closed (and in the export check).
            const failed = Object.entries(info.errors).map(([id, message]) => `${figure.map.layers.find((l) => l.id === id)?.name ?? "Layer"}: ${message}`);
            if (JSON.stringify(failed) !== JSON.stringify(figure.map.load_errors ?? [])) {
              edit((f) => void (f.map.load_errors = failed));
            }
            kindsRef.current = info.kinds;
            classesRef.current = info.classes ?? classesRef.current;
            const facts = info.mapFacts;
            if (facts && Object.entries(facts).some(([k, v]) => (figure.map_facts ?? {})[k] !== v)) {
              edit((f) => void (f.map_facts = { ...(f.map_facts ?? {}), ...facts }));
            }
            // An automatic legend follows what the map actually drew.
            edit((f) => {
              if (!isLegendAuto(f)) return;
              // Until the land-cover / crop classes in view are known, keep the ones already listed.
              const classes = info.classes ?? classRowsInLegend(f.map.layers, f.legend);
              const next = legendFromLayers(f.map.layers, info.kinds, classes);
              if (!sameLegend(next, f.legend)) f.legend = next;
              f.legend_auto = true;
            });
          }}
          onViewChange={(view) => edit((f) => void Object.assign(f.map.view, view))}
          onSnapshot={(fileId, widthM, key) =>
            edit((f) => {
              f.map.snapshot_file_id = fileId;
              f.map.width_m = widthM;
              f.map.snapshot_key = key;
            })
          }
          onSnapshotMissing={(fileId) =>
            edit((f) => {
              if (f.map.snapshot_file_id !== fileId) return;
              f.map.snapshot_file_id = null;
              f.map.snapshot_key = null;
            })
          }
        />}
        <div className={"absolute right-1.5 top-1.5 z-20 flex gap-1 transition-opacity focus-within:opacity-100 group-hover/map:opacity-100 " + (layersOpen || basemapOpen ? "opacity-100" : "opacity-0")}>
          {figure.map.mode === "live" ? (
            <>
              <Popover open={layersOpen} onOpenChange={setLayersOpen}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="secondary" className="h-7 px-2 text-xs shadow">
                    <Layers className="mr-1 h-3.5 w-3.5" /> Layers ({figure.map.layers.length})
                    {Object.keys(layerErrors).length ? <span className="ml-1 h-2 w-2 rounded-full bg-red-500" /> : null}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="max-h-[70vh] w-auto overflow-y-auto">
                  <MapLayersPanel
                    projectId={projectId}
                    map={figure.map}
                    errors={layerErrors}
                    onChange={(layers: MapLayer[], legend?: LegendItem) =>
                      edit((f) => {
                        f.map.layers = layers;
                        if (isLegendAuto(f)) {
                          f.legend = legendFromLayers(layers, kindsRef.current, classesRef.current);
                          f.legend_auto = true;
                        } else if (legend && f.legend.length < MAX_LEGEND) {
                          f.legend.push(legend);
                        }
                      })
                    }
                  />
                </PopoverContent>
              </Popover>
              <Select
                open={basemapOpen}
                onOpenChange={setBasemapOpen}
                value={figure.map.view.basemap}
                onValueChange={(value) => edit((f) => void (f.map.view.basemap = value as typeof f.map.view.basemap))}
              >
                <SelectTrigger size="sm" aria-label="Basemap" className="h-7 gap-1 rounded-md border-0 bg-secondary px-2 text-xs font-medium text-secondary-foreground shadow hover:bg-secondary/80 focus-visible:ring-0 data-[size=sm]:h-7 dark:bg-secondary dark:hover:bg-secondary/80 [&_svg]:size-3.5 [&_svg]:!text-secondary-foreground [&_svg]:!opacity-70">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="end" sideOffset={4} className="min-w-[10rem]">
                  {BASEMAPS.map((b) => (
                    <SelectItem key={b.key} value={b.key} className="text-xs">
                      {b.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" variant="secondary" className="h-7 w-7 p-0 shadow" title="Zoom to project boundary"
                disabled={!boundary || !live || projectId === null} onClick={() => fitRef.current?.()}>
                <Crosshair className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <>
              {figure.map.image_file_id?.endsWith(".pdf") ? (
                <label className="flex h-7 items-center gap-1 rounded-md bg-secondary px-2 text-xs shadow">
                  PDF page
                  <input type="number" min={1} max={500} value={figure.map.image_pdf_page} className="w-12 rounded border bg-background px-1"
                    onChange={(e) => edit((f) => void (f.map.image_pdf_page = Math.min(500, Math.max(1, Number(e.target.value) || 1))))} />
                </label>
              ) : null}
              <Button size="sm" variant="secondary" className="h-7 px-2 text-xs shadow" onClick={() => edit((f) => void (f.map.mode = "live"))}>
                <MapIcon className="mr-1 h-3.5 w-3.5" /> Use live map
              </Button>
            </>
          )}
          {projectId !== null ? (
            <Button size="sm" variant="secondary" className="h-7 px-2 text-xs shadow" disabled={uploading} onClick={() => mapFileRef.current?.click()}
              title="Use an image or PDF page instead of the live map">
              {uploading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ImageUp className="mr-1 h-3.5 w-3.5" />}
              {figure.map.mode === "image" ? "Replace" : "Image / PDF"}
            </Button>
          ) : null}
          <input ref={mapFileRef} type="file" accept={MAP_FILE_TYPES} className="hidden" onChange={(e) => onMapFile(e.target.files?.[0])} />
        </div>
      </div>

      {/* Header */}
      <div style={{ ...box(25, 26, 643, 50), display: "flex", alignItems: "center", color: theme.primary, fontSize: u(14), fontWeight: 700, whiteSpace: "nowrap" }}>
        <span>Figure&nbsp;</span>
        <EditableText value={figure.figure_id} maxLength={12} ariaLabel="Figure number"
          onChange={(v) => edit((f) => void (f.figure_id = v))}
          style={{ width: `${Math.max(2, figure.figure_id.length + 0.1)}ch`, flex: "none", color: theme.primary, fontWeight: 700, fontSize: u(14) }} />
        <span>:&nbsp;</span>
        <EditableText value={figure.title} maxLength={120} ariaLabel="Figure title" placeholder="Figure title" display={fill}
          onChange={(v) => edit((f) => void (f.title = v))}
          style={{ color: theme.primary, fontWeight: 700, fontSize: u(14) }} />
      </div>
      <div style={{ ...box(25, 52, 643, 70), display: "flex", alignItems: "center" }}>
        <EditableText value={sectionTitle} maxLength={120} ariaLabel={`Section ${figure.appendix} title`} placeholder="Section title" display={fill}
          onChange={(v) =>
            update((d) => {
              const sec = d.sections.find((x) => x.key === figure.appendix);
              if (sec) sec.title = v;
            })
          }
          style={{ color: "#404040", fontWeight: 700, fontSize: u(11), textTransform: "uppercase" }} />
      </div>
      <div style={{ ...box(653, 16, 759, 76), display: "flex", alignItems: "center", justifyContent: "center" }}>
        <ThemeLogo theme={doc.theme} scope={scope} fontSize={u(13)} />
      </div>

      {/* Legend */}
      <div className="group/legend flex flex-col" style={{ ...box(625, 79, 768, 366), padding: `${u(5)} ${u(4)} ${u(6)} ${u(7)}` }}>
        <div className="flex items-center justify-between">
          <div style={{ color: theme.primary, fontSize: u(9), fontWeight: 700 }}>LEGEND</div>
          {/* Screen-only controls, up here so they never cover or push out the rows. */}
          <div className="hidden items-center gap-2 text-[9px] group-hover/legend:flex print:hidden">
            {legendAuto ? (
              <span className="text-neutral-500" title="Rows, symbols and colours come from the map's visible layers. Editing the legend turns this off.">
                Auto
              </span>
            ) : (
              <button type="button" className="text-sky-700 hover:underline" title="Custom legend: rebuild it from the map layers"
                onClick={() =>
                  edit((f) => {
                    f.legend = legendFromLayers(f.map.layers, kindsRef.current, classesRef.current);
                    f.legend_auto = true;
                  })
                }>
                Reset to auto
              </button>
            )}
            {figure.legend.length < MAX_LEGEND ? (
              <button type="button" className="flex items-center gap-0.5 text-sky-700 hover:underline"
                onClick={() =>
                  edit((f) => {
                    f.legend.push({ label: "New item", kind: "fill", color: "#C00000", fill: null });
                    f.legend_auto = false;
                  })
                }>
                <Plus className="h-3 w-3" /> Add
              </button>
            ) : null}
          </div>
        </div>
        <LegendRows count={figure.legend.length}>
          {figure.legend.map((item, i) => (
            <LegendRow
              key={i}
              item={item}
              compact={figure.legend.length > COMPACT_LEGEND_ROWS}
              display={fill}
              onChange={(next) =>
                edit((f) => {
                  f.legend[i] = next;
                  f.legend_auto = false; // edited by hand: stop following the map
                })
              }
              onRemove={() =>
                edit((f) => {
                  f.legend.splice(i, 1);
                  f.legend_auto = false;
                })
              }
            />
          ))}
        </LegendRows>
      </div>

      {/* Map information */}
      {/* Each line at the position the PDF uses (appendix_page.py _draw_map_information). */}
      <div style={{ ...box(632, 370, 766, 381), color: theme.primary, fontSize: u(9), fontWeight: 700, lineHeight: 1 }}>MAP INFORMATION</div>
      <div style={{ ...box(632, 384, 733, 391), fontSize: u(7), fontStyle: "italic", lineHeight: 1 }}>Assessment Type:</div>
      <div style={box(632, 392, 733, 401)}>
        <EditableText value={figure.map_information.assessment_type} maxLength={60} ariaLabel="Assessment type" display={fill}
          onChange={(v) => edit((f) => void (f.map_information.assessment_type = v))} style={{ fontSize: u(7), lineHeight: 1.2 }} />
      </div>
      <div style={{ ...box(632, 405, 733, 412), fontSize: u(7), fontStyle: "italic", lineHeight: 1 }}>Coordinate System:</div>
      <div style={box(632, 413, 733, 422)}>
        <EditableText value={figure.map_information.coordinate_system} maxLength={60} ariaLabel="Coordinate system" display={fill}
          onChange={(v) => edit((f) => void (f.map_information.coordinate_system = v))} style={{ fontSize: u(7), lineHeight: 1.2 }} />
      </div>
      <div style={box(632, 423, 766, 430)}>
        <EditableText value={figure.map_information.coordinate_note ?? ""} maxLength={90} ariaLabel="Coordinate note" placeholder="No footnote" display={fill}
          onChange={(v) => edit((f) => void (f.map_information.coordinate_note = v || null))}
          // Shrink long notes to fit, like the PDF (5 pt down to 3.5 pt across the 132 pt box).
          style={{ fontSize: u(Math.max(3.5, Math.min(5, 132 / (Math.max(1, (figure.map_information.coordinate_note ?? "").length) * 0.5)))), lineHeight: 1.2 }} />
      </div>
      <div style={box(735, 383, 766, 413)}>
        <NorthArrow />
      </div>

      {/* Notes */}
      <div ref={notesBoxRef} className="group/notes" style={{ ...box(12, 432, 452, 512), padding: `${u(4)} ${u(8)} 0 ${u(6)}`, overflow: "hidden" }}>
        <div style={{ color: theme.primary, fontSize: u(9), fontWeight: 700 }}>NOTES &amp; DATA SOURCES</div>
        <ol style={{ marginTop: u(4), fontSize: u(noteSize), color: "#000", listStyle: "none", padding: 0 }}>
          {figure.notes.map((note, i) => (
            <li key={i} className="flex" style={{ gap: u(4), lineHeight: 1.25 }}>
              <span style={{ width: u(14), flex: "none" }}>{i + 1}.</span>
              <EditableText
                ref={(el) => void (noteRefs.current[i] = el)}
                multiline
                value={note}
                maxLength={400}
                ariaLabel={`Note ${i + 1}`}
                display={fill}
                placeholder="Note or data source (Enter for a new note)"
                onChange={(v) => edit((f) => void (f.notes[i] = v))}
                onKeyDown={onNoteKey(i)}
                style={{ fontSize: u(noteSize), lineHeight: 1.25 }}
              />
            </li>
          ))}
        </ol>
        {figure.notes.length === 0 ? (
          <button type="button" className="text-[10px] text-sky-700 hover:underline"
            onClick={() => { edit((f) => void f.notes.push("")); focusNote.current = 0; }}>
            + Add a note or data source
          </button>
        ) : null}
      </div>

      {/* Title block */}
      {label("Project", 452, 531, 432)}
      {valueCell(531, 768, 432, tb.project, setTb("project"), "Project", 80, true)}
      {label("Client", 452, 531, 456)}
      {valueCell(531, 624, 456, tb.client, setTb("client"), "Client", 40)}
      {label("Figure No.", 624, 696, 456)}
      <div style={{ ...box(696, 456, 768, 480), ...cellText, display: "flex", alignItems: "center", justifyContent: "center" }}>{figure.figure_id}</div>
      {label("Date", 452, 531, 480)}
      {valueCell(531, 624, 480, tb.date, setTb("date"), "Date", 20)}
      {label("Revision", 624, 696, 480)}
      {valueCell(696, 768, 480, tb.revision, setTb("revision"), "Revision", 12)}
      {label("Prepared by", 452, 531, 504)}
      {valueCell(531, 624, 504, tb.prepared_by, setTb("prepared_by"), "Prepared by", 20)}
      {label("Checked by", 624, 696, 504)}
      {valueCell(696, 768, 504, tb.checked_by, setTb("checked_by"), "Checked by", 20)}
      {/* Page number */}
      <PageNumberLabel uid={figure.uid} style={{ ...box(19, 513, 200, 524), color: theme.accent, fontSize: u(8) }} />

      {/* Frame and grid lines last, so the filled title-block cells can't cover them (as in the PDF). */}
      {line(452, 456, 768, 456, theme.accent, 0.75)}
      {line(452, 480, 768, 480, theme.accent, 0.75)}
      {line(452, 504, 768, 504, theme.accent, 0.75)}
      {line(531, 432, 531, 528, theme.accent, 0.75)}
      {line(624, 456, 624, 528, theme.accent, 0.75)}
      {line(696, 456, 696, 528, theme.accent, 0.75)}
      {line(12, 79, 768, 79, theme.accent, 1)}
      {line(12, 432, 768, 432, theme.accent, 1)}
      {line(625, 79, 625, 432, theme.primary, 1)}
      {line(625, 366, 768, 366, theme.primary, 1)}
      {line(452, 432, 452, 528, theme.primary, 1)}
      <div style={{ ...box(12, 13, 768, 528), border: `${u(1.5)} solid ${theme.primary}`, pointerEvents: "none", zIndex: 30 }} />
    </div>
  );
}

/** Re-renders only when this figure, shared document fields or visibility change. */
export const FigurePage = memo(FigurePageInner, (a, b) =>
  a.figure === b.figure &&
  a.live === b.live &&
  a.boundary === b.boundary &&
  a.document.theme === b.document.theme &&
  a.document.title_block === b.document.title_block &&
  a.document.variables === b.document.variables &&
  a.document.facts === b.document.facts &&
  a.document.sections === b.document.sections &&
  a.scope.kind === b.scope.kind &&
  a.scope.id === b.scope.id &&
  a.update === b.update
);

export default FigurePage;
