"""Report types and the appendix catalogue each one starts with.

Phase I ESA uses the catalogue in ``catalogue.py`` (with its presets in
``document.py``). The Biological and Cultural catalogues below follow the CIR
Project Vial appendix decks (261106 Biological Resources and T&E Species
Assessment, 261030 Cultural Resources Assessment): same sections, figure
numbers, titles, legends and data-source notes. Project-specific findings are
left to the author (or filled from ``{{variables}}``); maps are pre-filled
where EPSA has the data, otherwise they start with the project boundary.

Layer recipes (built into map layers by ``document.py``):
  ("state",) / ("county",)          state / county outline (Census, EPSA PostGIS)
  ("location",)                     a pin at the centre of the project boundary
  ("boundary", name)                project boundary, red outline
  ("boundary_black", name)          project boundary, black outline (over land cover)
  ("parcels", name)                 project parcels with their IDs
  ("ring", miles, name)             distance ring around the boundary
  ("epsa", layer_key, name)         an EPSA map layer (NWI, FEMA, soils, NRHP …)
  ("features", key, name, miles[, colour])  EPSA points/lines (wells, pipelines …) within miles of the site
  ("facilities", name, miles)       industrial / commercial facilities (US EPA) as labelled pins
  ("history", year)                 aerial (NAIP) or satellite (Landsat) imagery of that year
  ("topo", year)                    the USGS topographic map of that year, cut to the site
  ("nlcd_year", year)               USGS Annual NLCD land cover of that year (1985–2024), legend by class
  ("woodland",)                     woodland (NLCD forest and woody wetland) as solid green "Tree Canopy"
  ("geology",)                      geologic map units (USGS SGMC), legend by unit
  ("streams",)                      streams and rivers (USGS NHD), named ones labelled
  ("hydric",)                       soil map units on the site by hydric rating, legend by class
  ("soil_property", key)            soil map units on the site by a SSURGO property (SOIL_PROPERTY_NAMES), legend by class
  ("site_nlcd",)                    NLCD 2025 land cover inside the site only, legend and acres by class
  ("hillshade_tinted",)             USGS 3DEP hillshade tinted by elevation
  ("slope",)                        slope within the site (< 10%, 10–15%, > 15%), legend by class
  ("profile", "ns" | "ew")          elevation profile across the site with its chart
  ("slope_map",)                    USGS 3DEP slope map (yellow to red = steeper)
  ("aquifers",)                     TWDB major aquifers (Texas) / USGS principal aquifers, legend by aquifer
  ("hydrography",)                  USGS NHD streams by flow, ponds, inundation areas and dams, legend by class
  ("water_wells", miles)            groundwater wells within miles (TWDB GWDB / USGS), labelled by well number
  ("cdl",)                          USDA NASS Cropland Data Layer (crop types), legend by crop
  ("structures", name, miles)       buildings (FEMA USA Structures) and substations as labelled pins
  ("roads",)                        road names along the roads
  ("nlcd",)                         NLCD 2025 land cover, legend by class
View options: "fit": "state" | "county" | "rings" (largest ring) | "layers" (the first layer's data) | None (the site);
"context_m": ground shown around the frame.
"""

from __future__ import annotations

from typing import Any, Dict, List, Literal

ReportType = Literal["phase1_esa", "biological", "cultural", "wetland"]

REPORT_TYPES: Dict[str, Dict[str, str]] = {
    "phase1_esa": {"label": "Phase I Environmental Site Assessment", "short": "Phase I ESA"},
    "biological": {"label": "Biological Resources and T&E Species Assessment", "short": "Biological & T&E"},
    "cultural": {"label": "Cultural Resources Assessment", "short": "Cultural Resources"},
    "wetland": {"label": "Wetland Delineation", "short": "Wetland Delineation"},
}

MILE_M = 1609.344
_PB = "Project Boundary and Assessment Area"
_LOD = "Parcel Boundary and Preliminary Limit of Disturbance (LOD) area"
_DISCLAIMER = "Desktop screening only. Boundaries and features are approximate and not survey-grade."
_IMAGERY = "base imagery – Google"
# Latest USDA NASS Cropland Data Layer year (CroplandCROS service).
CDL_YEAR = 2025
_CDL_SOURCE = f"USDA NASS Cropland Data Layer ({CDL_YEAR}), CroplandCROS; project boundary – ReportAll parcel data"


def _fig(fid: str, title: str, layers: List[tuple], notes: List[str], **view: Any) -> Dict[str, Any]:
    return {"id": fid, "title": title, "layers": layers, "notes": notes, **view}


def _boundary_only(fid: str, title: str, source: str, *extra: str, context_m: float | None = None) -> Dict[str, Any]:
    """A figure EPSA can't map yet: the boundary on imagery, ready for an uploaded map or layer."""
    return _fig(fid, title, [("boundary", _PB)], [f"Data sources: {source}; {_IMAGERY}.", *extra], context_m=context_m)


def _regional(fid: str, title: str) -> Dict[str, Any]:
    return _fig(
        fid,
        title,
        [("state",), ("county",), ("location",)],
        [
            f"Data sources: State and county boundaries – U.S. Census Bureau; project location – ReportAll parcel data; {_IMAGERY}.",
            "The Project Area is in {{county}} County, {{state_name}}, near {{place}}.",
            _DISCLAIMER,
        ],
        fit="state",
        basemap="google-hybrid",
    )


def _site(fid: str, title: str) -> Dict[str, Any]:
    return _fig(
        fid,
        title,
        [("boundary", _PB)],
        [
            f"Data sources: Project boundary – ReportAll parcel data; {_IMAGERY}.",
            "The Project Boundary and the Assessment Area are the same for this desktop review: "
            "about {{site_acres}} ac.",
            _DISCLAIMER,
        ],
    )


def _years(prefix: str, title: str, years: List[int], source: str, first: int = 1) -> List[Dict[str, Any]]:
    """One figure per year (prefix.first, prefix.first+1, …) for an uploaded historic map or aerial."""
    return [
        _boundary_only(f"{prefix}.{i}", f"{title} - {year}", source)
        for i, year in enumerate(years, first)
    ]


_HYDRO = [
    ("epsa", "waterBodies", "NHD Waterbodies"),
    ("epsa", "wetland", "NWI Wetlands"),
    ("boundary", _PB),
]
_HYDRO_SOURCE = (
    "Data sources: USGS National Hydrography Dataset (NHD) and Watershed Boundary Dataset (WBD); "
    f"USFWS National Wetlands Inventory (NWI); {_IMAGERY}."
)
_THC = "Texas Historical Commission (THC), Texas Historic Sites Atlas"


CULTURAL_SECTIONS: Dict[str, str] = {
    "A": "Appendix A – Project Location and Development Footprint",
    "B": "Appendix B – Environmental and Geological Context",
    "C": "Appendix C – Known Cultural Resources and Previous Investigations",
    "D": "Appendix D – Historic Maps and Aerial Imagery",
    "E": "Appendix E – Preliminary Archaeological Sensitivity and Cultural Resources Risk Screening",
}

CULTURAL_FIGURES: List[Dict[str, Any]] = [
    _regional("A1", "Regional Project Location"),
    _site("A2", "Project Boundary and Study Area"),
    _fig(
        "A3",
        "Parcel Boundaries and Limits of Disturbance",
        [("parcels", _LOD)],
        [
            f"Data sources: Parcel boundaries – ReportAll parcel data ({{{{county}}}} County parcel records); {_IMAGERY}.",
            "The Project Boundary comprises parcel(s) {{parcel_ids}} ({{parcel_owners}}), about {{site_acres}} ac.",
            "The entire project boundary is treated as the assumed LOD for preliminary desktop screening.",
        ],
    ),
    _boundary_only("B1", "Geology and Landforms", "State geologic map (Texas: Geologic Atlas of Texas, USGS/TWDB)"),
    _fig(
        "B2",
        "Soils and Geoarchaeological Potential",
        [("epsa", "soilData", "Soil Map Units (SSURGO)"), ("boundary", _PB)],
        [
            "Data sources: USDA NRCS Web Soil Survey (SSURGO), {{county}} County, {{state_name}}.",
            "Frequently flooded soils along creek corridors have the highest potential for buried deposits.",
        ],
    ),
    _fig("B3", "Hydrology and Surface Water Features", _HYDRO, [_HYDRO_SOURCE]),
    _fig(
        "B4",
        "Floodplains and Flood Hazard Areas",
        [("epsa", "flood", "FEMA Flood Hazard Zones"), ("boundary", _PB)],
        [f"Data sources: FEMA National Flood Hazard Layer (NFHL); {_IMAGERY}."],
    ),
    _fig(
        "B5",
        "Mapped Wetlands and Aquatic Resources",
        [("epsa", "wetland", "NWI Wetlands"), ("boundary", _PB)],
        [
            f"Data sources: USFWS National Wetlands Inventory (NWI); {_IMAGERY}.",
            "NWI features are mapped from imagery and are not field-delineated.",
        ],
    ),
    _fig(
        "C1",
        "National Register of Historic Places (NRHP) Properties",
        [("epsa", "archaeologicalPlaces", "NRHP Properties"), ("ring", 5, "5 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: National Register of Historic Places (NRHP), National Park Service; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C2",
        "Cemeteries and Burial Grounds",
        [("ring", 5, "5 mi buffer zone"), ("ring", 1, "1 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}, cemetery records; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C3",
        "Courthouses, Museums, and Other Cultural Institutions",
        [("ring", 5, "5 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C4",
        "Recorded Historic Buildings and Structures",
        [("ring", 5, "5 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C5",
        "Historic Routes and Transportation Corridors",
        [("ring", 5, "5 mi buffer zone"), ("ring", 1, "1 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C6",
        "Official Historical Markers",
        [("ring", 5, "5 mi buffer zone"), ("ring", 1, "1 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "C7",
        "Designated Neighborhood Surveys",
        [("ring", 5, "5 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: {_THC}; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "D1.1",
        "USGS Quadrangle Map",
        [("epsa", "usgsTopo", "USGS Topographic Map"), ("boundary", _PB)],
        ["Data sources: USGS 7.5-minute topographic quadrangle (The National Map)."],
        context_m=MILE_M,
    ),
    *_years("D1", "Historic Topographic Maps", [1985, 2010, 2012, 2016, 2019, 2022], "USGS historical topographic map (topoView)", first=2),
    *_years("D2", "Historical Aerial Imagery", [1985, 1995, 2005, 2015, 2020, 2024, 2026], "Historical aerial imagery"),
    _boundary_only(
        "D3",
        "Former Structures, Roads and Land-Use Change",
        "Features digitized from aerial imagery; project boundary – ReportAll parcel data",
        context_m=MILE_M / 2,
    ),
    _fig(
        "E1",
        "Archaeological Sensitivity and Existing Disturbance",
        _HYDRO,
        [
            f"Data sources: USFWS NWI; USGS NHD; NPS NRHP; {_THC}; {_IMAGERY}.",
            "Sensitivity zones: S1 – High (within 75 m of tributary channels and 150 m of major creeks); "
            "S2 – Moderate (75–250 m from stream channels); S3 – Low (beyond 250 m).",
        ],
    ),
    _fig(
        "E2",
        "Cultural Resources Risk Screening by Project Area",
        [("parcels", "Project Parcels"), ("boundary", "Project Boundary")],
        [
            f"Data sources: Parcels – ReportAll parcel data; NRHP and {_THC}; USFWS NWI; Figure E1 sensitivity model; {_IMAGERY}.",
            "Archaeological rating: High (≥30%); Moderate (10–30%); Low (<10%).",
        ],
    ),
    _fig(
        "E3",
        "Historic Properties within the Indirect APE",
        [
            ("epsa", "archaeologicalPlaces", "NRHP Properties"),
            ("ring", 5, "5 mi buffer zone"),
            ("ring", 1, "Indirect APE (1 mi buffer)"),
            ("boundary", "Project Boundary (Direct APE)"),
        ],
        [
            f"Data sources: {_THC}; NPS NRHP; USGS US Topo; {_IMAGERY}.",
            "Indirect APE = 1-mile buffer of the site boundary; study area = 5-mile buffer.",
        ],
        fit="rings",
    ),
]

BIOLOGICAL_SECTIONS: Dict[str, str] = {
    "A": "Appendix A – Project Location and Development Footprint",
    "B": "Appendix B – Environmental and Ecological Context",
    "C": "Appendix C – Biological Resources and Species Screening",
    "D": "Appendix D – Habitat, Land Cover and Aerial Imagery Assessment",
    "E": "Appendix E – Preliminary Biological Sensitivity and T&E Species Risk Screening",
}

_EAGLE_NOTE = "Data sources: BirdLife International / IUCN Red List range maps; eBird."

BIOLOGICAL_FIGURES: List[Dict[str, Any]] = [
    _regional("A1", "Regional Project Location Map"),
    _site("A2", "Project Boundary and Parcel Map"),
    _fig(
        "A3",
        "Biological Resources Study Area and Assessment Buffer Map",
        [
            ("ring", 5, "5 mi Buffer"),
            ("ring", 3, "3 mi Buffer"),
            ("ring", 2, "2 mi Buffer"),
            ("ring", 1, "1 mi Buffer"),
            ("ring", 0.5, "0.5 mi Buffer"),
            ("ring", 0.25, "0.25 mi Buffer"),
            ("parcels", _LOD),
        ],
        [
            f"Data sources: Parcel boundaries – ReportAll parcel data ({{{{county}}}} County parcel records); {_IMAGERY}.",
            "For preliminary desktop screening, the entire project boundary is treated as the assumed limit of disturbance.",
        ],
        fit="rings",
    ),
    _boundary_only(
        "A4",
        "Indicative Development Footprint and Existing Infrastructure Layout",
        "Features digitized from aerial imagery; project boundary – ReportAll parcel data",
        context_m=MILE_M / 2,
    ),
    _boundary_only("B1", "Ecoregion and Physiographic Setting Map", "CEC/EPA Level III Ecoregions of North America", context_m=5 * MILE_M),
    _fig(
        "B2.1",
        "Soils and Geological Characteristics Map",
        [("epsa", "soilData", "Soil Map Units (SSURGO)"), ("boundary", _PB)],
        ["Data sources: USDA NRCS Web Soil Survey (SSURGO), {{county}} County, {{state_name}}."],
    ),
    _boundary_only("B2.2", "Geology and Landforms", "State geologic map (Texas: Geologic Atlas of Texas, USGS/TWDB)"),
    _fig("B3", "Surface Water and Hydrological Features Map", _HYDRO, [_HYDRO_SOURCE]),
    _fig(
        "B4",
        "Land Use and Land Cover Map",
        [("nlcd",), ("boundary_black", _PB)],
        [
            "Data sources: Land cover – USGS Annual National Land Cover Database (NLCD) 2025; "
            "project boundary – ReportAll parcel data.",
            "{{site_description}} Adjoining parcels are mainly {{adjoining_main_cover}}.",
        ],
        context_m=MILE_M,
    ),
    _fig(
        "B5",
        "Vegetation Communities and Ecological Systems Map",
        [("cdl",), ("boundary_black", _PB)],
        [f"Data sources: {_CDL_SOURCE}.", "{{map_crops}}"],
        context_m=MILE_M,
    ),
    _fig("C1.1", "Migratory Bird and Eagle Species Screening – Bald Eagle", [("state",), ("boundary", _PB)], [_EAGLE_NOTE, "Protected under the Bald and Golden Eagle Protection Act and the MBTA."], fit="state"),
    _fig("C1.2", "Migratory Bird and Eagle Species Screening – Golden Eagle", [("state",), ("boundary", _PB)], [_EAGLE_NOTE, "Protected under the Bald and Golden Eagle Protection Act and the MBTA."], fit="state"),
    _fig(
        "C2",
        "Conservation Lands and Protected Ecological Resources",
        [("epsa", "nced", "Conservation Easement and Protected Areas"), ("ring", 5, "5 mi buffer zone"), ("ring", 1, "1 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: USGS PAD-US (Fee, Easement, Designation); National Conservation Easement Database (NCED); {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "D1",
        "USGS 7.5-Minute Quadrangle Map(s)",
        [("epsa", "usgsTopo", "USGS Topographic Map"), ("boundary", _PB)],
        ["Data sources: USGS 7.5-minute topographic quadrangle (The National Map)."],
        context_m=MILE_M,
    ),
    _fig(
        "D2",
        "Current Aerial Imagery – Project Area",
        [("boundary", _PB)],
        ["Data sources: Google imagery; land cover – USGS NLCD (via ReportAll).", "{{site_description}}"],
        context_m=MILE_M / 2,
    ),
    *_years("D3", "Historical Aerial Imagery", [1985, 1995, 2005, 2015, 2020, 2024, 2026], "Historical aerial imagery"),
    _boundary_only("D4", "Habitat and Vegetation Distribution Map", "TPWD Ecological Mapping Systems of Texas (EMST)"),
    _fig(
        "D5",
        "National Wetlands Inventory (NWI) Map",
        [("epsa", "wetland", "NWI Wetlands"), ("boundary", _PB)],
        [
            f"Data sources: USFWS National Wetlands Inventory (NWI); {_IMAGERY}.",
            "NWI features are mapped from imagery and are not field-delineated.",
        ],
    ),
    _fig(
        "D6",
        "Surrounding Landscape and Habitat Connectivity",
        [("nlcd",), ("ring", 5, "5 mi buffer zone"), ("boundary_black", _PB)],
        [f"Data sources: USGS NLCD 2025; USGS NHD; USGS PAD-US; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "E1",
        "Designated Critical Habitat Screening Map",
        [("epsa", "criticalHabitat", "Critical Habitat"), ("ring", 5, "5 mi buffer zone"), ("boundary", _PB)],
        [f"Data sources: USFWS ECOS final and proposed critical habitat; {_IMAGERY}."],
        fit="rings",
    ),
    _fig(
        "E2",
        "Preliminary Biological Sensitivity Classification Map",
        [*_HYDRO[:2], ("ring", 1, "1-mile buffer"), ("boundary", _PB)],
        [
            f"Data sources: USFWS NWI; USGS NHD; USGS PAD-US; {_IMAGERY}.",
            "High-sensitivity areas include mapped riparian/floodplain habitats, wetlands, streams and ponds, with "
            "preliminary 50–100 ft screening buffers. These buffers are desktop-derived assumptions and do not "
            "represent regulatory setbacks.",
        ],
        fit="rings",
    ),
    _fig(
        "E3",
        "Biological Constraints and Environmental Sensitivity Map",
        [*_HYDRO[:2], ("epsa", "flood", "FEMA Flood Hazard Zones"), ("ring", 5, "5-mile buffer"), ("ring", 1, "1-mile buffer"), ("boundary", _PB)],
        [f"Data sources: USFWS NWI; USGS NHD; FEMA NFHL; USGS PAD-US; {_IMAGERY}."],
        fit="rings",
    ),
]

# ----------------------------------------------------------------------------- Phase I ESA (B4–H5)
# Maps and notes for the Phase I ESA figures after B3, following the CIR Project Vial deck
# (261026 Solargistix Phase I ESA Appendices). Titles come from catalogue.py; A1–B3 have
# their own presets in document.py. ("features", key, name, miles) loads EPSA point/line
# data (wells, pipelines …) within ``miles`` of the site.

_ASTM_RINGS = [
    ("ring", 3, "3 Mile Search Radius"),
    ("ring", 2, "2 Mile Search Radius"),
    ("ring", 1, "1 Mile Search Radius"),
    ("ring", 0.5, "0.5 Mile Search Radius"),
    ("ring", 0.25, "0.25 Mile Search Radius"),
]
_WELLS = ("features", "oilGasWells", "Oil and Gas Wells", 3)
_PIPELINES = ("features", "pipelines", "Pipelines", 3)
_TRANSMISSION = ("features", "transmissionLines", "Transmission Lines", 2)
_TOWERS = ("features", "asrTowers", "FAA Towers", 2)
_CANOPY = ("epsa", "treeCanopyCover", "Tree Canopy")
_NWI = ("epsa", "wetland", "NWI Wetlands")
_NHD = ("epsa", "waterBodies", "NHD Waterbodies")
_FLOOD = ("epsa", "flood", "FEMA Flood Hazard Zones")


def _p1(layers: List[tuple], notes: List[str], **view: Any) -> Dict[str, Any]:
    return {"layers": [*layers, ("boundary", _PB)], "notes": notes, **view}


def _p1_ring(miles: float, source: str, *extra: str) -> Dict[str, Any]:
    """A database search shown as its ASTM search distance (the records are added by the author)."""
    label = {0.25: "0.25", 0.5: "0.5"}.get(miles, f"{miles:g}")
    return _p1(
        [("ring", miles, f"{label} mi ASTM Search Distance")],
        [f"Data sources: {source}; {_IMAGERY}.", *extra],
        fit="rings",
    )


def _p1_history(year: int) -> Dict[str, Any]:
    """Imagery of the year (NAIP aerial, else Landsat); the note names the image shown."""
    return _p1(
        [("history", year)],
        ["Data sources: {{map_imagery}}, via Microsoft Planetary Computer; project boundary – ReportAll parcel data."],
        context_m=MILE_M,
    )


def _p1_topo(year: int) -> Dict[str, Any]:
    """The USGS topographic map of the year; the note names the sheet, edition and scale."""
    return _p1(
        [("topo", year)],
        ["Data sources: {{map_topo}}, USGS The National Map; project boundary – ReportAll parcel data."],
        context_m=MILE_M,
    )


def _p1_land_cover(year: int) -> Dict[str, Any]:
    """Annual NLCD land cover of the year; the note gives the class shares and the change since 1985."""
    return {
        "layers": [("nlcd_year", year), ("boundary_black", _PB)],
        "notes": [
            f"Data sources: USGS Annual NLCD Collection 1.1 land cover ({year}), via USDA Forest Service; "
            "project boundary – ReportAll parcel data.",
            "{{map_land_cover}}",
        ],
        # Framed on the site with 1 mile around it.
        "context_m": MILE_M,
    }


def _p1_image(source: str, *extra: str, context_m: float | None = None) -> Dict[str, Any]:
    """A figure made from an uploaded map (historic aerial, topo …): the boundary until then."""
    return _p1([], [f"Data sources: {source}.", *extra], context_m=context_m)



PHASE1_SPECS: Dict[str, Dict[str, Any]] = {
    # Crop types around the site; the note says what the site and nearby fields are mapped as.
    "B4": {
        "layers": [("cdl",), ("boundary_black", _PB)],
        "notes": [f"Data sources: {_CDL_SOURCE}.", "{{map_crops}}"],
        "context_m": MILE_M,
    },
    # Buildings grouped by use as labelled pins, road names, and a note saying where they lie.
    "B5": _p1(
        [("roads",), ("structures", "Visible Structures and Infrastructure", 0.5)],
        [
            "Data sources: Structures – FEMA USA Structures (ORNL); substations – HIFLD; road names – "
            f"Mapbox / OpenStreetMap; project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_structures}}",
        ],
        context_m=MILE_M / 2,
    ),
    # Search rings, pipelines, wells and EPA facilities, with a note on how far each lies.
    "B6": _p1(
        [
            *_ASTM_RINGS,
            ("features", "pipelines", "Pipelines", 3, "#C00000"),
            ("features", "oilGasWells", "O&G Wells", 3, "#FFFF00"),
            ("facilities", "Industrial Facility", 5),
        ],
        [
            "Data sources: {{map_og_sources}}; "
            f"industrial and commercial facilities – US EPA Envirofacts (TRI, ICIS-AIR, RCRAInfo); {_IMAGERY}.",
            "{{map_land_uses}}",
        ],
        fit="rings",
    ),
    # Imagery of each review year (the year in the figure's title).
    "C1": _p1_history(1985),
    "C2.1": _p1_history(1995),
    "C2.2": _p1_history(2005),
    "C2.3": _p1_history(2015),
    "C2.4": _p1_history(2020),
    "C3.1": _p1_history(2024),
    "C3.2": _p1_history(2026),
    # The USGS topographic map of each review year.
    "C4.1": _p1_topo(1985),
    "C4.2": _p1_topo(2010),
    "C4.3": _p1_topo(2016),
    "C4.4": _p1_topo(2019),
    "C4.5": _p1_topo(2022),
    # Annual NLCD land cover of each review year.
    **{f"C5.{i}": _p1_land_cover(year) for i, year in enumerate([1985, 1995, 2005, 2010, 2015, 2020, 2024], 1)},
    # Structures as labelled pins, wells, transmission lines and woodland over imagery, with a
    # note on what that could signal contamination lies within the site or at its edge.
    "C6": _p1(
        [
            ("woodland",),
            ("features", "transmissionLines", "Transmission Lines", 2, "#1F4FD8"),
            ("features", "oilGasWells", "Wells", 0.5, "#00C853"),
            ("structures", "Visible Structures", 0.25),
        ],
        [
            "Data sources: Structures – FEMA USA Structures (ORNL); substations and transmission lines – HIFLD; "
            "{{map_og_sources}}; tree canopy – USGS "
            f"Annual NLCD 2024 forest and woody wetland; {_IMAGERY}.",
            "{{map_site_review}}",
        ],
        context_m=MILE_M / 2,
    ),
    # Geologic units around the site; the notes name the unit the site lies on (D1) and its rocks (D2).
    "D1": _p1(
        [("geology",)],
        [
            "Data sources: {{map_geology_source}}, via USGS State Geologic Map Compilation; "
            f"project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_geology}}",
        ],
        context_m=3 * MILE_M,
    ),
    "D2": _p1(
        [("geology",)],
        [
            "Data sources: {{map_geology_source}}, via USGS State Geologic Map Compilation; "
            f"project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_geology_detail}}",
        ],
        context_m=MILE_M / 2,
    ),
    # Soil map units with streams; the note lists the units within the site and the largest.
    "D3": _p1(
        [("epsa", "soilData", "Soil Map Units (SSURGO)"), ("streams",)],
        [
            "Data sources: USDA NRCS Soil Survey Geographic Database (SSURGO), {{map_soil_survey}}, via Soil "
            f"Data Access; streams – USGS National Hydrography Dataset; {_IMAGERY}.",
            "{{map_soils}}",
        ],
    ),
    # Map units on the site coloured by hydric rating, with streams; the note says how much is hydric.
    "D4": _p1(
        [("hydric",), ("streams",)],
        [
            "Data sources: USDA NRCS Soil Survey Geographic Database (SSURGO) hydric rating by map unit, "
            f"{{{{map_soil_survey}}}}, via Soil Data Access; streams – USGS National Hydrography Dataset; {_IMAGERY}.",
            "{{map_hydric}}",
        ],
    ),
    # Slope classes inside the site from the 3DEP DEM; the note gives each class's share.
    "D5": _p1(
        [("slope",)],
        [
            "Data sources: USGS 3D Elevation Program (3DEP) digital elevation model, slope classes; "
            f"project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_slope}}",
        ],
    ),
    # Elevation profiles across the middle of the site, with the chart on the map and a note.
    **{
        fid: _p1(
            [("profile", direction)],
            [
                "Data sources: USGS 3D Elevation Program (3DEP) digital elevation model, profile sampled along the "
                f"line shown; project boundary – ReportAll parcel data; {_IMAGERY}.",
                "{{map_profile}}",
            ],
            context_m=MILE_M / 4,
        )
        for fid, direction in (("D6.1", "ns"), ("D6.2", "ew"))
    },
    # 3DEP's slope map with a note on the terrain and where the steep ground is.
    "D7": _p1(
        [("slope_map",)],
        [
            "Data sources: USGS 3D Elevation Program (3DEP) slope map; streams – USGS National Hydrography "
            f"Dataset; project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_terrain}}",
        ],
        context_m=MILE_M / 4,
    ),
    # Aquifers around the site; the note names those beneath it (major and minor, outcrop or subcrop).
    "D8": _p1(
        [("aquifers",)],
        [
            "Data sources: {{map_aquifer_source}}; project boundary – ReportAll parcel data; " + f"{_IMAGERY}.",
            "{{map_aquifers}}",
        ],
        context_m=5 * MILE_M,
    ),
    # Wells within 1 mi, labelled by well number; the note lists them with use, aquifer and depth.
    "D9": _p1(
        [("water_wells", 1)],
        [
            "Data sources: {{map_wells_source}}; project boundary – ReportAll parcel data; " + f"{_IMAGERY}.",
            "{{map_wells}}",
        ],
        context_m=MILE_M,
    ),
    # The USGS topographic base with NHD surface water on it; the note says where the streams run.
    "E1": _p1(
        [("epsa", "usgsTopo", "USGS Topographic Map"), ("hydrography",)],
        [
            "Data sources: USGS The National Map (USGS Topo base, 3DEP contours); USGS National Hydrography "
            "Dataset (NHD); project boundary – ReportAll parcel data.",
            "{{map_hydrography}}",
        ],
        context_m=MILE_M,
        basemap="none",
    ),
    # Wider view of the drainage: where the site drains and the ponds around it.
    "E2": _p1(
        [("epsa", "usgsTopo", "USGS Topographic Map"), ("hydrography",)],
        [
            "Data sources: USGS The National Map (USGS Topo base); USGS National Hydrography Dataset (NHD); "
            "USGS 3D Elevation Program (3DEP); project boundary – ReportAll parcel data.",
            "{{map_drainage}}",
        ],
        context_m=2 * MILE_M,
        basemap="none",
    ),
    # The site's HUC-12 filled, neighbours outlined and labelled; the note names HUC-12/10/8 (shares if it straddles).
    "E3": _p1(
        [("watershed", 1)],
        [
            "Data sources: {{map_watershed_source}}; project boundary – ReportAll parcel data; " + f"{_IMAGERY}.",
            "{{map_watershed}}",
        ],
        context_m=MILE_M,
    ),
    # NWI by wetland type; the note gives acres within the site by type with NWI codes.
    "E4": _p1(
        [("wetlands",)],
        [
            f"Data sources: USFWS National Wetlands Inventory (NWI); project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_wetlands}}",
        ],
        context_m=0.25 * MILE_M,
    ),
    # FEMA flood zones by zone; the note names the community, zone, stream, side and acres within the site.
    "E5": _p1(
        [("flood_zones",)],
        [
            f"Data sources: FEMA National Flood Hazard Layer (NFHL) flood hazard zones; US Census TIGERweb (community); {_IMAGERY}.",
            "{{map_flood}}",
        ],
        context_m=0.5 * MILE_M,
    ),
    # HUC-12, NHD flowlines and NWI riverine features together; the note says where the site drains.
    "E6": _p1(
        [("watershed", 1.5), ("hydrography",), ("wetlands", "riverine")],
        [
            "Data sources: USGS WBD (HUC-12) and National Hydrography Dataset (NHD) flowlines; USFWS NWI riverine "
            f"features; project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_constraints_water}}",
        ],
        context_m=MILE_M,
    ),
    # Appendix F databases: records within the ASTM distance as pins; the note names those within it, or the nearest.
    "F1": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "npl")],
        [
            "Data sources: {{map_npl_source}}; " + f"{_IMAGERY}.",
            "{{map_npl}}",
        ],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F2": _p1(
        [("ring", 0.5, "0.5 mi ASTM Search Distance"), ("regulatory", "sems")],
        [
            "Data sources: EPA Superfund Enterprise Management System (SEMS), via EPA Facility Registry Service; "
            f"{_IMAGERY}.",
            "{{map_sems}}",
        ],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F3": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "rcra")],
        ["Data sources: {{map_rcra_source}}; " + f"{_IMAGERY}.", "{{map_rcra}}"],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F4": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "rcra_large")],
        [
            "Data sources: {{map_rcra_large_source}}; " + f"{_IMAGERY}.",
            "{{map_rcra_large}}",
        ],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F5": _p1(
        [("ring", 0.5, "0.5 mi ASTM Search Distance"), ("regulatory", "tanks")],
        ["Data sources: {{map_tanks_source}}; " + f"{_IMAGERY}.", "{{map_tanks}}"],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F6": _p1(
        [("ring", 15, "15 mi Buffer Zone"), ("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "brownfields")],
        ["Data sources: {{map_brownfields_source}}; " + f"{_IMAGERY}.", "{{map_brownfields}}"],
        fit="rings",
    ),
    "F7": _p1(
        [("ring", 5, "5 mi Buffer Zone"), ("regulatory", "landfills")],
        ["Data sources: {{map_landfills_source}}; " + f"{_IMAGERY}.", "{{map_landfills}}"],
        fit="rings",
        context_m=MILE_M,
    ),
    "F8": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "tri")],
        [f"Data sources: EPA Toxics Release Inventory (TRI), via EPA Facility Registry Service; {_IMAGERY}.", "{{map_tri}}"],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    "F9": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "echo")],
        [
            "Data sources: EPA Enforcement and Compliance History Online (ECHO), active facilities and current "
            f"compliance status; {_IMAGERY}.",
            "{{map_echo}}",
        ],
        fit="rings",
        context_m=MILE_M / 2,
    ),
    # RRC wells within 2 mi coloured and labelled by type; the 1 mi ring as in the CIR figure.
    "F10": _p1(
        [("oil_gas_wells", 2), ("ring", 1, "1 mi Buffer")],
        ["Data sources: {{map_wells_og_source}}; " + f"{_IMAGERY}.", "{{map_wells_og}}"],
        fit="rings",
        context_m=0.6 * MILE_M,
    ),
    # The same wells grouped as the Texas Oil and Gas Viewer shows them; the note is on injection/disposal wells.
    "F11": _p1(
        [("oil_gas_wells", 2, "injection"), ("ring", 1, "1 mi Buffer")],
        [
            "Data sources: {{map_wells_og_source}} (injection, disposal, service and storage wells); " + f"{_IMAGERY}.",
            "Well locations are approximate. {{map_injection}}",
        ],
        fit="rings",
        context_m=0.6 * MILE_M,
    ),
    # The state's counties by EPA radon zone on white, the site as a green dot (as on the CIR
    # figure): no boundary or state outline, so the legend is the zones and the site.
    "F12": {
        "layers": [("radon",)],
        "notes": [
            "Data sources: US EPA Map of Radon Zones (county radon zones, EPA geodata service).",
            "{{map_radon}}",
        ],
        "fit": "layers",
        # A margin round the state so its edges are not cut off by the frame.
        "context_m": 40_000,
        "basemap": "none",
    },
    # Pipelines coloured by commodity; the note counts each pipeline once and gives its distance and side.
    "F13": _p1(
        [("pipelines", 2), ("ring", 2, "2 mi Buffer")],
        ["Data sources: {{map_pipelines_source}}; " + f"{_IMAGERY}.", "{{map_pipelines}}"],
        fit="rings",
        context_m=0.25 * MILE_M,
    ),
    "F14": _p1(
        [("ring", 1, "1 mi ASTM Search Distance"), ("regulatory", "facilities")],
        [
            "Data sources: Registered facilities – EPA Facility Registry Service (TRI reporters, air permits, RCRA "
            f"LQG and TSD facilities); {_IMAGERY}.",
            "{{map_facilities}}",
        ],
        fit="rings",
        context_m=4 * MILE_M,
    ),
    # USFWS critical habitat around the site; the note names species and distance, or says none within 25 mi.
    "G1": _p1(
        [("critical_habitat", 5)],
        [
            "Data sources: USFWS designated critical habitat (final and proposed), USFWS Ecological Services; "
            "project boundary – ReportAll parcel data; base map – Mapbox.",
            "{{map_critical_habitat}}",
        ],
        context_m=5 * MILE_M,
        basemap="light",
    ),
    # EPA Level III ecoregions; the note names the site's Level III (CEC code) and Level IV ecoregion.
    "G2": _p1(
        [("ecoregions",)],
        [
            "Data sources: US EPA Level III and IV Ecoregions (CEC North American Level III codes); "
            f"project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_ecoregion}}",
        ],
        context_m=10 * MILE_M,
    ),
    # Federally listed and proposed species for the site (USFWS IPaC), with their USFWS ranges.
    "G3": _p1(
        [("species_ranges",)],
        [
            "Data sources: {{map_species_source}}; project boundary – ReportAll parcel data; base map – Mapbox.",
            "{{map_species}}",
        ],
        context_m=5 * MILE_M,
        basemap="light",
    ),
    # NCED easements and PAD-US protected areas within 1 mi.
    "G4": _p1(
        [("conservation", 1), ("ring", 1, "1 mi Buffer")],
        [
            "Data sources: National Conservation Easement Database (NCED); USGS Protected Areas Database of the "
            "United States (PAD-US 4.1); project boundary – ReportAll parcel data; base map – Mapbox.",
            "{{map_conservation}}",
        ],
        fit="rings",
        basemap="outdoors",
    ),
    # NRHP properties, THC markers and historic sites within 1 mi; the note names the nearest if none.
    "G5": _p1(
        [("historic", 1), ("ring", 1, "1 mi Buffer")],
        [
            "Data sources: {{map_historic_source}}; project boundary – ReportAll parcel data; " + f"{_IMAGERY}.",
            "{{map_historic}}",
        ],
        fit="rings",
        # Room past the 1 mi ring, so a record just beyond it (often the nearest) is on the map.
        context_m=MILE_M / 2,
    ),
    # On-site concerns: NWI wetlands and NLCD tree canopy with acres, the streams they follow, transmission lines.
    "H1": _p1(
        [
            ("woodland",),
            ("wetlands",),
            ("features", "transmissionLines", "Transmission Lines", 2, "#1F4FD8"),
            ("roads",),
        ],
        [
            "Data sources: USFWS National Wetlands Inventory (NWI); tree canopy – USGS Annual NLCD 2024 forest and "
            "woody wetland classes, via USDA Forest Service; streams – USGS National Hydrography Dataset (NHD); "
            f"transmission lines – HIFLD; road names – Mapbox / OpenStreetMap; {_IMAGERY}.",
            "{{map_onsite}}",
        ],
        context_m=MILE_M / 4,
    ),
    # Off-site concerns: nearest pipeline, O&G well records, the nearest industrial facilities and FAA towers.
    "H2": _p1(
        [
            ("ring", 5, "5 Mile Search Radius"),
            *_ASTM_RINGS,
            ("pipelines", 2),
            ("oil_gas_wells", 2),
            ("regulatory", "facilities", 5),
            _TOWERS,
        ],
        [
            "Data sources: {{map_pipelines_source}}; O&G wells – {{map_wells_og_source}}; registered industrial "
            "facilities – EPA Facility Registry Service; FAA antenna structures – FCC/FAA ASR; " + f"{_IMAGERY}.",
            "{{map_offsite}}",
        ],
        fit="rings",
    ),
    # Regulated facilities within 1 mi (RCRA TSD/LQG/transporters, ECHO, FRS industrial) and other nearby sources.
    "H3": _p1(
        [
            ("ring", 1, "1 mi ASTM Search Distance"),
            ("regulatory", "rcra_large", 1),
            ("regulatory", "echo", 1),
            ("regulatory", "facilities", 1),
            ("pipelines", 1),
            ("oil_gas_wells", 2),
            _TOWERS,
        ],
        [
            "Data sources: {{map_rcra_large_source}}; EPA ECHO; EPA FRS registered facilities; "
            "{{map_pipelines_source}}; O&G wells – {{map_wells_og_source}}; FAA antenna structures – FCC/FAA ASR; "
            + f"{_IMAGERY}.",
            "{{map_contaminants}}",
        ],
        fit="rings",
        context_m=0.75 * MILE_M,
    ),
    # Inferred flow (3DEP edge heights, NHD), vapor-screening rings and each source screened Low / Low–Moderate / Moderate.
    "H4": _p1(
        # Rings last, so they head the legend (it lists the top layer first and holds 16 rows).
        [
            ("flood_zones",),
            ("wetlands",),
            ("hydrography",),
            ("water_wells", 1),
            ("pipelines", 1),
            ("oil_gas_wells", 2),
            ("regulatory", "rcra_large", 1),
            ("ring", 1, "1 mi ASTM Search Ring"),
            ("ring", 1 / 3, "Vapor Screening (1/3 mi)"),
            ("ring", 0.1, "Vapor Screening (1/10 mi)"),
        ],
        [
            "Data sources: USGS NHD and 3DEP (flow direction inferred from ground heights); USFWS NWI; FEMA NFHL; "
            "{{map_wells_source}}; {{map_pipelines_source}}; O&G wells – {{map_wells_og_source}}; "
            "{{map_rcra_large_source}}; " + f"{_IMAGERY}.",
            "{{map_migration}}",
            "Screening (inferred): a source on the site screens Moderate; within 0.1 mi and not down-gradient, or "
            "within 1/3 mi and up-gradient, Low–Moderate; otherwise Low.",
        ],
        fit="rings",
        context_m=0.25 * MILE_M,
    ),
    # Combined layout constraints with acres: stream corridor, FEMA zone, NWI, tree canopy, adjoining pipeline.
    "H5": _p1(
        [
            ("flood_zones",),
            ("woodland",),
            ("wetlands",),
            ("pipelines", 1),
            ("features", "transmissionLines", "Transmission Lines", 2, "#1F4FD8"),
            ("oil_gas_wells", 2),
            _TOWERS,
            ("roads",),
        ],
        [
            "Data sources: FEMA NFHL; USFWS NWI; tree canopy – USGS Annual NLCD 2024 forest and woody wetland classes, "
            "via USDA Forest Service; streams – USGS NHD; {{map_pipelines_source}}; O&G wells – {{map_wells_og_source}}; "
            f"transmission lines – HIFLD; FAA antenna structures – FCC/FAA ASR; road names – Mapbox / OpenStreetMap; {_IMAGERY}.",
            "{{map_constraints}}",
        ],
        context_m=MILE_M / 2,
    ),
}


# ----------------------------------------------------------------------------- Wetland Delineation
# Follows the CIR Project Cosper deck (261012 Solargistix Desktop Wetland Delineation): same
# appendices, figure numbers and titles. Maps reuse the Phase I ESA recipes where the figure is
# the same kind of map; the soil property maps (D2–D10) class the site's SSURGO map units.

# Layer names of the ("soil_property", key) recipes; keys match soilProperties.ts.
SOIL_PROPERTY_NAMES: Dict[str, str] = {
    "mapunit": "Soil Map Units on the Site",
    "corrosivity": "Corrosion of Steel",
    "ph": "Soil pH",
    "hydgrp": "Hydrologic Soil Group",
    "kfactor": "K-Factor (Erodibility)",
    "flooding": "Flooding Frequency",
    "watertable": "Depth to Water Table",
    "bedrock": "Depth to Bedrock",
    "farmland": "Farmland Classification",
}

WETLAND_SECTIONS: Dict[str, str] = {
    "A": "Appendix A – Project Location, Boundary & Assessment Area",
    "B": "Appendix B – Existing Site & Environmental Setting",
    "C": "Appendix C – Topography, Terrain & Drainage Setting",
    "D": "Appendix D – Soil & Hydric Soil Characteristics",
    "E": "Appendix E – Surface Water, Hydrography & Floodplain",
    "F": "Appendix F – Wetland Mapping & Desktop Screening",
    "G": "Appendix G – Development Constraints & Project Interaction",
    "H": "Appendix H – Ecological, Conservation & Protected Resources",
    "I": "Appendix I – USFWS IPaC Documentation",
}


def _wd(fid: str, title: str, spec: Dict[str, Any]) -> Dict[str, Any]:
    """A wetland figure from a map recipe (often a Phase I ESA one)."""
    return {"id": fid, "title": title, **spec}


def _soil_property(key: str, field: str) -> Dict[str, Any]:
    """Site map units classed by one SSURGO property; the note gives each class's share."""
    return _p1(
        [("soil_property", key)],
        [
            f"Data sources: USDA NRCS Soil Survey Geographic Database (SSURGO) {field}, {{{{map_soil_survey}}}}, "
            f"via Soil Data Access; project boundary – ReportAll parcel data; {_IMAGERY}.",
            f"{{{{map_soil_{key}}}}}",
        ],
    )


WETLAND_FIGURES: List[Dict[str, Any]] = [
    _fig(
        "A1",
        "Regional Project Location",
        [("county",), ("boundary", "Project Boundary"), ("location",)],
        [
            "Data sources: County boundary – U.S. Census Bureau; project boundary – ReportAll parcel data; "
            f"{_IMAGERY}.",
            "The project site is near {{place}}, {{county}} County, {{state_name}}. " + _DISCLAIMER,
        ],
        fit="county",
        basemap="google-hybrid",
    ),
    _fig(
        "A2",
        "Project Boundary and Parcel Context",
        [("parcels", "Project Parcels"), ("boundary", "Project Boundary")],
        [
            f"Data sources: Parcels – ReportAll parcel data (county appraisal records); {_IMAGERY}.",
            "Parcel ID(s): {{parcel_ids}}. Owner(s) of record: {{parcel_owners}}. Total {{site_acres}} acres. "
            "The project boundary is the desktop assessment area.",
        ],
    ),
    _fig(
        "B1",
        "Existing Land Cover",
        [("site_nlcd",), ("boundary_black", "Project Boundary")],
        [
            "Data sources: Land cover – USGS Annual National Land Cover Database (NLCD) 2025, clipped to the "
            f"project boundary; project boundary – ReportAll parcel data; {_IMAGERY}.",
            "{{map_site_land_cover}}",
        ],
    ),
    _wd("B2", "Ecoregion", PHASE1_SPECS["G2"]),
    _wd(
        "C1",
        "Digital Elevation / Topographic Map",
        _p1(
            [("hillshade_tinted",)],
            [
                "Data sources: USGS 3D Elevation Program (3DEP) hillshade, tinted by elevation; project boundary – "
                f"ReportAll parcel data; {_IMAGERY}.",
                "{{map_terrain}}",
            ],
            context_m=MILE_M / 4,
        ),
    ),
    _wd(
        "C2",
        "Contour Map",
        _p1(
            [("epsa", "contours", "Contours (USGS 3DEP)")],
            [f"Data sources: USGS 3D Elevation Program (3DEP) contours; project boundary – ReportAll parcel data; {_IMAGERY}."],
            context_m=MILE_M / 4,
        ),
    ),
    _wd("C3", "Slope Map", PHASE1_SPECS["D5"]),
    _wd("C4", "North-South Elevation Profile", PHASE1_SPECS["D6.1"]),
    _wd("C5", "West-East Elevation Profile", PHASE1_SPECS["D6.2"]),
    *[
        _wd(f"C6.{i}", f"Historic Topography - {year}", _p1_topo(year))
        for i, year in enumerate([2010, 2013, 2016, 2019, 2022], 1)
    ],
    _wd(
        "D1",
        "NRCS Soil Analysis Map",
        _p1(
            [("epsa", "soilData", "Soil Map Units (SSURGO)"), ("soil_property", "mapunit")],
            [
                "Data sources: USDA NRCS Soil Survey Geographic Database (SSURGO), {{map_soil_survey}}, via Soil "
                f"Data Access; project boundary – ReportAll parcel data; {_IMAGERY}.",
                "{{map_soils}}",
            ],
        ),
    ),
    _wd("D2", "Soil Corrosivity", _soil_property("corrosivity", "corrosion of steel (dominant component)")),
    _wd("D3", "pH Analysis Map", _soil_property("ph", "surface-layer pH, 1:1 water (dominant component)")),
    _wd("D4", "Hydric Analysis Map", PHASE1_SPECS["D4"]),
    _wd("D5", "Soil Hydrologic Group Map", _soil_property("hydgrp", "hydrologic soil group (dominant condition)")),
    _wd("D6", "K-Factor Analysis Map", _soil_property("kfactor", "surface-layer K-factor (dominant component)")),
    _wd("D7", "Flooding Frequency Map", _soil_property("flooding", "flooding frequency (dominant condition)")),
    _wd("D8", "Depth to Water Table Map", _soil_property("watertable", "depth to water table, annual minimum")),
    _wd("D9", "Depth to Bedrock Map", _soil_property("bedrock", "depth to bedrock, minimum")),
    _wd("D10", "Farmland Classification Map", _soil_property("farmland", "farmland classification")),
    _wd("E1", "Watersheds Map", PHASE1_SPECS["E3"]),
    _wd(
        "E2",
        "Hydrologic Features within the Assessment Area",
        _p1(
            [("hydrography",)],
            [
                "Data sources: USGS National Hydrography Dataset (NHD) flowlines and waterbodies; project boundary – "
                f"ReportAll parcel data; {_IMAGERY}.",
                "{{map_hydrography}}",
            ],
            context_m=MILE_M / 4,
        ),
    ),
    _wd("E3", "FEMA Flood Hazard Areas", PHASE1_SPECS["E5"]),
    _wd("F1", "USFWS National Wetlands Inventory", PHASE1_SPECS["E4"]),
    _wd("G1", "Combined Environmental Constraints", PHASE1_SPECS["H5"]),
    _wd("H1", "USFWS Critical Habitat IPaC Screening", PHASE1_SPECS["G1"]),
    _wd(
        "H2",
        "Conservation / Protected Areas",
        # Within 2 mi; only when nothing is there is the search widened to 10 mi (the note says so
        # and the map takes in the nearest area found).
        _p1(
            [("conservation", 2, 10), ("ring", 2, "2 mi Buffer")],
            [
                "Data sources: National Conservation Easement Database (NCED); USGS Protected Areas Database of the "
                "United States (PAD-US 4.1); project boundary – ReportAll parcel data; base map – Mapbox.",
                "{{map_conservation}}",
            ],
            fit="rings",
            context_m=10 * MILE_M,
            basemap="outdoors",
        ),
    ),
    _wd("I1", "USFWS IPaC Official Species List", PHASE1_SPECS["G3"]),
]


CATALOGUES: Dict[str, Dict[str, Any]] = {
    "biological": {"sections": BIOLOGICAL_SECTIONS, "figures": BIOLOGICAL_FIGURES},
    "cultural": {"sections": CULTURAL_SECTIONS, "figures": CULTURAL_FIGURES},
    "wetland": {"sections": WETLAND_SECTIONS, "figures": WETLAND_FIGURES},
}

__all__ = ["CATALOGUES", "CDL_YEAR", "MILE_M", "PHASE1_SPECS", "REPORT_TYPES", "ReportType", "SOIL_PROPERTY_NAMES"]
