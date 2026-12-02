import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Globe2, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  describeReportBuilderError,
  uploadReportFile,
  type FigureMap,
  type LegendItem,
  type MapLayer,
} from "@/services/reportBuilder";
import { EPSA_FEATURE_LAYERS, KMZ_FOLDER_KEY, readKmz, newLayerId, parseArcgisUrl, REPORT_EPSA_LAYERS, type KmzFolder } from "./mapLayers";
import { DATASETS, datasetConfig } from "./regulatory";
import { CDL_YEAR, cdlYear } from "./cdl";
import { FIRST_IMAGERY_YEAR } from "./historicalImagery";
import { NLCD_FIRST_YEAR, NLCD_LAST_YEAR } from "./nlcdAnnual";
import { isSoilProperty, SOIL_PROPERTIES, type SoilProperty } from "./soilProperties";

interface Props {
  /** Needed for KMZ uploads; templates have no project, so KMZ is not offered there. */
  projectId: string | null;
  map: FigureMap;
  errors: Record<string, string>;
  onChange: (layers: MapLayer[], addLegend?: LegendItem) => void;
}

const KMZ_TYPES = ".kmz,.kml";

/** Colours for the layers made from a KMZ's folders, one each. */
const FOLDER_COLOURS = ["#FFD500", "#00B0F0", "#FF3B30", "#34C759", "#AF52DE", "#FF9500", "#FF2D92", "#5AC8FA", "#A2845E", "#FFFFFF"];

/** A KMZ read but not yet added: its folders, to choose which become layers. */
interface PendingKmz {
  file: File;
  folders: KmzFolder[];
  total: number;
  selected: Set<string>;
}

function newLayer(partial: Partial<MapLayer> & Pick<MapLayer, "name" | "source">): MapLayer {
  return { id: newLayerId(), visible: true, color: "#C00000", fill: null, opacity: 1, line_width: 2, ...partial };
}

export function MapLayersPanel({ projectId, map, errors, onChange }: Props) {
  const layers = map.layers;
  const [arcgisUrl, setArcgisUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pendingKmz, setPendingKmz] = useState<PendingKmz | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const patch = (id: string, change: Partial<MapLayer>) =>
    onChange(layers.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const move = (index: number, delta: number) => {
    const next = [...layers];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    onChange(next);
  };
  const add = (layer: MapLayer, legendKind: LegendItem["kind"] | null) =>
    onChange(
      [...layers, layer],
      legendKind ? { label: layer.name, kind: legendKind, color: layer.color, fill: layer.fill ?? null } : undefined
    );

  const hasBoundary = layers.some((l) => l.source.kind === "project-boundary");

  const onKmz = async (file: File | undefined) => {
    if (!file || !projectId) return;
    setUploading(true);
    try {
      const { collection, folders } = await readKmz(file, file.name); // check it reads before storing
      if (!collection.features.length) throw new Error("The file has no map features");
      // A file organised in folders (e.g. one per figure): choose the folders to add, one layer each.
      if (folders.length > 1) {
        setPendingKmz({ file, folders, total: collection.features.length, selected: new Set() });
        return;
      }
      const uploaded = await uploadReportFile(projectId, file, file.name);
      const name = file.name.replace(/\.(kmz|kml)$/i, "").slice(0, 80);
      add(
        newLayer({
          name,
          source: { kind: "kmz", file_id: uploaded.file_id, file_name: uploaded.file_name },
          color: "#FFD500",
        }),
        "fill"
      );
      toast.success(`Added ${collection.features.length} features from ${file.name}`);
    } catch (err) {
      toast.error(err instanceof Error && !("isAxiosError" in err) ? err.message : await describeReportBuilderError(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  /** Add the chosen folders of the pending KMZ as layers (one upload, one layer per folder). */
  const addKmzFolders = async (whole: boolean) => {
    if (!pendingKmz || !projectId) return;
    const { file, folders, selected } = pendingKmz;
    const chosen = whole ? [] : folders.filter((f) => selected.has(f.path));
    if (!whole && !chosen.length) return;
    setUploading(true);
    try {
      const uploaded = await uploadReportFile(projectId, file, file.name);
      const source = { kind: "kmz" as const, file_id: uploaded.file_id, file_name: uploaded.file_name };
      const made = whole
        ? [newLayer({ name: file.name.replace(/\.(kmz|kml)$/i, "").slice(0, 80), source, color: "#FFD500" })]
        : chosen.map((f, i) =>
            newLayer({
              name: f.names[f.names.length - 1].slice(0, 80),
              source: { ...source, layer_key: `${KMZ_FOLDER_KEY}${f.path}` },
              color: FOLDER_COLOURS[i % FOLDER_COLOURS.length],
            })
          );
      onChange(
        [...layers, ...made],
        made.length === 1 ? { label: made[0].name, kind: "fill", color: made[0].color, fill: null } : undefined
      );
      toast.success(whole ? `Added ${pendingKmz.total} features from ${file.name}` : `Added ${made.length} layer${made.length > 1 ? "s" : ""} from ${file.name}`);
      setPendingKmz(null);
    } catch (err) {
      toast.error(err instanceof Error && !("isAxiosError" in err) ? err.message : await describeReportBuilderError(err));
    } finally {
      setUploading(false);
    }
  };

  const onArcgis = () => {
    const parsed = parseArcgisUrl(arcgisUrl);
    if (!parsed) {
      toast.error("Paste an ArcGIS REST URL ending in /MapServer, /ImageServer, or /FeatureServer/0");
      return;
    }
    const tail = parsed.url.split("/services/")[1] ?? parsed.url;
    const name = tail.replace(/\/(MapServer|FeatureServer|ImageServer)(\/\d+)?$/i, "").split("/").pop() || "ArcGIS layer";
    // arcgis_type: "feature" = vector query, "map" = MapServer export, null = ImageServer exportImage.
    const arcgisType = parsed.kind === "feature" ? "feature" : parsed.kind === "map" ? "map" : null;
    add(
      newLayer({
        name: name.replace(/_/g, " ").slice(0, 80),
        source: { kind: "arcgis", url: parsed.url, arcgis_type: arcgisType },
        opacity: parsed.kind === "feature" ? 1 : 0.75,
        color: "#7030A0",
      }),
      parsed.kind === "feature" ? "fill" : null
    );
    setArcgisUrl("");
  };

  return (
    <div className="w-[340px] space-y-3 text-sm">
      <div className="space-y-1.5">
        {layers.length === 0 ? (
          <p className="text-xs text-muted-foreground">No layers yet. Add one below.</p>
        ) : null}
        {[...layers].map((layer, index) => (
          <div key={layer.id} className="rounded border p-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                aria-label={layer.visible ? "Hide layer" : "Show layer"}
                onClick={() => patch(layer.id, { visible: !layer.visible })}
              >
                {layer.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              </button>
              <Input
                value={layer.name}
                maxLength={80}
                className="h-7 flex-1 px-1.5 text-xs"
                aria-label="Layer name"
                onChange={(e) => patch(layer.id, { name: e.target.value })}
              />
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Move layer up"
                disabled={index === layers.length - 1} onClick={() => move(index, 1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Move layer down"
                disabled={index === 0} onClick={() => move(index, -1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label="Remove layer"
                onClick={() => onChange(layers.filter((l) => l.id !== layer.id))}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="mt-1.5 flex items-center gap-2 pl-6 text-xs text-muted-foreground">
              <span className="truncate">
                {layer.source.kind === "project-boundary"
                  ? "EPSA project boundary"
                  : layer.source.kind === "epsa-boundary"
                    ? `EPSA ${layer.source.boundary_level ?? "state"} boundary`
                    : layer.source.kind === "project-buffer"
                      ? "Ring around the project boundary"
                      : layer.source.kind === "project-parcels"
                        ? "EPSA project parcels"
                        : layer.source.kind === "adjoining-parcels"
                          ? "Adjoining parcels (EPSA parcel data)"
                          : layer.source.kind === "epsa-features"
                            ? `EPSA ${EPSA_FEATURE_LAYERS[layer.source.layer_key ?? ""]?.label ?? "data"} within ${(
                                (layer.source.distance_m ?? 8000) / 1609.344
                              ).toFixed(1)} mi`
                  : layer.source.kind === "site-structures"
                    ? `Buildings (FEMA USA Structures) and substations within ${((layer.source.distance_m ?? 805) / 1609.344).toFixed(1)} mi`
                  : layer.source.kind === "water-wells"
                    ? `Groundwater wells within ${((layer.source.distance_m ?? 1609.344) / 1609.344).toFixed(1)} mi (TWDB in Texas, USGS elsewhere)`
                  : layer.source.kind === "critical-habitat"
                    ? "USFWS designated critical habitat (final and proposed); legend lists the species in view"
                  : layer.source.kind === "ecoregions"
                    ? "EPA Level III ecoregions (Level IV named in the note); legend lists those in view"
                  : layer.source.kind === "species-ranges"
                    ? "Listed and proposed species for the site (USFWS IPaC) with their USFWS ranges"
                  : layer.source.kind === "conservation-lands"
                    ? "Conservation easements (NCED) and protected areas (USGS PAD-US) within the distance"
                  : layer.source.kind === "historic-resources"
                    ? "NRHP properties (NPS); THC historical markers and sites in Texas"
                  : layer.source.kind === "regulatory-records"
                    ? `${datasetConfig(layer.source.layer_key)?.label ?? "Regulatory records"} within ${((layer.source.distance_m ?? 1609.344) / 1609.344).toFixed(1)} mi (EPA FRS / ECHO / CIMC; TCEQ in Texas)`
                  : layer.source.kind === "watershed"
                    ? "HUC-12 watersheds (USGS WBD); the site's filled, all labelled with name and HUC code"
                  : layer.source.kind === "wetlands"
                    ? layer.source.layer_key === "riverine"
                      ? "NWI riverine features (USFWS); acres within the site"
                      : "National Wetlands Inventory (USFWS) by wetland type; legend gives codes and acres within the site"
                  : layer.source.kind === "flood-zones"
                    ? "FEMA NFHL flood hazard zones by zone; note names community, zone and acres within the site"
                  : layer.source.kind === "oil-gas-wells"
                    ? `${layer.source.layer_key === "injection" ? "Injection, disposal, service and storage wells" : "Oil and gas wells"} within ${((layer.source.distance_m ?? 3218.688) / 1609.344).toFixed(1)} mi (Railroad Commission of Texas; state records elsewhere)`
                  : layer.source.kind === "oil-gas-pipelines"
                    ? `Pipelines by commodity; note on those within ${((layer.source.distance_m ?? 3218.688) / 1609.344).toFixed(1)} mi (RRC in Texas, EIA national lines elsewhere)`
                  : layer.source.kind === "radon-zones"
                    ? "EPA Map of Radon Zones: the state's counties by zone, the site's county outlined"
                  : layer.source.kind === "hydrography"
                    ? "Surface water (USGS NHD): perennial and intermittent streams, ponds, inundation areas and dams"
                  : layer.source.kind === "aquifers"
                    ? "Aquifers (TWDB in Texas, USGS principal aquifers elsewhere); legend lists those in view"
                  : layer.source.kind === "slope-map"
                    ? layer.source.layer_key === "tinted"
                      ? "USGS 3DEP hillshade, tinted by elevation"
                      : "USGS 3DEP slope map (yellow to red = steeper)"
                  : layer.source.kind === "site-land-cover"
                    ? "NLCD 2025 land cover inside the site only, with acres per class"
                  : layer.source.kind === "elevation-profile"
                    ? `Elevation profile ${layer.source.layer_key === "ew" ? "west–east" : "north–south"} across the site (USGS 3DEP)`
                  : layer.source.kind === "slope-classes"
                    ? "Slope within the site, below 10% / 10–15% / above 15% (USGS 3DEP)"
                  : layer.source.kind === "hydric-soils"
                    ? "Soil map units on the site by hydric rating (USDA Soil Data Access)"
                  : layer.source.kind === "soil-property"
                    ? layer.source.layer_key === "mapunit" ? "Soil map units on the site, one colour each (USDA Soil Data Access)" : `Soil map units on the site by ${(SOIL_PROPERTIES[layer.source.layer_key as SoilProperty]?.name ?? "soil property").toLowerCase()} (USDA Soil Data Access)`
                  : layer.source.kind === "streams"
                    ? "Streams and rivers (USGS National Hydrography Dataset)"
                  : layer.source.kind === "geology"
                    ? "Geologic map units (USGS State Geologic Map Compilation); legend lists the units in view"
                  : layer.source.kind === "woodland"
                    ? `Woodland from USGS Annual NLCD ${layer.source.layer_key ?? "2024"} (forest and woody wetland)`
                  : layer.source.kind === "nlcd-year"
                    ? `USGS Annual NLCD land cover ${layer.source.layer_key} (legend lists the classes in view)`
                  : layer.source.kind === "topo-map"
                    ? `USGS topographic map of ${layer.source.layer_key}`
                  : layer.source.kind === "historical-imagery"
                    ? `Aerial / satellite imagery of ${layer.source.layer_key} (USDA NAIP or USGS Landsat)`
                  : layer.source.kind === "epa-facilities"
                    ? `Industrial and commercial facilities (US EPA) within ${((layer.source.distance_m ?? 8047) / 1609.344).toFixed(1)} mi`
                  : layer.source.kind === "road-labels"
                    ? "Road names (Mapbox / OpenStreetMap)"
                  : layer.source.kind === "cdl"
                    ? `USDA NASS Cropland Data Layer ${cdlYear(layer)} (legend lists the crops in view)`
                  : layer.source.kind === "epsa"
                    ? "EPSA layer"
                    : layer.source.kind === "kmz"
                      ? layer.source.layer_key?.startsWith(KMZ_FOLDER_KEY)
                        ? `Folder of ${layer.source.file_name}`
                        : layer.source.file_name
                      : "ArcGIS service"}
              </span>
              {layer.source.kind !== "epsa" && layer.source.kind !== "cdl" && layer.source.kind !== "road-labels" && layer.source.kind !== "historical-imagery" && layer.source.kind !== "topo-map" && layer.source.kind !== "nlcd-year" && layer.source.kind !== "geology" && layer.source.kind !== "hydric-soils" && layer.source.kind !== "soil-property" && layer.source.kind !== "site-land-cover" && layer.source.kind !== "slope-classes" && layer.source.kind !== "slope-map" && layer.source.kind !== "aquifers" && layer.source.kind !== "hydrography" && layer.source.kind !== "radon-zones" && layer.source.kind !== "regulatory-records" && !["critical-habitat", "ecoregions", "species-ranges", "conservation-lands", "historic-resources"].includes(layer.source.kind) && layer.source.kind !== "wetlands" && layer.source.kind !== "flood-zones" && layer.source.kind !== "oil-gas-pipelines" && layer.source.kind !== "oil-gas-wells" && !(layer.source.kind === "arcgis" && layer.source.arcgis_type !== "feature") ? (
                <>
                  <label className="ml-auto flex items-center gap-1" title="Outline / line / point colour">
                    Line
                    <input type="color" value={layer.color} className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                      onChange={(e) => patch(layer.id, { color: e.target.value.toUpperCase() })} />
                  </label>
                  <label className="flex items-center gap-1" title="Fill colour (tick to fill areas)">
                    <input type="checkbox" checked={Boolean(layer.fill)}
                      onChange={(e) => patch(layer.id, { fill: e.target.checked ? layer.color : null })} />
                    Fill
                    {layer.fill ? (
                      <input type="color" value={layer.fill} className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                        onChange={(e) => patch(layer.id, { fill: e.target.value.toUpperCase() })} />
                    ) : null}
                  </label>
                </>
              ) : null}
            </div>
            <div className="mt-1 flex items-center gap-2 pl-6 text-xs text-muted-foreground">
              {layer.source.kind === "nlcd-year" ? (
                <>
                  Year
                  <input type="number" min={NLCD_FIRST_YEAR} max={NLCD_LAST_YEAR} step={1} value={layer.source.layer_key ?? ""}
                    className="w-16 rounded border px-1" aria-label="Land cover year"
                    onChange={(e) => {
                      const year = Math.round(Number(e.target.value));
                      if (year >= NLCD_FIRST_YEAR && year <= NLCD_LAST_YEAR) {
                        patch(layer.id, { source: { ...layer.source, layer_key: String(year) }, name: `Land Cover (NLCD ${year})` });
                      }
                    }} />
                </>
              ) : null}
              {layer.source.kind === "topo-map" ? (
                <>
                  Year
                  <input type="number" min={1880} max={new Date().getFullYear()} step={1} value={layer.source.layer_key ?? ""}
                    className="w-16 rounded border px-1" aria-label="Map year"
                    onChange={(e) => {
                      const year = Math.round(Number(e.target.value));
                      if (year >= 1880 && year <= new Date().getFullYear()) {
                        patch(layer.id, { source: { ...layer.source, layer_key: String(year) }, name: `Topographic Map ${year}` });
                      }
                    }} />
                </>
              ) : null}
              {layer.source.kind === "historical-imagery" ? (
                <>
                  Year
                  <input type="number" min={FIRST_IMAGERY_YEAR} max={new Date().getFullYear()} step={1} value={layer.source.layer_key ?? ""}
                    className="w-16 rounded border px-1" aria-label="Imagery year"
                    onChange={(e) => {
                      const year = Math.round(Number(e.target.value));
                      if (year >= FIRST_IMAGERY_YEAR && year <= new Date().getFullYear()) {
                        patch(layer.id, { source: { ...layer.source, layer_key: String(year) }, name: `Historical Imagery ${year}` });
                      }
                    }} />
                </>
              ) : null}
              Opacity
              <input type="range" min={0.1} max={1} step={0.05} value={layer.opacity} className="flex-1"
                aria-label="Layer opacity" onChange={(e) => patch(layer.id, { opacity: Number(e.target.value) })} />
              {layer.source.kind !== "epsa" ? (
                <>
                  Width
                  <input type="number" min={0.5} max={12} step={0.5} value={layer.line_width}
                    className="h-6 w-12 rounded border bg-transparent px-1" aria-label="Line width"
                    onChange={(e) => patch(layer.id, { line_width: Math.min(12, Math.max(0.5, Number(e.target.value) || 1)) })} />
                </>
              ) : null}
            </div>
            {errors[layer.id] ? <p className="mt-1 pl-6 text-xs text-destructive">{errors[layer.id]}</p> : null}
          </div>
        )).reverse()}
      </div>

      <div className="space-y-2 border-t pt-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Add a layer</p>
        <div className="flex flex-wrap gap-2">
          {(["state", "county"] as const).map((level) =>
            layers.some((l) => l.source.kind === "epsa-boundary" && l.source.boundary_level === level) ? null : (
              <Button key={level} variant="outline" size="sm" className="h-8"
                onClick={() =>
                  add(
                    newLayer({
                      name: level === "state" ? "State Boundary" : "County Boundary",
                      source: { kind: "epsa-boundary", boundary_level: level },
                      color: level === "state" ? "#7CFC00" : "#FFFF00",
                      line_width: level === "state" ? 2 : 2.5,
                    }),
                    "fill"
                  )
                }>
                <Plus className="mr-1 h-3.5 w-3.5" /> {level === "state" ? "State" : "County"}
              </Button>
            )
          )}
          {!layers.some((l) => l.source.kind === "adjoining-parcels") ? (
            <Button variant="outline" size="sm" className="h-8"
              onClick={() =>
                add(
                  newLayer({ name: "Surrounding Parcels", source: { kind: "adjoining-parcels" }, color: "#FFFF00", fill: "#FFFF00", line_width: 3 }),
                  "fill"
                )
              }>
              <Plus className="mr-1 h-3.5 w-3.5" /> Adjoining parcels
            </Button>
          ) : null}
          {!hasBoundary ? (
            <Button variant="outline" size="sm" className="h-8"
              onClick={() => add(newLayer({ name: "Project Boundary", source: { kind: "project-boundary" }, line_width: 2.5 }), "fill")}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Project boundary
            </Button>
          ) : null}
          {projectId ? (
            <Button variant="outline" size="sm" className="h-8" disabled={uploading} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />}
              KMZ / KML
            </Button>
          ) : null}
          <input ref={fileRef} type="file" accept={KMZ_TYPES} className="hidden" onChange={(e) => onKmz(e.target.files?.[0])} />
        </div>
        {pendingKmz ? (
          <div className="space-y-2 rounded-md border bg-muted/30 p-2 text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">Choose folders from {pendingKmz.file.name}</span>
              <span className="shrink-0 text-muted-foreground">{pendingKmz.folders.length} folders</span>
            </div>
            <p className="text-muted-foreground">Each folder you tick becomes its own layer. Picture overlays (e.g. scanned topo maps) are not read.</p>
            <div className="max-h-56 overflow-y-auto rounded border bg-background">
              {pendingKmz.folders.map((f) => (
                <label key={f.path} className="flex cursor-pointer items-center gap-2 px-2 py-1 hover:bg-muted"
                  style={{ paddingLeft: `${0.5 + (f.names.length - 1) * 0.9}rem` }} title={f.names.join(" › ")}>
                  <input
                    type="checkbox"
                    checked={pendingKmz.selected.has(f.path)}
                    onChange={(e) =>
                      setPendingKmz((p) => {
                        if (!p) return p;
                        const selected = new Set(p.selected);
                        if (e.target.checked) selected.add(f.path);
                        else selected.delete(f.path);
                        return { ...p, selected };
                      })
                    }
                  />
                  <span className={`min-w-0 flex-1 truncate ${f.names.length === 1 ? "font-medium" : ""}`}>{f.names[f.names.length - 1]}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{f.count}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" className="h-7" disabled={uploading || !pendingKmz.selected.size} onClick={() => addKmzFolders(false)}>
                {uploading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
                Add {pendingKmz.selected.size || ""} layer{pendingKmz.selected.size === 1 ? "" : "s"}
              </Button>
              <Button size="sm" variant="outline" className="h-7" disabled={uploading} onClick={() => addKmzFolders(true)}>
                Whole file as one layer
              </Button>
              <Button size="sm" variant="ghost" className="h-7" disabled={uploading} onClick={() => setPendingKmz(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        <Select
          value=""
          onValueChange={(key) => {
            if (key === "structures") {
              add(
                newLayer({
                  name: "Visible Structures and Infrastructure",
                  source: { kind: "site-structures", distance_m: 1609.344 / 2 },
                  color: "#FFFF00",
                  line_width: 3,
                }),
                "point"
              );
              return;
            }
            if (key === "water-wells") {
              add(newLayer({ name: "Groundwater Wells within 1 mi", source: { kind: "water-wells", distance_m: 1609.344 }, color: "#FFD700", line_width: 3 }), "point");
              return;
            }
            if (key === "critical-habitat") {
              add(newLayer({ name: "Critical Habitat (USFWS)", source: { kind: "critical-habitat", distance_m: 1609.344 * 5 }, color: "#E00000", line_width: 2, opacity: 0.9 }), "fill");
              return;
            }
            if (key === "ecoregions") {
              add(newLayer({ name: "Ecoregions (EPA Level III)", source: { kind: "ecoregions" }, color: "#3333AA", line_width: 1.5, opacity: 0.9 }), "fill");
              return;
            }
            if (key === "species-ranges") {
              add(newLayer({ name: "Listed Species Ranges (USFWS)", source: { kind: "species-ranges" }, color: "#C55A11", line_width: 1.5, opacity: 0.9 }), "fill");
              return;
            }
            if (key === "conservation-lands") {
              add(newLayer({ name: "Conservation Lands", source: { kind: "conservation-lands", distance_m: 1609.344 }, color: "#00A2E8", line_width: 1.5, opacity: 0.9 }), "fill");
              return;
            }
            if (key === "historic-resources") {
              add(newLayer({ name: "Historic Resources within 1 mi", source: { kind: "historic-resources", distance_m: 1609.344 }, color: "#1F3A93", line_width: 3, opacity: 1 }), "point");
              return;
            }
            if (key.startsWith("regulatory:")) {
              const config = DATASETS[key.slice("regulatory:".length) as keyof typeof DATASETS];
              add(newLayer({ name: config.label, source: { kind: "regulatory-records", layer_key: config.id, distance_m: config.searchMi * 1609.344 }, color: config.sources[0].classes[0].color, line_width: 2, opacity: 1 }), "point");
              return;
            }
            if (key === "watershed") {
              add(newLayer({ name: "HUC-12 Watersheds (USGS WBD)", source: { kind: "watershed", distance_m: 1609.344 }, color: "#C03BC0", fill: "#F5B3F0", opacity: 0.45, line_width: 2.5 }), "fill");
              return;
            }
            if (key === "wetlands") {
              add(newLayer({ name: "NWI Wetlands", source: { kind: "wetlands", distance_m: 1609.344 }, color: "#0190BF", opacity: 0.7, line_width: 1 }), "fill");
              return;
            }
            if (key === "flood-zones") {
              add(newLayer({ name: "FEMA Flood Hazard Zones", source: { kind: "flood-zones", distance_m: 1609.344 }, color: "#1A8FB5", opacity: 0.55, line_width: 1 }), "fill");
              return;
            }
            if (key === "oil-gas-wells") {
              add(newLayer({ name: "Oil and Gas Wells", source: { kind: "oil-gas-wells", distance_m: 1609.344 * 2 }, color: "#1B9E3E", line_width: 3 }), "point");
              return;
            }
            if (key === "injection-wells") {
              add(newLayer({ name: "Service / Storage / Injection Wells", source: { kind: "oil-gas-wells", layer_key: "injection", distance_m: 1609.344 * 2 }, color: "#FFFF00", line_width: 3 }), "point");
              return;
            }
            if (key === "oil-gas-pipelines") {
              add(newLayer({ name: "Pipeline", source: { kind: "oil-gas-pipelines", distance_m: 1609.344 * 2 }, color: "#C00000", line_width: 3 }), "line");
              return;
            }
            if (key === "radon-zones") {
              add(newLayer({ name: "EPA Radon Zones", source: { kind: "radon-zones" }, color: "#666666", opacity: 0.9 }), "fill");
              return;
            }
            if (key === "hydrography") {
              add(newLayer({ name: "Surface Water (NHD)", source: { kind: "hydrography" }, color: "#2F80ED", line_width: 2, opacity: 0.9 }), "line");
              return;
            }
            if (key === "aquifers") {
              add(newLayer({ name: "Aquifers", source: { kind: "aquifers" }, color: "#888888", opacity: 0.6 }), "fill");
              return;
            }
            if (key === "hillshade-tinted") {
              add(newLayer({ name: "Hillshade Elevation Tinted (USGS 3DEP)", source: { kind: "slope-map", layer_key: "tinted" }, color: "#9E9E9E", opacity: 0.85 }), null);
              return;
            }
            if (key === "site-land-cover") {
              add(newLayer({ name: "Land Cover within the Site (NLCD 2025)", source: { kind: "site-land-cover" }, color: "#7F7F7F", opacity: 0.85 }), "fill");
              return;
            }
            if (key === "slope-map") {
              add(newLayer({ name: "3DEP Slope Map", source: { kind: "slope-map" }, color: "#BDBDBD", opacity: 0.85 }), null);
              return;
            }
            if (key === "profile-ns" || key === "profile-ew") {
              const ew = key === "profile-ew";
              add(newLayer({ name: ew ? "Elevation Profile (W–E)" : "Elevation Profile (N–S)", source: { kind: "elevation-profile", layer_key: ew ? "ew" : "ns" }, color: "#E8771E", line_width: 2.5 }), "line");
              return;
            }
            if (key === "slope") {
              add(newLayer({ name: "Slope", source: { kind: "slope-classes" }, color: "#2ECC40", opacity: 0.6 }), "fill");
              return;
            }
            if (key === "hydric") {
              add(newLayer({ name: "Hydric Rating", source: { kind: "hydric-soils" }, color: "#333333", opacity: 0.6 }), "fill");
              return;
            }
            if (key.startsWith("soil:") && isSoilProperty(key.slice(5))) {
              const property = key.slice(5) as SoilProperty;
              add(newLayer({ name: SOIL_PROPERTIES[property].name, source: { kind: "soil-property", layer_key: property }, color: "#333333", opacity: 0.6 }), "fill");
              return;
            }
            if (key === "streams") {
              add(newLayer({ name: "Streams", source: { kind: "streams" }, color: "#2F80ED", line_width: 2 }), "line");
              return;
            }
            if (key === "geology") {
              add(newLayer({ name: "Geologic Units", source: { kind: "geology" }, color: "#555555", opacity: 0.75 }), "fill");
              return;
            }
            if (key === "woodland") {
              add(newLayer({ name: "Tree Canopy", source: { kind: "woodland", layer_key: "2024" }, color: "#228B22", opacity: 0.85 }), null);
              return;
            }
            if (key === "nlcdYear") {
              add(newLayer({ name: `Land Cover (NLCD ${NLCD_FIRST_YEAR})`, source: { kind: "nlcd-year", layer_key: String(NLCD_FIRST_YEAR) }, opacity: 1 }), null);
              return;
            }
            if (key === "topo") {
              add(newLayer({ name: "Topographic Map 2019", source: { kind: "topo-map", layer_key: "2019" }, opacity: 1 }), null);
              return;
            }
            if (key === "history") {
              const year = 1985;
              add(newLayer({ name: `Historical Imagery ${year}`, source: { kind: "historical-imagery", layer_key: String(year) }, opacity: 1 }), null);
              return;
            }
            if (key === "facilities") {
              add(
                newLayer({
                  name: "Industrial Facility",
                  source: { kind: "epa-facilities", distance_m: 5 * 1609.344 },
                  color: "#8B0000",
                  line_width: 3,
                }),
                "point"
              );
              return;
            }
            if (key === "roads") {
              add(newLayer({ name: "Road Names", source: { kind: "road-labels" } }), null);
              return;
            }
            if (key === "cdl") {
              add(
                newLayer({ name: `Cropland Data Layer (USDA NASS ${CDL_YEAR})`, source: { kind: "cdl", layer_key: String(CDL_YEAR) }, opacity: 1 }),
                null
              );
              return;
            }
            const feature = key.startsWith("features:") ? EPSA_FEATURE_LAYERS[key.slice(9)] : null;
            if (feature) {
              // Points/lines near the site: within 3 miles to start with.
              add(
                newLayer({
                  name: feature.label,
                  source: { kind: "epsa-features", layer_key: key.slice(9), distance_m: 3 * 1609.344 },
                  color: "#000000",
                }),
                feature.kind
              );
              return;
            }
            const found = REPORT_EPSA_LAYERS.find((l) => l.key === key);
            if (found) add(newLayer({ name: found.label, source: { kind: "epsa", layer_key: found.key }, opacity: 0.8 }), null);
          }}
        >
          <SelectTrigger className="h-8 text-xs" aria-label="Add an EPSA layer">
            <SelectValue placeholder="Add an EPSA data layer…" />
          </SelectTrigger>
          <SelectContent>
            {REPORT_EPSA_LAYERS.map((l) => (
              <SelectItem key={l.key} value={l.key} className="text-xs">
                {l.label}
              </SelectItem>
            ))}
            <SelectItem value="structures" className="text-xs">
              Buildings and substations near the site (FEMA / EPSA)
            </SelectItem>
            <SelectItem value="water-wells" className="text-xs">
              Groundwater wells (TWDB / USGS)
            </SelectItem>
            <SelectItem value="critical-habitat" className="text-xs">
              Critical habitat (USFWS)
            </SelectItem>
            <SelectItem value="ecoregions" className="text-xs">
              Ecoregions (EPA)
            </SelectItem>
            <SelectItem value="species-ranges" className="text-xs">
              Listed species ranges (USFWS)
            </SelectItem>
            <SelectItem value="conservation-lands" className="text-xs">
              Conservation lands (NCED / PAD-US)
            </SelectItem>
            <SelectItem value="historic-resources" className="text-xs">
              Historic resources (NRHP / THC)
            </SelectItem>
            {Object.values(DATASETS).map((d) => (
              <SelectItem key={d.id} value={`regulatory:${d.id}`} className="text-xs">
                {`${d.label} (${d.searchMi} mi)`}
              </SelectItem>
            ))}
            <SelectItem value="watershed" className="text-xs">
              Watersheds (USGS WBD HUC-12)
            </SelectItem>
            <SelectItem value="wetlands" className="text-xs">
              Wetlands (USFWS NWI)
            </SelectItem>
            <SelectItem value="flood-zones" className="text-xs">
              Flood zones (FEMA NFHL)
            </SelectItem>
            <SelectItem value="oil-gas-wells" className="text-xs">
              Oil and gas wells (RRC / state records)
            </SelectItem>
            <SelectItem value="injection-wells" className="text-xs">
              Injection and disposal wells (RRC / state records)
            </SelectItem>
            <SelectItem value="oil-gas-pipelines" className="text-xs">
              Pipelines by commodity (RRC / EIA)
            </SelectItem>
            <SelectItem value="radon-zones" className="text-xs">
              EPA radon zones by county
            </SelectItem>
            <SelectItem value="hydrography" className="text-xs">
              Surface water (NHD streams, ponds, dams)
            </SelectItem>
            <SelectItem value="aquifers" className="text-xs">
              Aquifers (TWDB / USGS)
            </SelectItem>
            <SelectItem value="hillshade-tinted" className="text-xs">
              Hillshade tinted by elevation (USGS 3DEP)
            </SelectItem>
            <SelectItem value="site-land-cover" className="text-xs">
              Land cover within the site, with acres (USGS NLCD)
            </SelectItem>
            <SelectItem value="slope-map" className="text-xs">
              Slope map (USGS 3DEP)
            </SelectItem>
            <SelectItem value="profile-ns" className="text-xs">
              Elevation profile north–south (USGS 3DEP)
            </SelectItem>
            <SelectItem value="profile-ew" className="text-xs">
              Elevation profile west–east (USGS 3DEP)
            </SelectItem>
            <SelectItem value="slope" className="text-xs">
              Slope classes on the site (USGS 3DEP)
            </SelectItem>
            <SelectItem value="hydric" className="text-xs">
              Hydric soil rating on the site (USDA SSURGO)
            </SelectItem>
            {Object.entries(SOIL_PROPERTIES).map(([key, p]) => (
              <SelectItem key={key} value={`soil:${key}`} className="text-xs">
                {p.name.replace(/ on the Site$/, "")} on the site (USDA SSURGO)
              </SelectItem>
            ))}
            <SelectItem value="streams" className="text-xs">
              Streams and rivers (USGS NHD)
            </SelectItem>
            <SelectItem value="geology" className="text-xs">
              Geologic map units (USGS state geologic maps)
            </SelectItem>
            <SelectItem value="woodland" className="text-xs">
              Tree canopy / woodland (USGS NLCD)
            </SelectItem>
            <SelectItem value="nlcdYear" className="text-xs">
              Land cover of a past year (USGS Annual NLCD 1985–2024)
            </SelectItem>
            <SelectItem value="topo" className="text-xs">
              USGS topographic map (pick the year)
            </SelectItem>
            <SelectItem value="history" className="text-xs">
              Historical aerial / satellite imagery (pick the year)
            </SelectItem>
            <SelectItem value="facilities" className="text-xs">
              Industrial and commercial facilities (US EPA)
            </SelectItem>
            <SelectItem value="roads" className="text-xs">
              Road names
            </SelectItem>
            <SelectItem value="cdl" className="text-xs">
              Crop types (USDA Cropland Data Layer {CDL_YEAR})
            </SelectItem>
            {Object.entries(EPSA_FEATURE_LAYERS).map(([key, l]) => (
              <SelectItem key={key} value={`features:${key}`} className="text-xs">
                {l.label} (near the site)
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-2">
          <Input
            value={arcgisUrl}
            onChange={(e) => setArcgisUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onArcgis()}
            placeholder="ArcGIS REST URL (…/MapServer or …/FeatureServer/0)"
            className="h-8 text-xs"
            aria-label="ArcGIS service URL"
          />
          <Button variant="outline" size="sm" className="h-8" onClick={onArcgis} disabled={!arcgisUrl.trim()}>
            <Globe2 className="mr-1 h-3.5 w-3.5" /> Add
          </Button>
        </div>
      </div>
    </div>
  );
}

export default MapLayersPanel;
