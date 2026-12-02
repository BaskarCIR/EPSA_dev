"""The appendix report document: one JSON per project.

The editor works on this document directly; the browser autosaves it locally
and syncs it to the database, and every export is rendered from it. Uploaded
files (map images, PDFs, KMZ, map snapshots, logos) are stored separately and
referenced here by ``file_id``.

A template uses the same shape without project details: theme, sections,
figures with their default legend/notes/layers, and title-block defaults. A
report is created by copying a template, and a report can be saved back as a
template.
"""

from __future__ import annotations

import copy
import re
import uuid
from datetime import date
from typing import Any, Dict, List, Literal, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.report_builder.catalogue import APPENDICES, FIGURES
from app.services.report_builder.report_types import (
    CATALOGUES,
    CDL_YEAR,
    PHASE1_SPECS,
    REPORT_TYPES,
    SOIL_PROPERTY_NAMES,
    ReportType,
)
from app.services.report_builder.models import (
    BUILTIN_THEMES,
    AppendixFigurePage,
    LegendItem,
    MapInformation,
    Theme,
    TitleBlock,
    _check_hex,
)

SCHEMA_VERSION = 2
FILE_ID_PATTERN = r"^[0-9a-f]{32}\.(png|jpg|pdf|kmz|kml)$"
SECTION_KEY_PATTERN = r"^[A-Za-z0-9]{1,4}$"
# Most values a figure may keep from its own map ({{map_…}} facts).
MAX_MAP_FACTS = 40


class _Doc(BaseModel):
    # Unknown keys from newer clients are dropped instead of failing a save.
    model_config = ConfigDict(extra="ignore")


class LayerSource(_Doc):
    """Where a map layer's data comes from."""

    # project-boundary: the project's site boundary from EPSA
    # epsa: an EPSA map layer (``layer_key`` from the map layer catalogue)
    # kmz: an uploaded KMZ/KML file (``file_id``)
    # arcgis: an ArcGIS MapServer (drawn as an image) or FeatureServer layer (``url``);
    #         ``where`` may use {{variables}}, e.g. STUSAB='{{state}}'
    # project-buffer: a ring ``distance_m`` around the project boundary (assessment area)
    # project-parcels: the parcels that make up the project boundary, labelled with their parcel ID
    # epsa-boundary: the project's state or county outline (``boundary_level``) from EPSA's PostGIS tables
    # adjoining-parcels: the parcels that touch the project boundary (surrounding properties)
    # epsa-features: EPSA points/lines (``layer_key``: oilGasWells, pipelines …) within ``distance_m`` of the site
    # cdl: USDA NASS Cropland Data Layer (crop types) for the year in ``layer_key`` (e.g. "2025")
    # site-structures: buildings (FEMA USA Structures) and substations within ``distance_m``, as labelled pins
    # epa-facilities: industrial and commercial facilities (US EPA Envirofacts) within ``distance_m``, as labelled pins
    # historical-imagery: aerial (USDA NAIP) or satellite (USGS Landsat) imagery of the year in ``layer_key``
    # topo-map: the USGS topographic map of the year in ``layer_key`` (historical collection or US Topo)
    # nlcd-year: USGS Annual NLCD land cover of the year in ``layer_key`` (1985–2024)
    # woodland: NLCD forest and woody wetland of the year in ``layer_key`` as solid colour ("Tree Canopy")
    # geology: geologic map units (USGS State Geologic Map Compilation), legend by unit
    # streams: streams and rivers (USGS NHD flowlines) around the site, named ones labelled
    # hydric-soils: soil map units within the site coloured by hydric rating (USDA Soil Data Access)
    # slope-classes: slope within the site (< 10%, 10–15%, > 15%) from USGS 3DEP
    # elevation-profile: an elevation profile across the site ("ns" / "ew" in ``layer_key``), with its chart
    # slope-map: USGS 3DEP's slope map (yellow to red with steepness), with a terrain note
    # aquifers: TWDB major aquifers (Texas) or USGS principal aquifers, legend by aquifer
    # hydrography: USGS NHD streams by flow (perennial / intermittent), ponds, inundation areas, dams
    # regulatory-records: environmental database records (``layer_key``: npl, sems, rcra, rcra_large, tanks,
    #   brownfields, landfills, tri, echo, facilities) within ``distance_m`` (EPA FRS/ECHO/CIMC; TCEQ in Texas)
    # critical-habitat: USFWS designated critical habitat (final and proposed) within ``distance_m``, legend by species
    # ecoregions: EPA Level III ecoregions around the site (Level IV in the note), legend by ecoregion
    # species-ranges: federally listed/proposed species for the site (USFWS IPaC) and their USFWS ranges
    # conservation-lands: NCED conservation easements and USGS PAD-US protected areas within ``distance_m``
    # historic-resources: NRHP properties (NPS) and THC markers/sites (Texas) within ``distance_m``
    # watershed: USGS WBD HUC-12 units within ``distance_m`` (site's filled), labelled name + HUC
    # wetlands: USFWS NWI by type (layer_key "riverine" = riverine only), acres within the site
    # flood-zones: FEMA NFHL flood hazard zones by zone, community and acres within the site
    # oil-gas-wells: oil and gas wells within ``distance_m`` (RRC in Texas, state records elsewhere); layer_key "injection" = F11 view
    # oil-gas-pipelines: pipelines (RRC in Texas, EIA elsewhere) coloured by commodity; note on those within ``distance_m``
    # radon-zones: EPA Map of Radon Zones, the state's counties by zone, the site's county outlined
    # water-wells: groundwater wells within ``distance_m`` (TWDB GWDB in Texas, USGS elsewhere), labelled
    # road-labels: road names drawn along the roads (Mapbox streets / OpenStreetMap)
    kind: Literal[
        "project-boundary",
        "project-location",
        "epsa",
        "kmz",
        "arcgis",
        "project-buffer",
        "project-parcels",
        "epsa-boundary",
        "adjoining-parcels",
        "epsa-features",
        "cdl",
        "site-structures",
        "epa-facilities",
        "historical-imagery",
        "topo-map",
        "nlcd-year",
        "woodland",
        "geology",
        "streams",
        "hydric-soils",
        "soil-property",
        "site-land-cover",
        "slope-classes",
        "elevation-profile",
        "slope-map",
        "aquifers",
        "hydrography",
        "regulatory-records",
        "critical-habitat",
        "ecoregions",
        "species-ranges",
        "conservation-lands",
        "historic-resources",
        "watershed",
        "wetlands",
        "flood-zones",
        "oil-gas-wells",
        "oil-gas-pipelines",
        "radon-zones",
        "water-wells",
        "road-labels",
    ]
    layer_key: Optional[str] = Field(None, max_length=80)
    # conservation-lands: search this far instead when nothing is within ``distance_m`` (Wetland H2: 2 mi, then 10 mi).
    fallback_m: Optional[float] = Field(None, ge=0, le=100_000)
    file_id: Optional[str] = Field(None, pattern=FILE_ID_PATTERN)
    file_name: Optional[str] = Field(None, max_length=200)
    url: Optional[str] = Field(None, max_length=1000)
    arcgis_type: Optional[Literal["map", "feature"]] = None
    where: Optional[str] = Field(None, max_length=500)
    distance_m: Optional[float] = Field(None, gt=0, le=100_000)
    boundary_level: Optional[Literal["state", "county"]] = None


class MapLayer(_Doc):
    id: str = Field(default_factory=lambda: uuid.uuid4().hex, max_length=40)
    name: str = Field("Layer", max_length=80)
    source: LayerSource
    visible: bool = True
    color: str = "#C00000"
    fill: Optional[str] = None
    opacity: float = Field(1.0, ge=0, le=1)
    line_width: float = Field(2.0, ge=0, le=20)

    _color = field_validator("color")(_check_hex)
    _fill = field_validator("fill")(_check_hex)


class MapView(_Doc):
    center: Optional[List[float]] = Field(None, min_length=2, max_length=2, description="[lng, lat]")
    zoom: Optional[float] = Field(None, ge=0, le=24)
    bearing: float = Field(0, ge=-360, le=360)
    # google-satellite: Google imagery via the Map Tiles API (the default); google-hybrid adds Google's
    # place names, roads and borders. The others are Mapbox styles.
    basemap: Literal["google-satellite", "google-hybrid", "satellite", "streets", "outdoors", "light", "none"] = (
        "google-satellite"
    )
    # What a new map is first framed on: the site (None), or the layer with this id (e.g. the state).
    fit_to: Optional[str] = Field(None, max_length=40)
    # Ground to show around that frame, in metres (B1 shows about a mile of surroundings).
    context_m: Optional[float] = Field(None, ge=0, le=200_000)


class FigureMap(_Doc):
    """The map frame. ``live`` draws ``layers`` over a basemap; ``image`` shows an uploaded file."""

    mode: Literal["live", "image"] = "live"
    view: MapView = Field(default_factory=MapView)
    layers: List[MapLayer] = Field(default_factory=list, max_length=30)
    image_file_id: Optional[str] = Field(None, pattern=FILE_ID_PATTERN)
    image_file_name: Optional[str] = Field(None, max_length=200)
    image_pdf_page: int = Field(1, ge=1, le=500)
    # Picture of the live map, captured by the editor; used for export.
    snapshot_file_id: Optional[str] = Field(None, pattern=FILE_ID_PATTERN)
    width_m: Optional[float] = Field(None, gt=0, le=20_000_000)
    # Fingerprint of the map the picture shows (view, layers, values): the editor compares it
    # with the current map to tell an up-to-date picture from one that needs taking again.
    snapshot_key: Optional[str] = Field(None, pattern=r"^[0-9a-f]{8,32}$")
    # Layers that could not be loaded the last time the map was drawn ("Elevation Profile (W–E):
    # Failed to fetch"); no picture is saved while any fail.
    load_errors: List[str] = Field(default_factory=list, max_length=30)

    @field_validator("load_errors")
    @classmethod
    def _short_errors(cls, errors: List[str]) -> List[str]:
        return [str(e)[:200] for e in errors]


class Figure(_Doc):
    uid: str = Field(default_factory=lambda: uuid.uuid4().hex, max_length=40)
    figure_id: str = Field(..., min_length=1, max_length=12)
    title: str = Field(..., max_length=120)
    appendix: str = Field(..., pattern=SECTION_KEY_PATTERN, description="Key of the section it belongs to")
    include: bool = True
    legend: List[LegendItem] = Field(default_factory=list, max_length=16)  # B2: boundary + NLCD classes
    # True: the legend follows the map's layers. False: edited by hand. None: older reports (the editor decides).
    legend_auto: Optional[bool] = None
    notes: List[str] = Field(default_factory=list, max_length=8)
    map_information: MapInformation = Field(default_factory=MapInformation)
    map: FigureMap = Field(default_factory=FigureMap)
    # Values worked out from this figure's own map by the editor, usable in its text as {{key}},
    # e.g. {{map_land_cover}}: the land cover in view on a land-cover map (B3).
    map_facts: Dict[str, str] = Field(default_factory=dict)

    @field_validator("map_facts")
    @classmethod
    def _small_map_facts(cls, facts: Dict[str, str]) -> Dict[str, str]:
        # A busy figure (H4: wells, pipelines, flood, wetlands, sources and the Appendix H concern
        # notes) works out 16; each value is capped at 400 characters below.
        if len(facts) > MAX_MAP_FACTS:
            raise ValueError("too many map facts")
        return {str(k)[:40]: clip_sentences(str(v), 400) for k, v in facts.items()}


class Section(_Doc):
    """An appendix: its key (A, B, …) and the title printed under each figure heading."""

    key: str = Field(..., pattern=SECTION_KEY_PATTERN)
    title: str = Field("", max_length=120)


VARIABLE_KEY_PATTERN = r"^[a-z][a-z0-9_]{0,30}$"
# Built-in variables: the title-block fields, plus the company name from the theme.
BUILTIN_VARIABLES = ("project", "client", "location", "date", "revision", "prepared_by", "checked_by", "company")


class Variable(_Doc):
    """A project-wide value that page text can use as {{key}}."""

    key: str = Field(..., pattern=VARIABLE_KEY_PATTERN)
    label: str = Field("", max_length=40)
    value: str = Field("", max_length=200)


class ContentsPage(_Doc):
    """The "Appendices" list printed before the figures, with each appendix's first page."""

    include: bool = True
    title: str = Field("APPENDICES", max_length=60)
    subtitle: str = Field("", max_length=120)
    heading: str = Field("LIST OF APPENDICES", max_length=60)
    page_heading: str = Field("PAGE NO.", max_length=20)
    # Printed bottom right, e.g. "Phase I ESA (Desktop Report)".
    footer: str = Field("", max_length=80)


def default_contents(report_type: str) -> ContentsPage:
    names = REPORT_TYPES.get(report_type) or REPORT_TYPES["phase1_esa"]
    return ContentsPage(
        subtitle=f"{names['label']} (Desktop Report)".upper()[:120],
        footer=f"{names['short']} (Desktop Report)"[:80],
    )


class ReportDocument(_Doc):
    schema_version: int = SCHEMA_VERSION
    # Which assessment the appendices belong to; a project has at most one report of each type.
    report_type: ReportType = "phase1_esa"
    theme: Theme = Field(default_factory=lambda: BUILTIN_THEMES["cir"].model_copy())
    sections: List[Section] = Field(
        default_factory=lambda: [Section(key=k, title=t) for k, t in APPENDICES.items()], max_length=40
    )
    title_block: TitleBlock = Field(default_factory=TitleBlock)
    start_page: int = Field(1, ge=1, le=9999)
    figures: List[Figure] = Field(default_factory=list, max_length=200)
    template_id: Optional[str] = Field(None, max_length=64, description="Template the report was created from")
    template_name: Optional[str] = Field(None, max_length=80)
    # Extra project-wide values (e.g. {{site_acreage}}) besides the built-in ones.
    variables: List[Variable] = Field(default_factory=list, max_length=30)
    # Facts read from the EPSA project (county, state, parcel IDs, acreage …), kept current by the
    # editor and usable in text as {{county}}, {{parcel_ids}} etc.
    facts: Dict[str, str] = Field(default_factory=dict)
    # The contents page; older documents get the default for their report type.
    contents: Optional[ContentsPage] = None

    @field_validator("facts")
    @classmethod
    def _small_facts(cls, facts: Dict[str, str]) -> Dict[str, str]:
        if len(facts) > 40:
            raise ValueError("too many facts")
        return {str(k)[:40]: str(v)[:400] for k, v in facts.items()}

    @model_validator(mode="before")
    @classmethod
    def _upgrade_v1(cls, data: Any) -> Any:
        """Version 1 documents had a fixed ``brand`` and an ``appendices`` mapping."""
        if not isinstance(data, dict):
            return data
        data = dict(data)
        if "theme" not in data and "brand" in data:
            data["theme"] = BUILTIN_THEMES.get(str(data.get("brand")), BUILTIN_THEMES["cir"]).model_dump()
        if "sections" not in data and isinstance(data.get("appendices"), dict):
            appendices = data["appendices"]
            keys = sorted(appendices)  # JSONB does not keep key order
            data["sections"] = [{"key": k, "title": appendices[k]} for k in keys]
        data.pop("brand", None)
        data.pop("appendices", None)
        data["schema_version"] = SCHEMA_VERSION
        # B6 / C6 notes used to name the Railroad Commission of Texas for every state; they now
        # name the source used for the site's state.
        figures = data.get("figures")
        if isinstance(figures, list):
            data["figures"] = [_upgrade_figure(_upgrade_og_notes(f)) for f in figures]
        theme = data.get("theme")
        if isinstance(theme, dict):
            data["theme"] = _upgrade_theme(theme)
        return data

    @model_validator(mode="after")
    def _figures_belong_to_sections(self) -> "ReportDocument":
        keys = [s.key for s in self.sections]
        if len(set(keys)) != len(keys):
            raise ValueError("section keys must be unique")
        unknown = sorted({f.appendix for f in self.figures} - set(keys))
        if unknown:
            raise ValueError(f"figures refer to sections that don't exist: {', '.join(unknown)}")
        uids = [f.uid for f in self.figures]
        if len(set(uids)) != len(uids):
            raise ValueError("figure uids must be unique")
        names = [v.key for v in self.variables]
        if len(set(names)) != len(names):
            raise ValueError("variable keys must be unique")
        clash = sorted(set(names) & set(BUILTIN_VARIABLES))
        if clash:
            raise ValueError(f"these variable names are built in: {', '.join(clash)}")
        if self.contents is None:
            self.contents = default_contents(self.report_type)
        return self

    def variable_values(self) -> Dict[str, str]:
        tb = self.title_block
        values = {
            "project": tb.project,
            "client": tb.client,
            "location": tb.location,
            "date": tb.date,
            "revision": tb.revision,
            "prepared_by": tb.prepared_by,
            "checked_by": tb.checked_by,
            "company": self.theme.name,
        }
        values.update(self.facts)
        values.update({v.key: v.value for v in self.variables})
        return values

    def resolve(self, text: str) -> str:
        """Replace {{key}} with the variable's value; unknown names are left as written."""
        return fill_variables(text, self.variable_values())

    def section_title(self, key: str) -> str:
        return next((s.title for s in self.sections if s.key == key), "")


# --------------------------------------------------------------------------- built-in templates


def clip_sentences(text: str, limit: int) -> str:
    """``text`` cut to ``limit`` characters at the end of a sentence (or a word, with "…"), never mid-word."""
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = max(cut.rfind(". "), cut.rfind("; "))
    if end >= limit // 2:
        return cut[: end + 1].rstrip(";") + ("" if cut[end] == "." else ".")
    space = cut[: limit - 1].rfind(" ")
    return (cut[:space] if space > 0 else cut[: limit - 1]).rstrip(" ,;:") + "…"


# Source wordings that were not true for every project, and what replaces them in saved reports.
_OLD_SOURCE_WORDING = (
    # Appendix F / H named the EPA source for every state; Colorado sites use CDPHE's records.
    (
        "EPA Superfund National Priorities List (SEMS NPL sites), via EPA Facility Registry Service",
        "{{map_npl_source}}",
    ),
    ("EPA RCRAInfo handler records (TSD facilities, LQGs, transporters), via EPA Facility Registry Service", "{{map_rcra_large_source}}"),
    ("EPA RCRAInfo handler records, via EPA Facility Registry Service", "{{map_rcra_source}}"),
    ("Data sources: EPA Cleanups in My Community (CIMC);", "Data sources: {{map_brownfields_source}};"),
    ("EPA RCRAInfo (via EPA Facility Registry Service)", "{{map_rcra_large_source}}"),
    ("EPA RCRAInfo and Facility Registry Service", "{{map_rcra_large_source}}"),
    # Named the Railroad Commission of Texas for every state (B6, C6).
    (
        "O&G wells and pipelines – Railroad Commission of Texas (other states: state oil and gas regulator / PHMSA records)",
        "{{map_og_sources}}",
    ),
    ("O&G wells – Railroad Commission of Texas (other states: state regulator records)", "{{map_og_sources}}"),
    # "Appraisal District" is Texas's name for the county office (A5).
    (
        "Parcel boundaries – {{county}} County Appraisal District via ReportAll parcel data",
        "Parcel boundaries – ReportAll parcel data ({{county}} County parcel records)",
    ),
    # Road names were drawn but not credited (H5, wetland G1).
    (
        "FAA antenna structures – FCC/FAA ASR; base imagery – Google.",
        "FAA antenna structures – FCC/FAA ASR; road names – Mapbox / OpenStreetMap; base imagery – Google.",
    ),
)


def _upgrade_og_notes(figure: Any) -> Any:
    notes = figure.get("notes") if isinstance(figure, dict) else None
    if not isinstance(notes, list):
        return figure
    layers = ((figure.get("map") or {}).get("layers") or []) if isinstance(figure.get("map"), dict) else []
    has_roads = any(isinstance(l, dict) and (l.get("source") or {}).get("kind") == "road-labels" for l in layers)
    fixed = []
    for note in notes:
        if isinstance(note, str):
            for old, new in _OLD_SOURCE_WORDING:
                if "road names" in new and (not has_roads or "road names" in note):
                    continue
                note = note.replace(old, new)
        fixed.append(note)
    return figure if fixed == notes else {**figure, "notes": fixed}


# The CIR theme's former blues, replaced by CIR blue #2DA9DE (custom colours are left alone).
_OLD_CIR_COLOURS = {"primary": ("#1E9FD8", "#2DA9DE"), "accent": ("#0F7FB4", "#2DA9DE"), "label_fill": ("#E3F3FB", "#E6F5FB")}


def _upgrade_theme(theme: Dict[str, Any]) -> Dict[str, Any]:
    fixed = dict(theme)
    for key, (old, new) in _OLD_CIR_COLOURS.items():
        if str(fixed.get(key) or "").upper() == old:
            fixed[key] = new
    return fixed


_MI = 1609.344


def _near(value: Any, miles: float) -> bool:
    try:
        return abs(float(value) - miles * _MI) < 5
    except (TypeError, ValueError):
        return False


def _upgrade_figure(figure: Any) -> Any:
    """Map changes to built-in figures that saved reports pick up when read.

    - A1: a pin at the project's location over the state and county outlines.
    - Wetland H2 (conservation lands): searched within 2 mi with a 2 mi buffer, widened to 10 mi
      only when nothing is found (it was a 10 mi search and buffer). The map is framed afresh.
    """
    if not isinstance(figure, dict) or not isinstance(figure.get("map"), dict):
        return figure
    layers = figure["map"].get("layers")
    if not isinstance(layers, list):
        return figure
    kinds = [((l.get("source") or {}).get("kind") if isinstance(l, dict) else None) for l in layers]
    fid = figure.get("figure_id")
    if fid == "A1" and "epsa-boundary" in kinds and "project-location" not in kinds:
        pin = _location_layer().model_dump(mode="json")
        return {**figure, "map": {**figure["map"], "layers": [*layers, pin]}}
    if fid == "H2" and "conservation-lands" in kinds:
        source = lambda l: (l.get("source") or {}) if isinstance(l, dict) else {}  # noqa: E731
        old = [
            l for l in layers
            if (source(l).get("kind") in ("conservation-lands", "project-buffer") and _near(source(l).get("distance_m"), 10))
        ]
        if not old:
            return figure
        fixed = []
        for l in layers:
            if l in old and source(l).get("kind") == "conservation-lands":
                l = {**l, "source": {**source(l), "distance_m": round(2 * _MI, 1), "fallback_m": round(10 * _MI, 1)}}
            elif l in old:
                l = {**l, "name": "2 mi Buffer", "source": {**source(l), "distance_m": round(2 * _MI, 1)}}
            fixed.append(l)
        view = {**(figure["map"].get("view") or {}), "center": None, "zoom": None, "context_m": round(10 * _MI, 1)}
        return {**figure, "map": {**figure["map"], "layers": fixed, "view": view}}
    return figure


def _location_layer() -> MapLayer:
    """A pin at the centre of the project boundary (A1: where the site is in the state)."""
    return MapLayer(
        id="project-location",
        name="Project Location",
        source=LayerSource(kind="project-location"),
        color="#E00000",
        line_width=2,
    )


def _boundary_layer() -> MapLayer:
    return MapLayer(
        name="Project Boundary",
        source=LayerSource(kind="project-boundary"),
        color="#C00000",
        line_width=2.5,
    )


# --------------------------------------------------------------------------- Appendix A presets

# Notes cite the original publishers of the data, not EPSA (which only stores copies).
_A_SOURCES = (
    "Data sources: State and county boundaries – U.S. Census Bureau; project location – ReportAll parcel data; "
    "base imagery – Google."
)
MILE_M = 1609.344
_A_DISCLAIMER = "Desktop screening only; boundaries are approximate and not survey-grade."


def _state_layer() -> MapLayer:
    """The project's state, from EPSA's state_boundary table."""
    return MapLayer(
        id="state",
        name="State Boundary",
        source=LayerSource(kind="epsa-boundary", boundary_level="state"),
        color="#7CFC00",
        line_width=2,
    )


def _county_layer() -> MapLayer:
    """The project's county, from EPSA's county_boundary table."""
    return MapLayer(
        id="county",
        name="County Boundary",
        source=LayerSource(kind="epsa-boundary", boundary_level="county"),
        color="#FFFF00",
        line_width=2.5,
    )


def _parcels_layer() -> MapLayer:
    return MapLayer(
        id="parcels",
        name="Project Parcels",
        source=LayerSource(kind="project-parcels"),
        color="#FFD700",
        line_width=2,
    )


APPENDIX_A_PRESETS: Dict[str, Dict[str, Any]] = {
    "A1": {
        "map": lambda: FigureMap(
            layers=[_state_layer(), _county_layer(), _location_layer()],
            view=MapView(basemap="google-hybrid", fit_to="state"),
        ),
        "notes": [_A_SOURCES, "The project lies in {{county}} County, {{state_name}}. " + _A_DISCLAIMER],
    },
    "A2": {
        "map": lambda: FigureMap(
            layers=[_county_layer(), _boundary_layer()],
            view=MapView(basemap="google-hybrid", fit_to="county"),
        ),
        "notes": [
            "Data sources: County boundary – U.S. Census Bureau; project boundary – ReportAll parcel data; base imagery – Google.",
            "The project site is near {{place}}, {{county}} County, {{state_name}}. " + _A_DISCLAIMER,
        ],
    },
    # A3 (per the CIR reference): for a desktop review the assessment area IS the project boundary,
    # so the map shows only the boundary, zoomed to the site. Rings can still be added per project.
    "A3": {
        "map": lambda: FigureMap(
            layers=[_boundary_layer().model_copy(update={"name": "Project Boundary and Assessment Area"})],
        ),
        "notes": [
            "Data sources: Project boundary – ReportAll parcel data; base imagery – Google.",
            "The project boundary and the assessment area are the same for this desktop review "
            "(about {{site_acres}} ac).",
            "Desktop screening only. Boundaries and features are approximate and not survey-grade.",
        ],
    },
    "A4": {
        "map": lambda: FigureMap(layers=[_parcels_layer()]),
        "notes": [
            "Data sources: Parcels – ReportAll parcel data (county appraisal records); base imagery – Google.",
            "Parcel ID(s): {{parcel_ids}}. Owner(s) of record: {{parcel_owners}}. Total {{site_acres}} acres.",
        ],
    },
    # A5 (per the CIR reference): the parcels that adjoin the project, filled yellow, around the
    # project parcel filled red; framed on the surrounding parcels.
    "A5": {
        "map": lambda: FigureMap(
            layers=[
                MapLayer(
                    id="adjoining",
                    name="Surrounding Parcels",
                    source=LayerSource(kind="adjoining-parcels"),
                    color="#FFFF00",
                    fill="#FFFF00",
                    line_width=3,
                ),
                MapLayer(
                    id="project",
                    name="Project Parcel & Assessment Area",
                    source=LayerSource(kind="project-boundary"),
                    color="#FF0000",
                    fill="#C00000",
                    line_width=3,
                ),
            ],
            view=MapView(fit_to="adjoining"),
        ),
        "notes": [
            "Data sources: Parcel boundaries – ReportAll parcel data ({{county}} County parcel records); "
            "base imagery – Google.",
            # Filled from ReportAll (count, main land cover, buildings); land cover in detail is Figure B2.
            "{{adjoining_parcels}} See Figure B2 for land cover.",
        ],
    },
}


# Appendix B presets (per the CIR reference).
APPENDIX_A_PRESETS["B1"] = {
    # The site in its setting: the boundary with about a mile of surrounding land on every side.
    "map": lambda: FigureMap(
        layers=[_boundary_layer().model_copy(update={"name": "Project Boundary and Assessment Area"})],
        view=MapView(context_m=MILE_M),
    ),
    "notes": [
        "Data sources: Project boundary – ReportAll parcel data; land cover – USGS NLCD (via ReportAll); "
        "base imagery – Google.",
        # Filled from the project parcels' NLCD land cover, e.g. "The site is mainly grassland and cropland, ...".
        "{{site_description}} Desktop screening only; boundaries are approximate and not survey-grade.",
    ],
}


APPENDIX_A_PRESETS["B3"] = {
    # Land cover in the wider setting (per the CIR reference): the B2 map zoomed out to about
    # 3 miles around the site, so nearby towns and corridors show. The second note is filled from
    # the classes on the map itself ({{map_land_cover}}, worked out by the editor).
    "map": lambda: FigureMap(
        layers=[
            MapLayer(
                id="landcover",
                name="Land Cover (NLCD 2025)",
                source=LayerSource(kind="epsa", layer_key="landCover"),
                color="#7F7F7F",
                opacity=1,
            ),
            MapLayer(
                id="boundary",
                name="Project Boundary and Assessment Area",
                source=LayerSource(kind="project-boundary"),
                color="#000000",
                line_width=2,
            ),
        ],
        view=MapView(context_m=3 * MILE_M),
    ),
    "notes": [
        "Data sources: Land cover – USGS Annual National Land Cover Database (NLCD) 2025; "
        "project boundary – ReportAll parcel data.",
        "{{map_land_cover}}",
    ],
}


APPENDIX_A_PRESETS["B2"] = {
    # Land cover around the site: EPSA's NLCD 2025 layer with the boundary in black on top, the same
    # area as B1. The editor's legend lists the NLCD classes actually on the map.
    "map": lambda: FigureMap(
        layers=[
            MapLayer(
                id="landcover",
                name="Land Cover (NLCD 2025)",
                source=LayerSource(kind="epsa", layer_key="landCover"),
                color="#7F7F7F",
                opacity=1,
            ),
            MapLayer(
                id="boundary",
                name="Project Boundary and Assessment Area",
                source=LayerSource(kind="project-boundary"),
                color="#000000",
                line_width=2,
            ),
        ],
        view=MapView(context_m=MILE_M),
    ),
    "notes": [
        "Data sources: Land cover – USGS Annual National Land Cover Database (NLCD) 2025; "
        "project boundary – ReportAll parcel data.",
        "{{site_description}} Adjoining parcels are mainly {{adjoining_main_cover}}.",
    ],
}


def _catalogue_body(theme_key: str) -> ReportDocument:
    figures = []
    for figure_id, title in FIGURES:
        spec = PHASE1_SPECS.get(figure_id)
        if spec is not None:  # B4–H5: built from a map recipe (report_types.py)
            figures.append(_figure_from_spec({"id": figure_id, "title": title, **spec}))
            continue
        preset = APPENDIX_A_PRESETS.get(figure_id)
        figure = Figure(
            figure_id=figure_id,
            title=title,
            appendix=figure_id[0],
            legend=[LegendItem(label="Project Boundary", kind="fill", color="#C00000")],
            legend_auto=True,
            notes=["Data sources: Project boundary – ReportAll parcel data; base imagery – Google."],
            map=FigureMap(layers=[_boundary_layer()]),
        )
        if preset:
            figure.map = preset["map"]()
            figure.notes = list(preset["notes"])
            figure.legend = []  # built from the layers by the editor
        figures.append(figure)
    return ReportDocument(theme=BUILTIN_THEMES[theme_key].model_copy(), figures=figures)


# Colours for distance rings, by miles (visible on imagery; each ring its own colour).
_RING_COLOURS = {
    0.1: "#FF6600",
    0.25: "#FF0000",
    1 / 3: "#C000C0",
    0.5: "#FFC000",
    1: "#00B0F0",
    2: "#00FF00",
    3: "#FF00FF",
    5: "#FFFF00",
    15: "#404040",
}
# Context buffers drawn as a shaded disc (as in the CIR deck), not just a ring.
_RING_FILLS = {15: "#BFBFBF"}
# Appendix F databases: layer name, ASTM search distance (mi), pin colour (the first legend class).
_REGULATORY = {
    "npl": ("Superfund Site – National Priorities List (NPL)", 1, "#2E8B57"),
    "sems": ("Superfund Enterprise Management System (SEMS) Site", 0.5, "#C00000"),
    "rcra": ("RCRA Site", 1, "#B5E61D"),
    "rcra_large": ("Hazardous Waste TSD Facility, LQG or Transporter", 1, "#FF6600"),
    "tanks": ("Storage Tank Site", 0.5, "#FF8C00"),
    "brownfields": ("Brownfields and RCRA Corrective Action Site", 1, "#FFA500"),
    "landfills": ("Landfill", 5, "#FFD700"),
    "tri": ("Toxics Release Inventory (TRI) Facility", 1, "#800080"),
    "echo": ("EPA ECHO Facility", 1, "#2BB5E8"),
    "facilities": ("Nearby Registered Facility", 1, "#C00000"),
}
# Colours of EPSA point/line layers on report maps.
_FEATURE_COLOURS = {
    "oilGasWells": "#000000",
    "pipelines": "#FF00FF",
    "transmissionLines": "#FFD700",
    "asrTowers": "#00E5FF",
    "brownfields": "#8B4513",
}


def _recipe_layer(recipe: tuple, index: int) -> MapLayer:
    """A map layer from a catalogue recipe (see report_types.py)."""
    kind = recipe[0]
    if kind == "state":
        return _state_layer()
    if kind == "county":
        return _county_layer()
    if kind == "location":
        return _location_layer()
    if kind in ("boundary", "boundary_black"):
        black = kind == "boundary_black"
        return MapLayer(
            id=f"boundary{index}",
            name=recipe[1],
            source=LayerSource(kind="project-boundary"),
            color="#000000" if black else "#C00000",
            line_width=2 if black else 2.5,
        )
    if kind == "parcels":
        return _parcels_layer().model_copy(update={"id": f"parcels{index}", "name": recipe[1]})
    if kind == "ring":
        miles, name = recipe[1], recipe[2]
        return MapLayer(
            id=f"ring{index}",
            name=name,
            source=LayerSource(kind="project-buffer", distance_m=round(miles * MILE_M, 1)),
            color=_RING_COLOURS.get(miles, "#00B0F0"),
            fill=_RING_FILLS.get(miles),
            line_width=2,
        )
    if kind == "epsa":
        return MapLayer(
            id=f"epsa{index}",
            name=recipe[2],
            source=LayerSource(kind="epsa", layer_key=recipe[1]),
            color="#7F7F7F",
            opacity=0.8,
        )
    if kind == "features":
        key, name, miles = recipe[1], recipe[2], recipe[3]
        return MapLayer(
            id=f"features{index}",
            name=name,
            source=LayerSource(kind="epsa-features", layer_key=key, distance_m=round(miles * MILE_M, 1)),
            color=recipe[4] if len(recipe) > 4 else _FEATURE_COLOURS.get(key, "#C00000"),
            line_width=2,
        )
    if kind == "structures":
        name, miles = recipe[1], recipe[2]
        return MapLayer(
            id=f"structures{index}",
            name=name,
            source=LayerSource(kind="site-structures", distance_m=round(miles * MILE_M, 1)),
            color="#FFFF00",
            line_width=3,
        )
    if kind == "facilities":
        name, miles = recipe[1], recipe[2]
        return MapLayer(
            id=f"facilities{index}",
            name=name,
            source=LayerSource(kind="epa-facilities", distance_m=round(miles * MILE_M, 1)),
            color="#8B0000",
            line_width=3,
        )
    if kind == "topo":
        year = recipe[1]
        return MapLayer(
            id=f"topo{index}",
            name=f"Topographic Map {year}",
            source=LayerSource(kind="topo-map", layer_key=str(year)),
            opacity=1,
        )
    if kind == "history":
        year = recipe[1]
        return MapLayer(
            id=f"history{index}",
            name=f"Historical Imagery {year}",
            source=LayerSource(kind="historical-imagery", layer_key=str(year)),
            opacity=1,
        )
    if kind == "roads":
        return MapLayer(id=f"roads{index}", name="Road Names", source=LayerSource(kind="road-labels"), color="#FFFFFF")
    if kind == "cdl":
        return MapLayer(
            id=f"cdl{index}",
            name=f"Cropland Data Layer (USDA NASS {CDL_YEAR})",
            source=LayerSource(kind="cdl", layer_key=str(CDL_YEAR)),
            color="#7F7F7F",
            opacity=1,
        )
    if kind == "water_wells":
        miles = recipe[1]
        return MapLayer(
            id=f"waterwells{index}",
            name=f"Groundwater Wells within {miles:g} mi",
            source=LayerSource(kind="water-wells", distance_m=round(miles * MILE_M, 1)),
            color="#FFD700",
            line_width=3,
        )
    if kind == "critical_habitat":
        miles = recipe[1] if len(recipe) > 1 else 5
        return MapLayer(
            id=f"crithab{index}",
            name="Critical Habitat (USFWS)",
            source=LayerSource(kind="critical-habitat", distance_m=round(miles * MILE_M, 1)),
            color="#E00000",
            opacity=0.9,
            line_width=2,
        )
    if kind == "ecoregions":
        return MapLayer(
            id=f"ecoregions{index}",
            name="Ecoregions (EPA Level III)",
            source=LayerSource(kind="ecoregions"),
            color="#3333AA",
            opacity=0.9,
            line_width=1.5,
        )
    if kind == "species_ranges":
        return MapLayer(
            id=f"species{index}",
            name="Listed Species Ranges (USFWS)",
            source=LayerSource(kind="species-ranges"),
            color="#C55A11",
            opacity=0.9,
            line_width=1.5,
        )
    if kind == "conservation":
        miles = recipe[1] if len(recipe) > 1 else 1
        fallback = recipe[2] if len(recipe) > 2 else None
        return MapLayer(
            id=f"conservation{index}",
            name="Conservation Lands",
            source=LayerSource(
                kind="conservation-lands",
                distance_m=round(miles * MILE_M, 1),
                fallback_m=round(fallback * MILE_M, 1) if fallback else None,
            ),
            color="#00A2E8",
            opacity=0.9,
            line_width=1.5,
        )
    if kind == "historic":
        miles = recipe[1] if len(recipe) > 1 else 1
        return MapLayer(
            id=f"historic{index}",
            name=f"Historic Resources within {miles:g} mi",
            source=LayerSource(kind="historic-resources", distance_m=round(miles * MILE_M, 1)),
            color="#1F3A93",
            opacity=1,
            line_width=3,
        )
    if kind == "regulatory":
        key = recipe[1]
        name, miles, colour = _REGULATORY[key]
        if len(recipe) > 2:
            miles = recipe[2]
        return MapLayer(
            id=f"regulatory{index}",
            name=name,
            source=LayerSource(kind="regulatory-records", layer_key=key, distance_m=round(miles * MILE_M, 1)),
            color=colour,
            line_width=2,
            opacity=1,
        )
    if kind == "watershed":
        miles = recipe[1] if len(recipe) > 1 else 1
        return MapLayer(
            id=f"watershed{index}",
            name="HUC-12 Watersheds (USGS WBD)",
            source=LayerSource(kind="watershed", distance_m=round(miles * MILE_M, 1)),
            color="#C03BC0",
            fill="#F5B3F0",
            opacity=0.45,
            line_width=2.5,
        )
    if kind == "wetlands":
        riverine = len(recipe) > 1 and recipe[1] == "riverine"
        return MapLayer(
            id=f"wetlands{index}",
            name="NWI Riverine" if riverine else "NWI Wetlands",
            source=LayerSource(kind="wetlands", layer_key="riverine" if riverine else None, distance_m=round(MILE_M, 1)),
            color="#0190BF",
            opacity=0.7,
            line_width=1,
        )
    if kind == "flood_zones":
        return MapLayer(
            id=f"flood{index}",
            name="FEMA Flood Hazard Zones",
            source=LayerSource(kind="flood-zones", distance_m=round(MILE_M, 1)),
            color="#1A8FB5",
            opacity=0.55,
            line_width=1,
        )
    if kind == "oil_gas_wells":
        miles = recipe[1]
        injection = len(recipe) > 2 and recipe[2] == "injection"
        return MapLayer(
            id=f"oilgas{index}",
            name="Service / Storage / Injection Wells" if injection else "Oil and Gas Wells",
            source=LayerSource(kind="oil-gas-wells", layer_key="injection" if injection else None, distance_m=round(miles * MILE_M, 1)),
            color="#FFFF00" if injection else "#1B9E3E",
            line_width=3,
        )
    if kind == "pipelines":
        miles = recipe[1]
        return MapLayer(
            id=f"pipelines{index}",
            name="Pipeline",
            source=LayerSource(kind="oil-gas-pipelines", distance_m=round(miles * MILE_M, 1)),
            color="#C00000",
            line_width=3,
        )
    if kind == "radon":
        return MapLayer(
            id=f"radon{index}",
            name="EPA Radon Zones",
            source=LayerSource(kind="radon-zones"),
            color="#666666",
            opacity=0.9,
        )
    if kind == "hydrography":
        return MapLayer(
            id=f"hydro{index}",
            name="Surface Water (NHD)",
            source=LayerSource(kind="hydrography"),
            color="#2F80ED",
            line_width=2,
            opacity=0.9,
        )
    if kind == "aquifers":
        return MapLayer(
            id=f"aquifers{index}",
            name="Aquifers",
            source=LayerSource(kind="aquifers"),
            color="#888888",
            opacity=0.6,
        )
    if kind == "slope_map":
        return MapLayer(
            id=f"slopemap{index}",
            name="3DEP Slope Map",
            source=LayerSource(kind="slope-map"),
            color="#BDBDBD",
            opacity=0.85,
        )
    if kind == "profile":
        ew = recipe[1] == "ew"
        return MapLayer(
            id=f"profile{index}",
            name="Elevation Profile (W–E)" if ew else "Elevation Profile (N–S)",
            source=LayerSource(kind="elevation-profile", layer_key="ew" if ew else "ns"),
            color="#E8771E",
            line_width=2.5,
        )
    if kind == "slope":
        return MapLayer(
            id=f"slope{index}",
            name="Slope",
            source=LayerSource(kind="slope-classes"),
            color="#2ECC40",
            opacity=0.6,
        )
    if kind == "hydric":
        return MapLayer(
            id=f"hydric{index}",
            name="Hydric Rating",
            source=LayerSource(kind="hydric-soils"),
            color="#333333",
            opacity=0.6,
        )
    if kind == "hillshade_tinted":
        return MapLayer(
            id=f"hillshade{index}",
            name="Hillshade Elevation Tinted (USGS 3DEP)",
            source=LayerSource(kind="slope-map", layer_key="tinted"),
            color="#9E9E9E",
            opacity=0.85,
        )
    if kind == "site_nlcd":
        return MapLayer(
            id=f"sitecover{index}",
            name="Land Cover within the Site (NLCD 2025)",
            source=LayerSource(kind="site-land-cover"),
            color="#7F7F7F",
            opacity=0.85,
        )
    if kind == "soil_property":
        return MapLayer(
            id=f"soil{index}",
            name=SOIL_PROPERTY_NAMES[recipe[1]],
            source=LayerSource(kind="soil-property", layer_key=recipe[1]),
            color="#333333",
            opacity=0.6,
        )
    if kind == "streams":
        return MapLayer(
            id=f"streams{index}",
            name="Streams",
            source=LayerSource(kind="streams"),
            color="#2F80ED",
            line_width=2,
        )
    if kind == "geology":
        return MapLayer(
            id=f"geology{index}",
            name="Geologic Units",
            source=LayerSource(kind="geology"),
            color="#555555",
            opacity=0.75,
        )
    if kind == "woodland":
        return MapLayer(
            id=f"woodland{index}",
            name="Tree Canopy",
            source=LayerSource(kind="woodland", layer_key="2024"),
            color="#228B22",
            opacity=0.85,
        )
    if kind == "nlcd_year":
        year = recipe[1]
        return MapLayer(
            id=f"landcover{index}",
            name=f"Land Cover (NLCD {year})",
            source=LayerSource(kind="nlcd-year", layer_key=str(year)),
            opacity=1,
        )
    if kind == "nlcd":
        return MapLayer(
            id=f"landcover{index}",
            name="Land Cover (NLCD 2025)",
            source=LayerSource(kind="epsa", layer_key="landCover"),
            color="#7F7F7F",
            opacity=1,
        )
    raise ValueError(f"Unknown layer recipe {recipe!r}")


def _figure_from_spec(spec: Dict[str, Any]) -> Figure:
    layers = [_recipe_layer(recipe, i) for i, recipe in enumerate(spec["layers"])]
    fit_to = None
    if spec.get("fit") == "layers":  # framed on the first layer's own data (F12: the state's counties)
        fit_to = layers[0].id if layers else None
    elif spec.get("fit") in ("state", "county"):
        fit_to = next((l.id for l in layers if l.source.boundary_level == spec["fit"]), None)
    elif spec.get("fit") == "rings":
        rings = [l for l in layers if l.source.kind == "project-buffer"]
        fit_to = max(rings, key=lambda l: l.source.distance_m or 0).id if rings else None
    view = MapView(fit_to=fit_to, context_m=spec.get("context_m"), basemap=spec.get("basemap", "google-satellite"))
    return Figure(
        figure_id=spec["id"],
        title=spec["title"],
        appendix=spec["id"][0],
        legend=[],  # built from the layers by the editor
        legend_auto=True,
        notes=list(spec["notes"]),
        map=FigureMap(layers=layers, view=view),
    )


def _typed_catalogue_body(report_type: str, theme_key: str) -> ReportDocument:
    """A Biological, Cultural or Wetland Delineation appendix catalogue (report_types.py)."""
    catalogue = CATALOGUES[report_type]
    return ReportDocument(
        report_type=report_type,
        theme=BUILTIN_THEMES[theme_key].model_copy(),
        sections=[Section(key=k, title=t) for k, t in catalogue["sections"].items()],
        figures=[_figure_from_spec(spec) for spec in catalogue["figures"]],
    )


def _blank_body() -> ReportDocument:
    return ReportDocument(
        theme=BUILTIN_THEMES["white_label"].model_copy(),
        sections=[Section(key="A", title="Appendix A – Figures")],
        figures=[
            Figure(
                figure_id="A1",
                title="Site Location Map",
                appendix="A",
                legend=[LegendItem(label="Project Boundary", kind="fill", color="#C00000")],
                legend_auto=True,
                notes=["Data sources: Project boundary – ReportAll parcel data; base imagery – Google."],
                map=FigureMap(layers=[_boundary_layer()]),
            )
        ],
    )


# id: (name, description, body factory)
BUILTIN_TEMPLATES: Dict[str, Tuple[str, str, Any]] = {
    "builtin-cir-esa": (
        "CIR – Phase I ESA appendices (A–H)",
        "Cleantech Industry Resources theme with the full 71-figure appendix catalogue.",
        lambda: _catalogue_body("cir"),
    ),
    "builtin-solargistix-esa": (
        "Solargistix – Phase I ESA appendices (A–H)",
        "Solargistix theme with the full 71-figure appendix catalogue.",
        lambda: _catalogue_body("solargistix"),
    ),
    "builtin-cir-biological": (
        "CIR – Biological Resources & T&E Species appendices (A–E)",
        "Cleantech Industry Resources theme with the 28-figure Biological Resources and T&E Species Assessment catalogue.",
        lambda: _typed_catalogue_body("biological", "cir"),
    ),
    "builtin-cir-cultural": (
        "CIR – Cultural Resources appendices (A–E)",
        "Cleantech Industry Resources theme with the 33-figure Cultural Resources Assessment catalogue.",
        lambda: _typed_catalogue_body("cultural", "cir"),
    ),
    "builtin-cir-wetland": (
        "CIR – Wetland Delineation appendices (A–I)",
        "Cleantech Industry Resources theme with the 32-figure Desktop Wetland Delineation catalogue.",
        lambda: _typed_catalogue_body("wetland", "cir"),
    ),
    "builtin-blank": (
        "Blank white-label template",
        "One section and one figure with a neutral theme. Clone it to build a template for another company.",
        _blank_body,
    ),
}
DEFAULT_TEMPLATE_ID = "builtin-cir-esa"
# The template a new report of each type starts from unless another is chosen.
DEFAULT_TEMPLATE_BY_TYPE: Dict[str, str] = {
    "phase1_esa": "builtin-cir-esa",
    "biological": "builtin-cir-biological",
    "cultural": "builtin-cir-cultural",
    "wetland": "builtin-cir-wetland",
}


def builtin_template_body(template_id: str) -> Optional[ReportDocument]:
    entry = BUILTIN_TEMPLATES.get(template_id)
    return entry[2]() if entry else None


# --------------------------------------------------------------------------- template <-> report


def strip_project_details(body: ReportDocument) -> ReportDocument:
    """What a template keeps: structure, theme and defaults, but nothing tied to one project."""
    data = body.model_dump(mode="json")
    data["template_id"] = None
    data["template_name"] = None
    data["start_page"] = 1
    tb = data["title_block"]
    tb["project"] = ""
    tb["date"] = ""
    tb["location"] = ""
    for figure in data["figures"]:
        figure["include"] = True
        m = figure["map"]
        m["mode"] = "live"
        m["image_file_id"] = None
        m["image_file_name"] = None
        m["image_pdf_page"] = 1
        m["snapshot_file_id"] = None
        m["width_m"] = None
        m["snapshot_key"] = None
        m["load_errors"] = []
        m["view"]["center"] = None
        m["view"]["zoom"] = None
        # Uploaded KMZ files belong to the project they were uploaded to.
        m["layers"] = [layer for layer in m["layers"] if layer["source"]["kind"] != "kmz"]
    return ReportDocument.model_validate(data)


def report_from_template(
    body: ReportDocument,
    *,
    template_id: str,
    template_name: str,
    project_name: str = "",
    location: str = "",
    prepared_by: str = "",
    report_type: Optional[str] = None,
) -> ReportDocument:
    """A new report for one project, copied from a template (of ``report_type`` if given)."""
    report = copy.deepcopy(strip_project_details(body))
    if report_type:
        if report.contents == default_contents(report.report_type):
            report.contents = default_contents(report_type)
        report.report_type = report_type
    for figure in report.figures:
        figure.uid = uuid.uuid4().hex
        renamed = {}
        for layer in figure.map.layers:
            renamed[layer.id] = layer.id = uuid.uuid4().hex
        if figure.map.view.fit_to:
            figure.map.view.fit_to = renamed.get(figure.map.view.fit_to)
    project = ", ".join(part for part in (project_name.strip(), location.strip()) if part)
    report.title_block.project = project[:80]
    report.title_block.location = location.strip()[:80]
    report.title_block.date = date.today().strftime("%d-%b-%Y")
    if not report.title_block.prepared_by:
        report.title_block.prepared_by = prepared_by[:20]
    report.template_id = template_id
    report.template_name = template_name[:80]
    return report


def new_report_document(project_name: str = "", location: str = "", prepared_by: str = "") -> ReportDocument:
    """A report from the default CIR template."""
    name = BUILTIN_TEMPLATES[DEFAULT_TEMPLATE_ID][0]
    return report_from_template(
        builtin_template_body(DEFAULT_TEMPLATE_ID),
        template_id=DEFAULT_TEMPLATE_ID,
        template_name=name,
        project_name=project_name,
        location=location,
        prepared_by=prepared_by,
    )


# --------------------------------------------------------------------------- rendering helpers


def included_figures(document: ReportDocument, only_uid: Optional[str] = None) -> List[Figure]:
    figures = [f for f in document.figures if f.include]
    if only_uid:
        figures = [f for f in figures if f.uid == only_uid]
    return figures


def page_numbers(document: ReportDocument) -> Tuple[Optional[int], Dict[str, int]]:
    """The contents page's number (None when it is left out) and each included figure's.

    The contents page is the first page (``start_page``) and the figures follow it.
    """
    contents = document.contents
    first = document.start_page
    contents_page = first if contents is not None and contents.include else None
    start = first + 1 if contents_page is not None else first
    return contents_page, {f.uid: start + i for i, f in enumerate(included_figures(document))}


def contents_entries(document: ReportDocument, numbers: Dict[str, int]) -> List[Tuple[str, str, int, str]]:
    """(section key, "Appendix A - Title", first page, first figure uid) for every section with pages."""
    values = document.variable_values()
    entries = []
    for section in document.sections:
        first = next((f for f in document.figures if f.appendix == section.key and f.uid in numbers), None)
        if first is None:
            continue
        title = fill_variables(section.title, values).strip()
        if not title:
            label = f"Appendix {section.key}"
        elif title.lower().startswith("appendix"):
            label = title  # titles usually read "Appendix A – Regional Location …" already
        else:
            label = f"Appendix {section.key} - {title}"
        entries.append((section.key, label[:160], numbers[first.uid], first.uid))
    return entries


_VARIABLE = re.compile(r"\{\{\s*([A-Za-z][A-Za-z0-9_]*)\s*\}\}")


def fill_variables(text: str, values: Dict[str, str]) -> str:
    """{{key}} -> value (keys are matched case-insensitively); unknown names stay as written."""
    lookup = {k.lower(): v for k, v in values.items()}
    return _VARIABLE.sub(lambda m: lookup.get(m.group(1).lower(), m.group(0)), text or "")


# Facts the editor reads from the EPSA project (projectFacts.ts FACT_LABELS). The editor leaves out
# those it has no value for (e.g. no ReportAll land cover -> no site_description).
PROJECT_FACT_KEYS = frozenset(
    {
        "county", "state", "state_name", "state_fips", "place", "parcel_ids", "parcel_owners", "site_acres",
        "latitude", "longitude", "site_description", "site_land_cover", "adjoining_parcels", "adjoining_count",
        "adjoining_land_use", "adjoining_land_cover", "adjoining_main_cover",
    }
)


def _known_but_empty(name: str) -> bool:
    """A project fact or a {{map_…}} value that simply has no value for this project or map."""
    key = name.lower()
    return key in PROJECT_FACT_KEYS or key.startswith("map_")


def printed_text(text: str, values: Dict[str, str]) -> str:
    """Text as printed: variables filled, and a known value that is missing left out rather than
    printed as "{{site_description}}" (a misspelt name is still printed, so it gets noticed)."""
    filled = fill_variables(text, values)
    blanked = _VARIABLE.sub(lambda m: "" if _known_but_empty(m.group(1)) else m.group(0), filled)
    if blanked == filled:
        return filled
    tidy = re.sub(r"\s+([.,;:])", r"\1", re.sub(r"[ \t]{2,}", " ", blanked))
    # A blank list item leaves "Data sources:; x" or "a;; b".
    return re.sub(r"([:;]);+", r"\1", tidy).strip()


def figure_to_page(document: ReportDocument, figure: Figure, page_number: Optional[int]) -> AppendixFigurePage:
    """The printed page for one figure, with {{variables}} filled in (the map image is supplied separately)."""
    values = {**document.variable_values(), **figure.map_facts}

    def r(text: str) -> str:
        return fill_variables(text, values)

    info = figure.map_information
    return AppendixFigurePage(
        theme=document.theme,
        figure_id=figure.figure_id,
        title=(r(figure.title).strip() or figure.figure_id)[:120],
        appendix_title=r(document.section_title(figure.appendix))[:120],
        legend=[item.model_copy(update={"label": (r(item.label) or item.label)[:80]}) for item in figure.legend],
        # A note that was only a missing value ("{{map_wetlands}}" before the map loaded) is left out.
        notes=[clip_sentences(n, 400) for n in (printed_text(note, values) for note in figure.notes) if n.strip(" .,;:")],
        map_information=info.model_copy(
            update={
                "assessment_type": r(info.assessment_type)[:60],
                "coordinate_system": r(info.coordinate_system)[:60],
                "coordinate_note": r(info.coordinate_note)[:90] if info.coordinate_note else info.coordinate_note,
            }
        ),
        title_block=document.title_block,
        page_number=page_number,
        map_width_m=figure.map.width_m if figure.map.mode == "live" else None,
    )


def map_file_for(figure: Figure) -> Optional[str]:
    """The stored file that fills this figure's map frame, if any."""
    if figure.map.mode == "image":
        return figure.map.image_file_id
    return figure.map.snapshot_file_id
