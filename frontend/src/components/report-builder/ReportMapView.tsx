import { lazy, Suspense, useEffect, useRef, useState } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import type { FeatureCollection } from "geojson";
import { AlertTriangle, ImageOff, Loader2, RotateCw } from "lucide-react";

import { mapTransformRequest } from "@/lib/geoserver";
import { uploadReportFile, type FigureMap, type LegendItem } from "@/services/reportBuilder";
import { cdlLegend, cdlNote, cdlYear, isCdlLayer } from "./cdl";
import { featureBounds, frameContext, isNlcdLayer, layerFrameBounds, loadBasemapStyle, mapWidthMetres, NLCD_CLASSES, nlcdLegend, usedValuesKey, withContext } from "./mapLayers";
import { mapLandCoverText } from "./landCover";
import { annualLandCoverText, isNlcdYearLayer, NLCD_FIRST_YEAR, nlcdLayerYear } from "./nlcdAnnual";
import { ScaleBar } from "./ScaleBar";
import { drawProfileChart, type Profile } from "./profile";
import { fingerprint, isMissingFile, snapshotKey, type MapActivity } from "./mapStatus";
import { applyLayers, profileBox, topoNeedsRefresh, captureMapImage, MAP_LABEL_FONT, cdlSharesInView, nlcdSharesInView, reportFileUrl, type LayerInfo, type MapContext } from "./mapRender";

const SNAPSHOT_DELAY_MS = 3000;
/** How a map frames the site boundary. */
const FIT_OPTIONS = { padding: 40, maxZoom: 17 };

/**
 * The site's extent plus the ground to show around it, or null before the boundary loads: a
 * site-only map is framed tightly on the site, others keep the figure's view.context_m.
 */
function siteFrame(boundary: FeatureCollection | null, figureMap: FigureMap, imagery = "") {
  const bounds = boundary ? featureBounds(boundary) : null;
  return bounds ? withContext(bounds, frameContext(figureMap.view, figureMap.layers, bounds, imagery)) : null;
}

/** The frame of a map fitted to one of its layers (state, county, search ring), from that layer's extent. */
function layerFrame(info: LayerInfo, view: FigureMap["view"]) {
  const bounds = view.fit_to ? info.bounds[view.fit_to] : null;
  return bounds ? layerFrameBounds(view, bounds, info) : null;
}

// pdf.js is only needed when a map is an uploaded PDF.
const PdfMapPage = lazy(() => import("./PdfMapPage"));

type ViewPatch = Partial<FigureMap["view"]>;

interface Props {
  projectId: string;
  figureLabel: string;
  map: FigureMap;
  boundary: FeatureCollection | null;
  /** Project variables and EPSA facts (for {{…}} in layer filters such as the county outline). */
  values: Record<string, string>;
  /** Mount a live map only while the page is near the screen (browsers allow few WebGL maps). */
  live: boolean;
  onViewChange: (view: ViewPatch) => void;
  /** A new export picture was saved: its file, the ground width shown, and the map's fingerprint. */
  onSnapshot: (fileId: string, widthM: number | null, key: string) => void;
  /** The saved map picture no longer exists: forget it, so a new one is taken. */
  onSnapshotMissing?: (fileId: string) => void;
  onLayerInfo: (info: LayerInfo) => void;
  /** Lets the toolbar ask for "fit to project". */
  registerFit?: (fit: (() => void) | null) => void;
  /** The figure's {{map_imagery}} ("USDA NAIP aerial photography …" / "USGS Landsat …"), for framing. */
  imagery?: string;
  /** What the open map is doing: loading its layers, saving its export picture, or nothing. */
  onActivity?: (activity: MapActivity) => void;
}

/** Automatic retries of layers that failed to load (a service hiccup), after these waits. */
const RETRY_AFTER_MS = [5_000, 15_000];


function StoredImage({
  projectId,
  fileId,
  pdfPage,
  alt,
  onMissing,
}: {
  projectId: string;
  fileId: string;
  pdfPage: number;
  alt: string;
  /** The file does not exist (e.g. saved by an environment with another storage bucket). */
  onMissing?: () => void;
}) {
  const missingRef = useRef(onMissing);
  missingRef.current = onMissing;
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    reportFileUrl(projectId, fileId).then(
      (u) => alive && setUrl(u),
      (err) => {
        if (!alive) return;
        setFailed(true);
        if (isMissingFile(err)) missingRef.current?.();
      }
    );
    return () => {
      alive = false;
    };
  }, [projectId, fileId]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(100, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#eeeeee] text-[11px] text-[#8c8c8c]">
        <ImageOff className="mb-1 h-5 w-5" /> Map file could not be loaded
      </div>
    );
  }
  return (
    <div ref={boxRef} className="flex h-full w-full items-center justify-center overflow-hidden bg-white">
      {!url ? (
        <Loader2 className="h-5 w-5 animate-spin text-[#8c8c8c]" />
      ) : fileId.endsWith(".pdf") ? (
        <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-[#8c8c8c]" />}>
          <PdfMapPage url={url} pageNumber={pdfPage} width={width} />
        </Suspense>
      ) : (
        <img src={url} alt={alt} className="h-full w-full object-contain" draggable={false} />
      )}
    </div>
  );
}

/** The elevation profile chart over the map, drawn as it is in the saved picture. */
function ProfileOverlay({ profile }: { profile: Profile }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const draw = () => {
      const ratio = window.devicePixelRatio || 1;
      const { clientWidth: w, clientHeight: h } = parent;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      const g = canvas.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, canvas.width, canvas.height);
      const box = profileBox(canvas.width, canvas.height, ratio);
      drawProfileChart(g, profile, box.x, box.y, box.w, box.h, ratio);
    };
    draw();
    void document.fonts.ready.then(draw);
    const observer = new ResizeObserver(draw);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [profile]);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 z-[5] h-full w-full" />;
}

/** The loading badge's text: the slow layer by name when there is one. */
function loadingMessage(layers: FigureMap["layers"]): string {
  const visible = layers.filter((l) => l.visible);
  const topo = visible.find((l) => l.source.kind === "topo-map");
  if (topo) return `Loading USGS topographic map of ${topo.source.layer_key}…`;
  const imagery = visible.find((l) => l.source.kind === "historical-imagery");
  if (imagery) return `Loading ${imagery.source.layer_key} imagery…`;
  return "Loading map layers…";
}

export function ReportMapView({
  projectId,
  figureLabel,
  map: figureMap,
  boundary,
  values,
  live,
  onViewChange,
  onSnapshot,
  onSnapshotMissing,
  onLayerInfo,
  registerFit,
  imagery = "",
  onActivity,
}: Props) {
  const imageryRef = useRef(imagery);
  imageryRef.current = imagery;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const [ready, setReady] = useState(false);
  /** Bumped when a topographic map needs cutting again for a new view (zoom or pan). */
  const [viewTick, setViewTick] = useState(0);
  /** What the map is still loading ("USGS topographic map of 2010"), shown over the map; null when done. */
  const [layersLoading, setLayersLoading] = useState<string | null>(null);
  /** The elevation profile whose chart the map shows (D6). */
  const [profile, setProfile] = useState<Profile | null>(null);
  /** Things a layer could not add that don't block the picture (e.g. FIRM panels without the VPN). */
  const [notices, setNotices] = useState<Record<string, string>>({});
  const [capturing, setCapturing] = useState(false);
  /** Layers that failed on the last run, by layer id (shown over the map with a Retry button). */
  const [failed, setFailed] = useState<Record<string, string>>({});
  /** Bumped to load the layers again (automatic retry, or the Retry button). */
  const [retryTick, setRetryTick] = useState(0);
  /** The latest layer run has finished (the picture for the PDF is only taken after that). */
  const [layersSettled, setLayersSettled] = useState(false);
  const retries = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Ground width shown across the live map, for the scale bar. */
  const [liveWidthM, setLiveWidthM] = useState<number | null>(null);
  const ctx: MapContext = { projectId, boundary, values };
  const valuesKey = usedValuesKey(figureMap.layers, values);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const figureMapRef = useRef(figureMap);
  figureMapRef.current = figureMap;
  const callbacks = useRef({ onViewChange, onSnapshot, onLayerInfo });
  callbacks.current = { onViewChange, onSnapshot, onLayerInfo };
  /** What the layers last reported, so the land-cover legend can be added to it after a move. */
  const lastInfo = useRef<LayerInfo | null>(null);

  /**
   * Report the classes now in view for any land-cover (NLCD, B2) or crop (CDL, B4) layer: the
   * legend lists them, and the notes describe them ({{map_land_cover}}, {{map_crops}}).
   */
  const refreshClasses = (map: mapboxgl.Map) => {
    const info = lastInfo.current;
    const visible = figureMapRef.current.layers.filter((l) => l.visible);
    const nlcd = visible.filter(isNlcdLayer);
    const cdl = visible.filter(isCdlLayer);
    if (!info || (!nlcd.length && !cdl.length)) return;
    const year = cdl.length ? cdlYear(cdl[0]) : 0;
    // Annual NLCD of a year (C5): its own map, compared with the earliest year for the note.
    const landYear = nlcd.length && isNlcdYearLayer(nlcd[0]) ? nlcdLayerYear(nlcd[0]) : 0;
    Promise.all([
      nlcd.length ? nlcdSharesInView(map, landYear || undefined) : null,
      cdl.length ? cdlSharesInView(map, ctxRef.current.boundary, year) : null,
      landYear > NLCD_FIRST_YEAR ? nlcdSharesInView(map, NLCD_FIRST_YEAR).catch(() => null) : null,
    ])
      .then(([shares, crops, firstYear]) => {
        if (mapRef.current !== map || lastInfo.current !== info) return;
        const classes: Record<string, LegendItem[]> = {};
        const mapFacts: Record<string, string> = {};
        if (shares) {
          const codes = [...shares.entries()].filter(([, share]) => share >= 0.0002).map(([code]) => code);
          const rows = nlcdLegend(codes);
          nlcd.forEach((l) => (classes[l.id] = rows));
          const byLabel = new Map(NLCD_CLASSES.filter((c) => shares.has(c.code)).map((c) => [c.label, shares.get(c.code) ?? 0]));
          mapFacts.map_land_cover = landYear
            ? annualLandCoverText(shares, landYear, firstYear ? { year: NLCD_FIRST_YEAR, shares: firstYear } : null)
            : mapLandCoverText(byLabel);
        }
        if (crops) {
          const rows = cdlLegend(crops.all);
          cdl.forEach((l) => (classes[l.id] = rows));
          mapFacts.map_crops = cdlNote(crops.site, crops.nearby, year);
        }
        callbacks.current.onLayerInfo({ ...info, classes: { ...info.classes, ...classes }, mapFacts: { ...info.mapFacts, ...mapFacts } });
      })
      .catch((err) => console.warn("Report Builder: land cover / crop classes unavailable", err));
  };
  const lastSnapshotKey = useRef<string | null>(
    figureMap.snapshot_file_id &&
      (!figureMap.snapshot_key ||
        figureMap.snapshot_key === fingerprint(snapshotKey(figureMap, boundary, usedValuesKey(figureMap.layers, values))))
      ? snapshotKey(figureMap, boundary, usedValuesKey(figureMap.layers, values))
      : null
  );

  // A picture that was forgotten (missing from storage) is taken again once the map loads.
  useEffect(() => {
    if (!figureMap.snapshot_file_id) lastSnapshotKey.current = null;
  }, [figureMap.snapshot_file_id]);

  const isLive = live && figureMap.mode === "live";

  const recordView = (map: mapboxgl.Map) => {
    const c = map.getCenter();
    callbacks.current.onViewChange({
      center: [Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))],
      zoom: Number(map.getZoom().toFixed(3)),
      bearing: Number(map.getBearing().toFixed(1)),
    });
  };

  const [basemapFallback, setBasemapFallback] = useState<string | null>(null);

  // Create / destroy the live map (after its basemap style is ready: Google needs a session first).
  useEffect(() => {
    if (!isLive || !containerRef.current) return;
    let cancelled = false;
    let created: mapboxgl.Map | null = null;
    const view = figureMapRef.current.view;
    void loadBasemapStyle(view.basemap).then(({ style, fallbackReason }) => {
      if (cancelled || !containerRef.current) return;
      setBasemapFallback(fallbackReason ?? null);
      created = createMap(containerRef.current, style);
    });

    const createMap = (container: HTMLDivElement, style: string | mapboxgl.Style) => {
      // Start on the saved view, else framed on the site, so the map never opens on a whole-country globe.
      const siteBounds = siteFrame(ctxRef.current.boundary, figureMapRef.current, imageryRef.current);
      const camera: Partial<mapboxgl.MapboxOptions> = view.center
        ? { center: view.center as [number, number], zoom: view.zoom ?? 15 }
        : siteBounds
          ? { bounds: siteBounds, fitBoundsOptions: FIT_OPTIONS }
          : { center: [-98.5, 39.8], zoom: 3 };
      const map = new mapboxgl.Map({
        container,
        style,
        ...camera,
        bearing: view.bearing ?? 0,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        cooperativeGestures: true,
        fadeDuration: 0,
        localFontFamily: MAP_LABEL_FONT,
        // Bottom-left is the scale bar's place (as in the PDF); the logo goes with the attribution.
        logoPosition: "bottom-right",
        // EPSA layers come from GeoServer and the backend tile proxies, which need the user's token.
        transformRequest: mapTransformRequest,
      });
      map.addControl(new mapboxgl.AttributionControl({ compact: true }), "bottom-right");
      mapRef.current = map;

      registerFit?.(() => {
        // A map fitted to a layer (search ring, county, state) goes back to that frame; others to the site.
        const v = figureMapRef.current.view;
        const target = v.fit_to && lastInfo.current ? layerFrame(lastInfo.current, v) : null;
        if (target) {
          map.fitBounds(target, { padding: 30, duration: 0, maxZoom: 17 }, { fit: true });
          return;
        }
        const bounds = siteFrame(ctxRef.current.boundary, figureMapRef.current, imageryRef.current);
        if (bounds) map.fitBounds(bounds, { ...FIT_OPTIONS, duration: 0 }, { fit: true });
      });

      map.on("style.load", () => setReady(true));
      // Keep the scale bar current while panning and zooming (at most once a frame).
      let scaleFrame = 0;
      const updateScale = () => {
        if (scaleFrame) return;
        scaleFrame = requestAnimationFrame(() => {
          scaleFrame = 0;
          setLiveWidthM(mapWidthMetres(map));
        });
      };
      map.on("move", updateScale);
      map.on("resize", updateScale);
      map.once("load", updateScale);
      map.on("moveend", () => refreshClasses(map));
      // A topographic map is one picture for one area: cut it again once the view leaves that
      // area or zooms well into it.
      map.on("moveend", () => {
        if (topoNeedsRefresh(map)) setViewTick((t) => t + 1);
      });
      map.on("moveend", (e) => {
        if (!(e as { originalEvent?: unknown }).originalEvent && !(e as { fit?: boolean }).fit) return;
        recordView(map);
      });
      // Remember the starting frame so the saved map picture and the PDF match what is shown.
      map.once("load", () => {
        const v = figureMapRef.current.view;
        if (!v.center && !v.fit_to && siteBounds) recordView(map);
      });
      return map;
    };

    return () => {
      cancelled = true;
      registerFit?.(null);
      setReady(false);
      created?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive]);

  // "Refit all maps" (or a cleared view): frame the site again on a map that is already open.
  const viewCleared = !figureMap.view.center;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !viewCleared) return;
    const v = figureMapRef.current.view;
    if (v.fit_to) {
      // Framed on a layer: once its data is in (the layer run frames it otherwise).
      const target = lastInfo.current ? layerFrame(lastInfo.current, v) : null;
      if (target) map.fitBounds(target, { padding: 30, duration: 0, maxZoom: 17 }, { fit: true });
      return;
    }
    const bounds = siteFrame(ctxRef.current.boundary, figureMapRef.current, imageryRef.current);
    if (bounds) map.fitBounds(bounds, { ...FIT_OPTIONS, duration: 0 }, { fit: true });
  }, [viewCleared, ready]);

  // The site boundary loads separately; if it arrives after the map, frame the site once it does.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !boundary || figureMapRef.current.view.center || figureMapRef.current.view.fit_to) return;
    const bounds = siteFrame(boundary, figureMapRef.current, imageryRef.current);
    if (bounds) map.fitBounds(bounds, { ...FIT_OPTIONS, duration: 0 }, { fit: true });
  }, [boundary]);

  // Basemap change.
  const basemap = figureMap.view.basemap;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let current = true;
    void loadBasemapStyle(basemap).then(({ style, fallbackReason }) => {
      if (!current || mapRef.current !== map) return;
      setBasemapFallback(fallbackReason ?? null);
      setReady(false);
      map.setStyle(style);
    });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basemap]);

  // Draw layers whenever they (or the boundary) change.
  const layersKey = JSON.stringify(figureMap.layers);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    let current = true;
    setLayersSettled(false);
    // Say what is loading if it takes more than a moment (a topographic map can take 15–25 s
    // the first time its USGS sheets are downloaded).
    const loadingTimer = setTimeout(() => {
      if (current) setLayersLoading(loadingMessage(figureMapRef.current.layers));
    }, 400);
    applyLayers(map, figureMapRef.current.layers, ctxRef.current, () => current).then((info) => {
      clearTimeout(loadingTimer);
      if (!current) return;
      setLayersLoading(null);
      setLayersSettled(true);
      lastInfo.current = info;
      setProfile(info.profile ?? null);
      setNotices(info.notices ?? {});
      setFailed(info.errors);
      // A failed layer is often a service hiccup: try again by itself, twice, before giving up.
      if (Object.keys(info.errors).length && retries.current < RETRY_AFTER_MS.length) {
        const wait = RETRY_AFTER_MS[retries.current++];
        retryTimer.current = setTimeout(() => setRetryTick((t) => t + 1), wait);
      } else if (!Object.keys(info.errors).length) {
        retries.current = 0;
      }
      callbacks.current.onLayerInfo(info);
      refreshClasses(map);
      // First view of a map framed on a layer (A1 on the state, F3 on its search ring): frame it once its data is in.
      const v = figureMapRef.current.view;
      const target = layerFrame(info, v);
      if (!v.center && target) map.fitBounds(target, { padding: 30, duration: 0, maxZoom: 17 }, { fit: true });
    }).catch(() => {
      // Layer errors are reported per layer; this only makes sure the badge never sticks.
      clearTimeout(loadingTimer);
      if (current) {
        setLayersLoading(null);
        setLayersSettled(true);
      }
    });
    return () => {
      // A run replaced by a newer one leaves its badge for the newer run to keep or clear.
      current = false;
      clearTimeout(loadingTimer);
    };
  }, [ready, layersKey, boundary, valuesKey, viewTick, retryTick]);

  // A changed map starts its automatic retries afresh; leaving the page cancels a pending one.
  useEffect(() => {
    retries.current = 0;
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [layersKey]);
  const retryNow = () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retries.current = 0;
    setFailed({});
    setRetryTick((t) => t + 1);
  };

  // Tell the page what the map is doing (its status in the page bar and the toolbar).
  const activityRef = useRef(onActivity);
  activityRef.current = onActivity;
  const activity: MapActivity = capturing ? "saving" : layersLoading ? "loading" : null;
  useEffect(() => {
    activityRef.current?.(activity);
  }, [activity]);
  useEffect(() => () => activityRef.current?.(null), []);

  // Keep a print-quality picture of the map for the PDF.
  const key = snapshotKey(figureMap, boundary, valuesKey);
  useEffect(() => {
    if (!isLive || !ready || !layersSettled || key === lastSnapshotKey.current) return;
    // A picture missing a layer would go into the PDF unnoticed: wait until every layer loads.
    if (Object.keys(failed).length) return;
    const timer = setTimeout(async () => {
      const map = mapRef.current;
      if (!map) return;
      const c = map.getCenter();
      const canvas = map.getCanvas();
      setCapturing(true);
      try {
        const { blob, widthM } = await captureMapImage(figureMapRef.current, ctxRef.current, {
          center: [c.lng, c.lat],
          zoom: map.getZoom(),
          bearing: map.getBearing(),
          width: canvas.clientWidth,
          height: canvas.clientHeight,
        });
        const uploaded = await uploadReportFile(projectId, blob, `map-${figureLabel}.jpg`);
        lastSnapshotKey.current = key;
        callbacks.current.onSnapshot(uploaded.file_id, widthM ?? mapWidthMetres(map), fingerprint(key));
      } catch (err) {
        console.warn("Report Builder: map snapshot failed", err);
      } finally {
        setCapturing(false);
      }
    }, SNAPSHOT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [figureLabel, isLive, key, projectId, ready, layersSettled, failed]);

  if (figureMap.mode === "image") {
    return figureMap.image_file_id ? (
      <StoredImage
        projectId={projectId}
        fileId={figureMap.image_file_id}
        pdfPage={figureMap.image_pdf_page}
        alt={`Map for ${figureLabel}`}
      />
    ) : (
      <div className="flex h-full w-full items-center justify-center bg-[#eeeeee] text-[12px] text-[#8c8c8c]">
        Upload a map image or PDF
      </div>
    );
  }

  if (!isLive) {
    return figureMap.snapshot_file_id ? (
      <div className="relative h-full w-full">
        <StoredImage
          projectId={projectId}
          fileId={figureMap.snapshot_file_id}
          pdfPage={1}
          alt={`Map for ${figureLabel}`}
          onMissing={() => figureMap.snapshot_file_id && onSnapshotMissing?.(figureMap.snapshot_file_id)}
        />
        <ScaleBar widthM={figureMap.width_m} />
      </div>
    ) : (
      <div className="flex h-full w-full items-center justify-center bg-[#eeeeee] text-[12px] text-[#8c8c8c]">
        Map loads when you scroll here
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {/* Inline: mapbox-gl.css sets .mapboxgl-map { position: relative }, which would cancel an "absolute" class and leave the map 0px tall. */}
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />
      <ScaleBar widthM={liveWidthM} />
      {basemapFallback ? (
        <div className="absolute left-1 top-1 z-10 rounded bg-amber-100/95 px-1.5 py-0.5 text-[9px] text-amber-900" title={basemapFallback}>
          Google imagery unavailable – showing Mapbox satellite
        </div>
      ) : null}
      {profile ? <ProfileOverlay profile={profile} /> : null}
      {layersLoading ? (
        <div
          role="status"
          className="pointer-events-none absolute left-1/2 top-2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-medium text-neutral-700 shadow print:hidden"
        >
          <Loader2 className="h-3 w-3 animate-spin text-sky-600" /> {layersLoading}
        </div>
      ) : null}
      {/* At the bottom, above the scale bar, so the map buttons at the top stay usable. */}
      {Object.keys(failed).length && !layersLoading ? (
        <div role="alert" className="absolute bottom-12 left-2 right-2 z-20 flex items-start gap-2 rounded-md border border-red-300 bg-red-50/95 px-2.5 py-1.5 text-[11px] text-red-900 shadow print:hidden">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {Object.keys(failed).length === 1 ? "A layer could not be loaded" : `${Object.keys(failed).length} layers could not be loaded`}
              {retries.current < RETRY_AFTER_MS.length ? " – trying again…" : ""}
            </div>
            {Object.entries(failed).map(([id, message]) => (
              <div key={id} className="truncate" title={message}>
                {figureMap.layers.find((l) => l.id === id)?.name ?? "Layer"}: {message}
              </div>
            ))}
            <div className="text-red-800/80">The map picture for export is not saved until every layer loads.</div>
          </div>
          <button type="button" onClick={retryNow}
            className="pointer-events-auto flex shrink-0 items-center gap-1 rounded border border-red-300 bg-white px-2 py-0.5 font-medium text-red-800 hover:bg-red-100">
            <RotateCw className="h-3 w-3" /> Retry
          </button>
        </div>
      ) : null}
      {Object.keys(notices).length && !Object.keys(failed).length && !layersLoading ? (
        <div role="status" className="absolute bottom-12 left-2 right-2 z-20 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50/95 px-2.5 py-1.5 text-[11px] text-amber-900 shadow print:hidden">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            {Object.entries(notices).map(([id, message]) => (
              <div key={id}>{message}</div>
            ))}
          </div>
          <button type="button" onClick={retryNow}
            className="pointer-events-auto flex shrink-0 items-center gap-1 rounded border border-amber-300 bg-white px-2 py-0.5 font-medium text-amber-900 hover:bg-amber-100">
            <RotateCw className="h-3 w-3" /> Retry
          </button>
        </div>
      ) : null}
      {capturing ? (
        <div className="pointer-events-none absolute bottom-1 right-8 z-10 flex items-center gap-1 rounded bg-white/85 px-1.5 py-0.5 text-[9px] text-neutral-600 print:hidden">
          <Loader2 className="h-2.5 w-2.5 animate-spin" /> Saving map for export…
        </div>
      ) : null}
    </div>
  );
}

export default ReportMapView;
