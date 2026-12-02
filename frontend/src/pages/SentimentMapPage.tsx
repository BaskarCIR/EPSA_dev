import mapboxgl from "mapbox-gl/dist/mapbox-gl.js";
import "mapbox-gl/dist/mapbox-gl.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { LayoutDashboard, Loader2, Map } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/theme-context";
import { GEOSERVER_BASE_URL, mapTransformRequest } from "@/lib/geoserver";
import { CountyDetailDrawer } from "@/components/sentiment-map/CountyDetailDrawer";
import { CountySearch } from "@/components/sentiment-map/CountySearch";
import { ModuleToggle } from "@/components/sentiment-map/ModuleToggle";
import { SentimentLegend } from "@/components/sentiment-map/SentimentLegend";
import { MapFloatingPanel } from "@/components/sentiment-map/MapFloatingPanel";
import { StateRankingPanel } from "@/components/sentiment-map/StateRankingPanel";
import { StatsStrip } from "@/components/sentiment-map/StatsStrip";
import { TimelinePlayer, type PlaySpeed } from "@/components/sentiment-map/TimelinePlayer";
import {
  fetchSentimentCounty,
  fetchSentimentMapStats,
  fetchStateRankings,
  identifySentimentCounty,
  type CountyDetail,
  type IdentifyFeature,
  type MapStats,
  type StateRank,
} from "@/components/sentiment-map/api";
import {
  SENTIMENT_MODULES,
  SENTIMENT_WINDOWS,
  cqlFilter,
  parseModuleParam,
  parseWindowParam,
  displaySentiment,
  isHiddenSentiment,
  sentimentFill,
  windowQueryParam,
  type SentimentModuleId,
  type SentimentWindow,
} from "@/components/sentiment-map/constants";
import { toast } from "sonner";

const HIGHLIGHT_SOURCE = "csa-selected-county";
const HIGHLIGHT_FILL = "csa-selected-fill";
const HIGHLIGHT_LINE = "csa-selected-line";
const HIGHLIGHT_HALO = "csa-selected-halo";
const DEFAULT_CENTER: [number, number] = [-96.8, 39.5];
const DEFAULT_ZOOM = 3.85;
const HOVER_MS = 140;
const RASTER_OPACITY = 0.85;
const FADE_MS = 560;
const TILE_WAIT_MS = 2500;
const PLAY_DWELL_MS: Record<PlaySpeed, number> = { 0.5: 2400, 1: 1400, 2: 720 };
const PLAY_FADE_MS: Record<PlaySpeed, number> = { 0.5: 1100, 1: 720, 2: 400 };

let choroplethFadeRaf = 0;

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function cancelChoroplethFade() {
  if (!choroplethFadeRaf) return;
  globalThis.cancelAnimationFrame(choroplethFadeRaf);
  choroplethFadeRaf = 0;
}

function layerOpacity(map: mapboxgl.Map, layerId: string) {
  const value = map.getPaintProperty(layerId, "raster-opacity");
  return typeof value === "number" ? value : 0;
}

type RasterSource = mapboxgl.RasterTileSource & { setTiles?: (next: string[]) => void };

const CHORO_SLOTS = SENTIMENT_WINDOWS.map((timeWindow) => ({
  timeWindow,
  sourceId: `csa-analysis-${windowQueryParam(timeWindow)}`,
  layerId: `csa-analysis-fill-${windowQueryParam(timeWindow)}`,
}));

function slotFor(timeWindow: SentimentWindow) {
  return CHORO_SLOTS.find((slot) => slot.timeWindow === timeWindow) ?? CHORO_SLOTS[0];
}

function cacheKey(moduleId: SentimentModuleId, timeWindow: SentimentWindow) {
  return `${moduleId}:${timeWindow}`;
}

function dbTypeFor(moduleId: SentimentModuleId): string {
  return SENTIMENT_MODULES.find((item) => item.id === moduleId)?.dbType ?? "Solar";
}

function buildWmsTiles(moduleId: SentimentModuleId, timeWindow: SentimentWindow): string[] {
  const filter = encodeURIComponent(cqlFilter(dbTypeFor(moduleId), timeWindow));
  return [
    `${GEOSERVER_BASE_URL}/wms?`
      + "SERVICE=WMS"
      + "&VERSION=1.1.1"
      + "&REQUEST=GetMap"
      + "&FORMAT=image%2Fpng"
      + "&TRANSPARENT=true"
      + "&STYLES="
      + "&LAYERS=epsa:csa_analysis_map"
      + `&CQL_FILTER=${filter}`
      + "&SRS=EPSG:3857"
      + "&WIDTH=256"
      + "&HEIGHT=256"
      + "&BBOX={bbox-epsg-3857}",
  ];
}

function waitForSource(map: mapboxgl.Map, sourceId: string, timeoutMs = TILE_WAIT_MS) {
  if (!map.getSource(sourceId)) return Promise.resolve();
  if (map.isSourceLoaded(sourceId)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      map.off("sourcedata", onData);
      globalThis.clearTimeout(timer);
      resolve();
    };
    const onData = (event: { sourceId?: string }) => {
      if (event.sourceId === sourceId && map.isSourceLoaded(sourceId)) finish();
    };
    map.on("sourcedata", onData);
    const timer = globalThis.setTimeout(finish, timeoutMs);
  });
}

function waitForSourceReload(map: mapboxgl.Map, sourceId: string, timeoutMs = TILE_WAIT_MS) {
  if (!map.getSource(sourceId)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      map.off("sourcedata", onData);
      map.off("idle", finish);
      globalThis.clearTimeout(timer);
      resolve();
    };
    const onData = (event: { sourceId?: string; isSourceLoaded?: boolean }) => {
      if (event.sourceId === sourceId && (event.isSourceLoaded || map.isSourceLoaded(sourceId))) {
        finish();
      }
    };
    map.on("sourcedata", onData);
    map.once("idle", finish);
    const timer = globalThis.setTimeout(finish, timeoutMs);
  });
}

function fadeChoroplethTo(
  map: mapboxgl.Map,
  timeWindow: SentimentWindow,
  duration = FADE_MS
) {
  cancelChoroplethFade();
  const incoming = slotFor(timeWindow);
  if (!map.getLayer(incoming.layerId)) {
    raiseHighlight(map);
    return;
  }

  for (const slot of CHORO_SLOTS) {
    if (!map.getLayer(slot.layerId)) continue;
    map.setPaintProperty(slot.layerId, "raster-opacity-transition", { duration: 0, delay: 0 });
  }

  const outgoing = CHORO_SLOTS.find(
    (slot) =>
      slot.layerId !== incoming.layerId &&
      map.getLayer(slot.layerId) &&
      layerOpacity(map, slot.layerId) > 0.08
  );

  const snapToWindow = () => {
    for (const slot of CHORO_SLOTS) {
      if (!map.getLayer(slot.layerId)) continue;
      map.setPaintProperty(
        slot.layerId,
        "raster-opacity",
        slot.timeWindow === timeWindow ? RASTER_OPACITY : 0
      );
    }
    raiseHighlight(map);
  };

  if (duration <= 0 || !outgoing) {
    snapToWindow();
    return;
  }

  map.setPaintProperty(incoming.layerId, "raster-opacity", RASTER_OPACITY);
  map.moveLayer(incoming.layerId, outgoing.layerId);
  const fromOut = layerOpacity(map, outgoing.layerId);
  const started = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, (now - started) / duration);
    const eased = easeInOutCubic(progress);
    if (map.getLayer(outgoing.layerId)) {
      map.setPaintProperty(outgoing.layerId, "raster-opacity", fromOut * (1 - eased));
    }
    if (progress < 1) {
      choroplethFadeRaf = globalThis.requestAnimationFrame(step);
      return;
    }
    choroplethFadeRaf = 0;
    snapToWindow();
  };
  raiseHighlight(map);
  choroplethFadeRaf = globalThis.requestAnimationFrame(step);
}

function ensureChoroplethSlots(
  map: mapboxgl.Map,
  moduleId: SentimentModuleId,
  windows: readonly SentimentWindow[],
  activeWindow: SentimentWindow,
  replaceTiles = false
) {
  for (const timeWindow of windows) {
    const slot = slotFor(timeWindow);
    const tiles = buildWmsTiles(moduleId, slot.timeWindow);
    const existing = map.getSource(slot.sourceId) as RasterSource | undefined;
    if (existing && replaceTiles) {
      if (map.getLayer(slot.layerId)) map.removeLayer(slot.layerId);
      map.removeSource(slot.sourceId);
    }
    if (!map.getSource(slot.sourceId)) {
      map.addSource(slot.sourceId, {
        type: "raster",
        tiles,
        tileSize: 256,
        minzoom: 2,
        maxzoom: 12,
        attribution: "EPSA county sentiment",
      });
    }
    if (!map.getLayer(slot.layerId)) {
      map.addLayer({
        id: slot.layerId,
        type: "raster",
        source: slot.sourceId,
        paint: {
          "raster-opacity": slot.timeWindow === activeWindow ? RASTER_OPACITY : 0,
          "raster-opacity-transition": { duration: 0, delay: 0 },
          "raster-fade-duration": 0,
        },
      });
    }
  }
  raiseHighlight(map);
}

function ensureChoroplethLayers(
  map: mapboxgl.Map,
  moduleId: SentimentModuleId,
  activeWindow: SentimentWindow,
  replaceTiles = false
) {
  ensureChoroplethSlots(map, moduleId, SENTIMENT_WINDOWS, activeWindow, replaceTiles);
}

function prefetchIdleWindows(
  map: mapboxgl.Map,
  moduleId: SentimentModuleId,
  activeWindow: SentimentWindow
) {
  const others = SENTIMENT_WINDOWS.filter((window) => window !== activeWindow);
  ensureChoroplethSlots(map, moduleId, others, activeWindow);
}

async function syncChoropleth(
  map: mapboxgl.Map,
  moduleId: SentimentModuleId,
  timeWindow: SentimentWindow,
  previousModule: SentimentModuleId | null,
  duration = FADE_MS,
  isLatest: () => boolean = () => true
) {
  const moduleChanged = Boolean(previousModule && previousModule !== moduleId);
  if (moduleChanged) {
    for (const slot of CHORO_SLOTS) {
      if (map.getLayer(slot.layerId)) {
        map.setPaintProperty(slot.layerId, "raster-opacity", 0);
      }
    }
    ensureChoroplethLayers(map, moduleId, timeWindow, true);
    await waitForSourceReload(map, slotFor(timeWindow).sourceId);
  } else {
    ensureChoroplethSlots(map, moduleId, [timeWindow], timeWindow);
    await waitForSource(map, slotFor(timeWindow).sourceId);
  }
  if (!isLatest() || !map.getLayer(slotFor(timeWindow).layerId)) return false;
  fadeChoroplethTo(map, timeWindow, moduleChanged ? 0 : duration);
  prefetchIdleWindows(map, moduleId, timeWindow);
  return true;
}

function flattenCoords(geometry: GeoJSON.Geometry): [number, number][] {
  if (geometry.type === "Point") return [geometry.coordinates as [number, number]];
  if (geometry.type === "MultiPoint" || geometry.type === "LineString") {
    return geometry.coordinates as [number, number][];
  }
  if (geometry.type === "MultiLineString" || geometry.type === "Polygon") {
    return (geometry.coordinates as [number, number][][]).flat();
  }
  if (geometry.type === "MultiPolygon") {
    return (geometry.coordinates as [number, number][][][]).flat(2);
  }
  return [];
}

function geometryCenter(geometry: GeoJSON.Geometry): { lng: number; lat: number } | null {
  const coords = flattenCoords(geometry);
  if (!coords.length) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of coords) {
    minLng = Math.min(minLng, lng);
    minLat = Math.min(minLat, lat);
    maxLng = Math.max(maxLng, lng);
    maxLat = Math.max(maxLat, lat);
  }
  return { lng: (minLng + maxLng) / 2, lat: (minLat + maxLat) / 2 };
}

function mapPageUrl(lat: number, lng: number, zoom = 8) {
  const params = new URLSearchParams({
    lat: lat.toFixed(5),
    lng: lng.toFixed(5),
    zoom: String(zoom),
  });
  return `/map?${params.toString()}`;
}

function placeLabel(state: string, county: string) {
  const nice = (value: string) =>
    value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
  return `${nice(county)} County, ${nice(state)}`;
}

function setCountyHighlight(map: mapboxgl.Map, geometry?: GeoJSON.Geometry | null) {
  const data: GeoJSON.Feature | GeoJSON.FeatureCollection = geometry
    ? { type: "Feature", properties: {}, geometry }
    : { type: "FeatureCollection", features: [] };
  const existing = map.getSource(HIGHLIGHT_SOURCE) as mapboxgl.GeoJSONSource | undefined;
  if (!existing) {
    map.addSource(HIGHLIGHT_SOURCE, { type: "geojson", data });
    map.addLayer({
      id: HIGHLIGHT_FILL,
      type: "fill",
      source: HIGHLIGHT_SOURCE,
      paint: { "fill-color": "#111827", "fill-opacity": 0.1 },
    });
    map.addLayer({
      id: HIGHLIGHT_HALO,
      type: "line",
      source: HIGHLIGHT_SOURCE,
      paint: { "line-color": "#ffffff", "line-width": 4 },
    });
    map.addLayer({
      id: HIGHLIGHT_LINE,
      type: "line",
      source: HIGHLIGHT_SOURCE,
      paint: { "line-color": "#111827", "line-width": 2 },
    });
    return;
  }
  existing.setData(data);
}

function raiseHighlight(map: mapboxgl.Map) {
  if (map.getLayer(HIGHLIGHT_FILL)) map.moveLayer(HIGHLIGHT_FILL);
  if (map.getLayer(HIGHLIGHT_HALO)) map.moveLayer(HIGHLIGHT_HALO);
  if (map.getLayer(HIGHLIGHT_LINE)) map.moveLayer(HIGHLIGHT_LINE);
}

function fitCountyOutline(map: mapboxgl.Map, geometry: GeoJSON.Geometry, drawerOpen: boolean) {
  const coords = flattenCoords(geometry);
  if (coords.length === 0) return;
  const bounds = coords.reduce(
    (next, coord) => next.extend(coord),
    new mapboxgl.LngLatBounds(coords[0], coords[0])
  );
  map.fitBounds(bounds, {
    padding: { top: 48, bottom: 140, left: 40, right: drawerOpen ? 400 : 40 },
    maxZoom: 8,
    duration: 700,
    essential: true,
  });
}

export default function SentimentMapPage() {
  const navigate = useNavigate();
  const { theme } = useTheme();
  const isDarkMode =
    theme === "dark" ||
    (theme === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playTimer = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const choroModuleRef = useRef<SentimentModuleId | null>(null);
  const choroSeqRef = useRef(0);
  const playingRef = useRef(false);
  const playSpeedRef = useRef<PlaySpeed>(1);
  const panelReadyRef = useRef<Record<string, Promise<void>>>({});
  const hoverTimer = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const hoverSeq = useRef(0);
  const hoverMissRef = useRef(false);
  const drawerOpenRef = useRef(false);
  const detailRef = useRef<CountyDetail | null>(null);
  const loadSeq = useRef(0);
  const moduleRef = useRef<SentimentModuleId>("solar");
  const timeWindowRef = useRef<SentimentWindow>("3 months");
  const deepLinkDone = useRef(false);
  const writeUrlRef = useRef<(
    nextModule: SentimentModuleId,
    nextWindow: SentimentWindow,
    county?: { state: string; county: string } | null
  ) => void>(() => undefined);

  const [searchParams] = useSearchParams();
  const [mapReady, setMapReady] = useState(false);
  const [tilesReady, setTilesReady] = useState(false);
  const [moduleId, setModuleId] = useState<SentimentModuleId>(() =>
    parseModuleParam(searchParams.get("type"))
  );
  const [timeWindow, setTimeWindow] = useState<SentimentWindow>(() =>
    parseWindowParam(searchParams.get("window"))
  );
  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<PlaySpeed>(1);
  const [statsCache, setStatsCache] = useState<Partial<Record<string, MapStats>>>({});
  const [ranksCache, setRanksCache] = useState<Partial<Record<string, StateRank[]>>>({});
  const [hover, setHover] = useState<IdentifyFeature | null>(null);
  const [hoverLoading, setHoverLoading] = useState(false);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const hoverRef = useRef<IdentifyFeature | null>(null);
  const setHoverLoadingRef = useRef<(next: boolean) => void>(() => undefined);
  const [detail, setDetail] = useState<CountyDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const beginCountyLoadRef = useRef<(label?: string) => void>(() => undefined);
  const cancelCountyLoadRef = useRef<(keepExisting?: boolean) => void>(() => undefined);
  const openCountyRef = useRef<(
    state: string,
    county: string,
    fly?: { lng: number; lat: number },
    nextModule?: SentimentModuleId
  ) => Promise<void>>(async () => undefined);

  const panelOpen = Boolean(detail || detailLoading);
  const activeCacheKey = cacheKey(moduleId, timeWindow);
  const stats = statsCache[activeCacheKey] ?? null;
  const stateRanks = ranksCache[activeCacheKey];
  const statsLoading = !stats;
  const ranksLoading = stateRanks === undefined;

  moduleRef.current = moduleId;
  timeWindowRef.current = timeWindow;
  playingRef.current = playing;
  playSpeedRef.current = playSpeed;
  detailRef.current = detail;
  hoverRef.current = hover;
  drawerOpenRef.current = panelOpen;
  setHoverLoadingRef.current = setHoverLoading;

  const beginCountyLoad = useCallback((label?: string) => {
    setDetailLoading(true);
    setPendingLabel(label ?? "County");
    setHover(null);
    setHoverLoading(false);
  }, []);

  const cancelCountyLoad = useCallback((keepExisting = false) => {
    setDetailLoading(false);
    if (!keepExisting && !detailRef.current) {
      setPendingLabel(null);
    }
  }, []);

  beginCountyLoadRef.current = beginCountyLoad;
  cancelCountyLoadRef.current = cancelCountyLoad;

  const writeUrl = useCallback(
    (
      nextModule: SentimentModuleId,
      nextWindow: SentimentWindow,
      county?: { state: string; county: string } | null
    ) => {
      const params = new URLSearchParams(window.location.search);
      params.set("type", nextModule);
      params.set("window", windowQueryParam(nextWindow));
      if (county) {
        params.set("state", county.state);
        params.set("county", county.county);
      } else {
        params.delete("state");
        params.delete("county");
      }
      const next = `${window.location.pathname}?${params.toString()}`;
      if (`${window.location.pathname}${window.location.search}` !== next) {
        window.history.replaceState(window.history.state, "", next);
      }
    },
    []
  );
  writeUrlRef.current = writeUrl;

  useEffect(() => {
    if (detail) {
      setPlaying(false);
    }
  }, [detail]);

  useEffect(() => {
    mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let map: mapboxgl.Map | null = null;
    let observer: ResizeObserver | null = null;
    let onWindowResize: (() => void) | null = null;

    const attachMap = () => {
      if (cancelled || map || container.clientWidth < 8 || container.clientHeight < 8) return;

      map = new mapboxgl.Map({
        container,
        style: "mapbox://styles/mapbox/light-v11",
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        projection: "mercator",
        pitch: 0,
        bearing: 0,
        maxPitch: 0,
        dragRotate: false,
        pitchWithRotate: false,
        transformRequest: mapTransformRequest,
      });
      mapRef.current = map;
      map.addControl(
        new mapboxgl.NavigationControl({
          showCompass: true,
          showZoom: true,
          visualizePitch: true,
        }),
        "top-left"
      );
      map.addControl(new mapboxgl.ScaleControl(), "bottom-left");

      const resizeMap = () => {
        map?.resize();
      };
      window.addEventListener("resize", resizeMap);

      map.on("load", () => {
        const readyMap = mapRef.current;
        if (!readyMap) return;
        if (typeof readyMap.setProjection === "function") {
          readyMap.setProjection("mercator");
        }
        readyMap.setPitch(0);
        resizeMap();
        const module = moduleRef.current;
        const active = timeWindowRef.current;
        ensureChoroplethSlots(readyMap, module, [active], active);
        choroModuleRef.current = module;
        setMapReady(true);
        setTilesReady(true);
        prefetchIdleWindows(readyMap, module, active);
      });
      map.on("style.load", () => {
        if (map && typeof map.setProjection === "function") {
          map.setProjection("mercator");
        }
      });

      const clearHover = () => {
        hoverSeq.current += 1;
        hoverMissRef.current = false;
        if (hoverTimer.current) {
          globalThis.clearTimeout(hoverTimer.current);
          hoverTimer.current = null;
        }
        setHover(null);
        setHoverLoadingRef.current(false);
        if (map) map.getCanvas().style.cursor = "";
      };

      const onMove = (event: mapboxgl.MapMouseEvent) => {
        if (!map) return;
        if (drawerOpenRef.current) return;
        setHoverPos({ x: event.point.x, y: event.point.y });
        if (!hoverRef.current && !hoverMissRef.current) {
          setHoverLoadingRef.current(true);
        }
        const { lng, lat } = event.lngLat;
        if (hoverTimer.current) globalThis.clearTimeout(hoverTimer.current);
        hoverTimer.current = globalThis.setTimeout(() => {
          const seq = hoverSeq.current + 1;
          hoverSeq.current = seq;
          if (hoverRef.current || !hoverMissRef.current) {
            setHoverLoadingRef.current(true);
          }
          void identifySentimentCounty(lng, lat, moduleRef.current, timeWindowRef.current)
            .then((feature) => {
              if (seq !== hoverSeq.current || !mapRef.current) return;
              setHoverLoadingRef.current(false);
              if (!feature || isHiddenSentiment(feature.sentiment)) {
                hoverMissRef.current = true;
                setHover(null);
                mapRef.current.getCanvas().style.cursor = "";
                return;
              }
              hoverMissRef.current = false;
              mapRef.current.getCanvas().style.cursor = "pointer";
              setHover(feature);
            })
            .catch(() => {
              if (seq === hoverSeq.current) setHoverLoadingRef.current(false);
            });
        }, HOVER_MS);
      };

      const onClick = async (event: mapboxgl.MapMouseEvent) => {
        if (!map) return;
        const seq = ++loadSeq.current;
        map.getCanvas().style.cursor = "wait";
        try {
          const feature = await identifySentimentCounty(
            event.lngLat.lng,
            event.lngLat.lat,
            moduleRef.current,
            timeWindowRef.current
          );
          if (seq !== loadSeq.current) return;
          if (!feature || isHiddenSentiment(feature.sentiment)) {
            return;
          }
          beginCountyLoadRef.current(feature.label);
          await openCountyRef.current(feature.state_name, feature.county_name);
          if (seq !== loadSeq.current) return;
          writeUrlRef.current(moduleRef.current, timeWindowRef.current, {
            state: feature.state_name,
            county: feature.county_name,
          });
        } catch {
          if (seq === loadSeq.current) {
            cancelCountyLoadRef.current(Boolean(detailRef.current));
            toast.error("Could not load county sentiment details.");
          }
        } finally {
          if (mapRef.current && seq === loadSeq.current) {
            mapRef.current.getCanvas().style.cursor = "";
          }
        }
      };

      map.on("mousemove", onMove);
      map.on("mouseleave", clearHover);
      map.on("click", onClick);
      onWindowResize = resizeMap;
    };

    observer = new ResizeObserver(() => {
      if (!map) {
        attachMap();
        return;
      }
      map.resize();
    });
    observer.observe(container);
    attachMap();

    return () => {
      cancelled = true;
      cancelChoroplethFade();
      setMapReady(false);
      setTilesReady(false);
      if (hoverTimer.current) globalThis.clearTimeout(hoverTimer.current);
      observer?.disconnect();
      if (onWindowResize) window.removeEventListener("resize", onWindowResize);
      map?.remove();
      mapRef.current = null;
    };
    // Create the map once. Handlers read current module/window from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const seq = ++choroSeqRef.current;
    const previousModule = choroModuleRef.current;
    if (previousModule !== moduleId) {
      setTilesReady(false);
    }
    const fadeMs = playingRef.current ? PLAY_FADE_MS[playSpeedRef.current] : FADE_MS;
    void syncChoropleth(map, moduleId, timeWindow, previousModule, fadeMs, () => choroSeqRef.current === seq)
      .then((applied) => {
        if (!applied || choroSeqRef.current !== seq) return;
        choroModuleRef.current = moduleId;
        setTilesReady(true);
      })
      .catch(() => {
        if (choroSeqRef.current !== seq) return;
        setTilesReady(true);
      });
  }, [moduleId, timeWindow, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map?.isStyleLoaded() || !mapReady) return;
    setCountyHighlight(map, detail?.geometry);
    raiseHighlight(map);
  }, [detail, mapReady]);

  useEffect(() => {
    let cancelled = false;
    SENTIMENT_WINDOWS.forEach((window) => {
      const key = cacheKey(moduleId, window);
      const request = Promise.all([
        fetchSentimentMapStats(moduleId, window),
        fetchStateRankings(moduleId, window),
      ])
        .then(([stats, ranks]) => {
          if (cancelled) return;
          setStatsCache((current) => ({ ...current, [key]: stats }));
          setRanksCache((current) => ({ ...current, [key]: ranks.results }));
        })
        .catch(() => {
          if (cancelled) return;
          setRanksCache((current) => ({ ...current, [key]: current[key] ?? [] }));
        });
      panelReadyRef.current[key] = request;
    });
    return () => {
      cancelled = true;
    };
  }, [moduleId]);

  useEffect(() => {
    if (playing) return;
    writeUrl(
      moduleId,
      timeWindow,
      detail
        ? { state: detail.state_name, county: detail.county_name }
        : null
    );
  }, [moduleId, timeWindow, detail, playing, writeUrl]);

  useEffect(() => {
    if (deepLinkDone.current) return;
    const state = searchParams.get("state");
    const county = searchParams.get("county");
    if (!state || !county) {
      deepLinkDone.current = true;
      return;
    }
    deepLinkDone.current = true;
    loadSeq.current += 1;
    beginCountyLoad(placeLabel(state, county));
    void openCountyRef.current(state, county);
  }, [moduleId, searchParams]);

  useEffect(() => {
    if (!playing) {
      if (playTimer.current) globalThis.clearTimeout(playTimer.current);
      playTimer.current = null;
      return;
    }
    let cancelled = false;
    const schedule = () => {
      playTimer.current = globalThis.setTimeout(() => {
        void (async () => {
          const current = timeWindowRef.current;
          const next =
            SENTIMENT_WINDOWS[(SENTIMENT_WINDOWS.indexOf(current) + 1) % SENTIMENT_WINDOWS.length];
          const map = mapRef.current;
          const module = moduleRef.current;
          if (map?.isStyleLoaded()) {
            ensureChoroplethLayers(map, module, current);
            await waitForSource(map, slotFor(next).sourceId);
          }
          await panelReadyRef.current[cacheKey(module, next)];
          if (cancelled) return;
          setTimeWindow(next);
          if (!cancelled) schedule();
        })();
      }, PLAY_DWELL_MS[playSpeedRef.current]);
    };
    schedule();
    return () => {
      cancelled = true;
      if (playTimer.current) globalThis.clearTimeout(playTimer.current);
    };
  }, [playing, playSpeed]);

  const openCounty = async (
    state: string,
    county: string,
    fly?: { lng: number; lat: number },
    nextModule: SentimentModuleId = moduleId
  ) => {
    const seq = loadSeq.current;
    beginCountyLoad(placeLabel(state, county));
    try {
      const countyDetail = await fetchSentimentCounty(state, county, nextModule);
      if (seq !== loadSeq.current) return;
      setDetail(countyDetail);
      setPendingLabel(countyDetail.label);
      setPlaying(false);
      const map = mapRef.current;
      if (map && countyDetail.geometry) {
        setCountyHighlight(map, countyDetail.geometry);
        raiseHighlight(map);
        fitCountyOutline(map, countyDetail.geometry, true);
      } else if (fly && map) {
        map.flyTo({ center: [fly.lng, fly.lat], zoom: 8, essential: true });
      }
    } catch {
      if (seq !== loadSeq.current) return;
      toast.error("No sentiment data for that county.");
      if (!detailRef.current) setPendingLabel(null);
    } finally {
      if (seq === loadSeq.current) setDetailLoading(false);
    }
  };
  openCountyRef.current = openCounty;

  const handleLocate = async (lng: number, lat: number) => {
    const seq = ++loadSeq.current;
    try {
      const feature = await identifySentimentCounty(lng, lat, moduleId, timeWindow);
      if (seq !== loadSeq.current) return;
      if (!feature || isHiddenSentiment(feature.sentiment)) {
        toast.error("No county at that location.");
        return;
      }
      beginCountyLoad(feature.label);
      await openCounty(feature.state_name, feature.county_name);
    } catch {
      if (seq === loadSeq.current) {
        cancelCountyLoad(Boolean(detailRef.current));
      }
    }
  };

  const handleModuleChange = (id: SentimentModuleId) => {
    setModuleId(id);
    if (detail) {
      loadSeq.current += 1;
      void openCounty(detail.state_name, detail.county_name, undefined, id);
    }
  };

  const handleCloseDrawer = () => {
    loadSeq.current += 1;
    setDetail(null);
    setDetailLoading(false);
    setPendingLabel(null);
    if (mapRef.current) setCountyHighlight(mapRef.current, null);
  };

  const handleOpenInMap = () => {
    const fromGeom = detail?.geometry ? geometryCenter(detail.geometry) : null;
    if (fromGeom) {
      navigate(mapPageUrl(fromGeom.lat, fromGeom.lng));
      return;
    }
    const map = mapRef.current;
    if (map) {
      const center = map.getCenter();
      navigate(mapPageUrl(center.lat, center.lng, Math.max(8, Math.round(map.getZoom()))));
      return;
    }
    navigate("/map");
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <header className="z-20 flex h-12 shrink-0 items-center gap-4 border-b bg-background px-4">
        <div className="flex items-center gap-1">
          <img
            src={isDarkMode ? "/img/epsa_icon_white.png" : "/img/epsa_icon_dark.png"}
            alt="EPSA"
            className="h-10 w-auto p-1"
          />
          <span className="text-2xl leading-none">EPSA</span>
          <Button variant="ghost" size="sm" className="gap-2" onClick={() => navigate("/dashboard")}>
            <LayoutDashboard className="h-4 w-4" />
            Dashboard
          </Button>
          <Button variant="ghost" size="sm" className="gap-2" onClick={() => navigate("/map")}>
            <Map className="h-4 w-4" />
            Map
          </Button>
        </div>
        <h1 className="hidden text-sm font-medium text-muted-foreground md:block">
          County Sentiment
        </h1>
        <ModuleToggle value={moduleId} onChange={handleModuleChange} />
        <CountySearch map={mapReady ? mapRef.current : null} onLocate={handleLocate} />
      </header>

      <div className="relative min-h-0 min-w-0 flex-1">
        <div ref={containerRef} className="absolute inset-0 h-full w-full" />

        {!tilesReady && (
          <div className="absolute inset-0 z-[5] flex items-center justify-center bg-background/50">
            <div className="flex items-center gap-2 rounded-full border bg-background px-3.5 py-2 text-sm font-medium shadow-md">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              Loading map data…
            </div>
          </div>
        )}

        <div className="absolute left-3 top-24 z-20 md:left-14 md:top-3">
          <SentimentLegend />
        </div>

        {playing && tilesReady && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-[6] -translate-x-1/2">
            <div
              key={timeWindow}
              className="animate-in fade-in-0 rounded-full bg-background/90 px-3 py-1 text-sm font-semibold shadow-md duration-500"
            >
              {timeWindow}
            </div>
          </div>
        )}

        {detailLoading && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
            <div className="flex items-center gap-2 rounded-full border bg-background/95 px-3 py-1.5 text-xs font-medium shadow-md">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              Loading {pendingLabel && pendingLabel !== "County" ? pendingLabel : "county sentiment"}…
            </div>
          </div>
        )}

        {(hover || hoverLoading) && hoverPos && !panelOpen && (
          <div
            className="pointer-events-none absolute z-10 max-w-xs rounded-lg border bg-background px-2.5 py-2 text-xs shadow-lg"
            style={{ left: hoverPos.x + 14, top: hoverPos.y + 14 }}
          >
            {hover ? (
              <>
                <div className="flex items-center gap-1.5 font-medium">
                  <span className="min-w-0 truncate">{hover.label}</span>
                  {hoverLoading && (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" />
                  )}
                </div>
                {displaySentiment(hover.sentiment) && (
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-sm"
                      style={{ backgroundColor: sentimentFill(hover.sentiment) }}
                    />
                    {displaySentiment(hover.sentiment)}
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin text-primary" />
                Loading county…
              </div>
            )}
          </div>
        )}

        <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 w-[min(28rem,calc(100%-1.5rem))] -translate-x-1/2">
          <MapFloatingPanel className="pointer-events-auto px-3 py-2.5">
            <StatsStrip stats={stats} loading={statsLoading} />
            <div className="mt-2.5 border-t border-border/70 pt-2.5">
              <TimelinePlayer
                window={timeWindow}
                playing={playing}
                speed={playSpeed}
                onWindowChange={setTimeWindow}
                onPlayingChange={setPlaying}
                onSpeedChange={setPlaySpeed}
              />
            </div>
          </MapFloatingPanel>
        </div>

        {!panelOpen && (
          <div className="pointer-events-none absolute bottom-32 right-3 top-3 z-20 flex w-[min(20rem,calc(100%-1.5rem))] flex-col">
            <StateRankingPanel ranks={stateRanks ?? []} loading={ranksLoading} className="h-full min-h-0" />
          </div>
        )}

        {panelOpen && (
          <CountyDetailDrawer
            detail={detail}
            loading={detailLoading}
            pendingLabel={pendingLabel}
            window={timeWindow}
            onWindowChange={(next) => {
              setPlaying(false);
              setTimeWindow(next);
            }}
            onClose={handleCloseDrawer}
            onOpenInMap={handleOpenInMap}
          />
        )}
      </div>
    </div>
  );
}
