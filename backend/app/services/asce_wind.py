"""ASCE 7-22 basic wind speed by Risk Category.

ASCE 7-22 publishes one basic wind speed map per Risk Category (3-second gust
at 33 ft, Exposure C). EPSA serves them as one 4-band GeoServer coverage
(band n = Risk Category n), built by
backend/scripts/geoserver/build_asce722_wind_stack.py and styled per band by
backend/scripts/geoserver/asce722_wind_rc_{i,ii,iii,iv}.sld.

Risk Category per project technology:
  - Solar PV: II. The 2024 IBC assigns ground-mounted PV (other than systems
    serving only R-3 buildings) to Risk Category II.
  - BESS: II. Not named in ASCE 7 Table 1.5-1, so it falls under "all other
    structures"; the AHJ may require more (e.g. 2024 IBC puts power-generating
    stations with units >= 75 MWac in Risk Category III).
  - Data center: IV. Owner/industry practice (ANSI/BICSI 002 points data
    centers to Risk Category III-IV); ASCE 7 does not name data centers.
A hybrid project is governed by the highest category among its technologies.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

WIND_SPEED_LAYER = "epsa:ASCE722_Wind_RC_I_IV_Vmph"


@dataclass(frozen=True)
class RiskCategory:
    key: str  # "I" .. "IV"
    band: int  # 1-based band in WIND_SPEED_LAYER
    mri_years: int
    style: str  # GeoServer style for this band
    min_mph: float  # value range of the band (for the legend)
    max_mph: float


RISK_CATEGORIES: dict[str, RiskCategory] = {
    "I": RiskCategory("I", 1, 300, "asce722_wind_rc_i", 85.9, 252.6),
    "II": RiskCategory("II", 2, 700, "asce722_wind_rc_ii", 91.1, 274.6),
    "III": RiskCategory("III", 3, 1700, "asce722_wind_rc_iii", 97.9, 295.3),
    "IV": RiskCategory("IV", 4, 3000, "asce722_wind_rc_iv", 102.1, 313.4),
}
_ORDER = ["I", "II", "III", "IV"]

PROJECT_TYPE_RISK_CATEGORY = {"solar": "II", "bess": "II", "datacenter": "IV"}
# Why each technology falls in its Risk Category (report text; see the module docstring).
RISK_CATEGORY_REASONS = {
    "solar": ("Solar PV falls under Risk Category II because the 2024 International Building Code (IBC) assigns "
              "ground-mounted PV systems to it, as structures whose failure presents a normal hazard to human life."),
    "bess": ("The BESS falls under Risk Category II because ASCE 7 Table 1.5-1 does not name battery storage, so it "
             "is classed with all other structures; the Authority Having Jurisdiction may require more, as the 2024 "
             "IBC places power-generating stations of 75 MWac or more in Risk Category III."),
    "datacenter": ("The data center falls under Risk Category IV because, although ASCE 7 does not name data "
                   "centers, owner and industry practice (ANSI/BICSI 002) treats them as essential facilities whose "
                   "continuous operation must be maintained."),
}
TECHNOLOGY_LABELS = {"solar": "Solar PV", "bess": "BESS", "datacenter": "Data Center"}

# Shared class breaks for every band, matching the SLDs: (upper bound mph, color, label).
WIND_SPEED_CLASSES: list[tuple[float, str, str]] = [
    (90, "#FFFFE5", "< 90 mph"),
    (95, "#FFFFCC", "90 – 95 mph"),
    (100, "#FFF5B3", "95 – 100 mph"),
    (105, "#FFEA9B", "100 – 105 mph"),
    (110, "#FEDF83", "105 – 110 mph"),
    (115, "#FECF6C", "110 – 115 mph"),
    (120, "#FEB954", "115 – 120 mph"),
    (125, "#FEA446", "120 – 125 mph"),
    (130, "#FD8F3D", "125 – 130 mph"),
    (140, "#FC6E33", "130 – 140 mph"),
    (145, "#FA4B29", "140 – 145 mph"),
    (150, "#EC2E21", "145 – 150 mph"),
    (160, "#DC151E", "150 – 160 mph"),
    (170, "#C60624", "160 – 170 mph"),
    (175, "#AA0026", "170 – 175 mph"),
    (180, "#880026", "175 – 180 mph"),
    (200, "#6A001F", "180 – 200 mph"),
    (250, "#4D0017", "200 – 250 mph"),
    (400, "#33000F", "> 250 mph"),
]


def risk_category_for(project_type: str) -> str:
    return PROJECT_TYPE_RISK_CATEGORY.get(project_type, "II")


def governing_risk_category(project_types: Iterable[str]) -> str:
    """Highest Risk Category among the project's technologies."""
    categories = [risk_category_for(t) for t in project_types] or ["II"]
    return max(categories, key=_ORDER.index)


def legend_items(category: str) -> list[dict[str, str]]:
    """Legend classes that occur in the given Risk Category's band."""
    rc = RISK_CATEGORIES[category]
    items = []
    lower = 0.0
    for upper, color, label in WIND_SPEED_CLASSES:
        if upper > rc.min_mph and lower < rc.max_mph:
            items.append({"color": color, "label": label})
        lower = upper
    return items


# ---------------------------------------------------------------------------
# Special wind regions, hurricane-prone boundary and RC II contours
# (table us_f_wind_hurricane_special_region, one source per `source_layer`:
# special_wind_region polygons, the hurricane-prone boundary as a line, and
# RC II contour lines with contour = m/s, contour_2 = mph).
# ---------------------------------------------------------------------------

# source_layer -> (color, legend label). Colors are distinct from the speed ramp.
SPECIAL_REGION_SOURCES: dict[str, tuple[str, str]] = {
    "special_wind_region": ("#7E57C2", "Special Wind Region (ASCE 7)"),
    "hurricane_prone_region": ("#00838F", "Hurricane-Prone Region Boundary (ASCE 7-16)"),
    "wind_contour_vmph": ("#263238", "Basic Wind Speed Contour (RC II, mph)"),
}
# RC II contours are drawn only on the RC II map; other categories have their own speeds.
CONTOUR_CATEGORY = "II"
HURRICANE_PRONE_RC_II_MPH = 115.0  # ASCE 7-22 26.2: Atlantic/Gulf coasts where RC II V > 115 mph


def is_hurricane_prone(latitude: float, longitude: float, rc_ii_speed_mph: float | None) -> bool:
    """ASCE 7-22 26.2 hurricane-prone regions: the U.S. Atlantic and Gulf coasts where the RC II basic
    wind speed exceeds 115 mph, and Hawaii. Alaska's high coastal speeds are not hurricane-prone."""
    if rc_ii_speed_mph is None or rc_ii_speed_mph <= HURRICANE_PRONE_RC_II_MPH:
        return False
    in_hawaii = longitude < -150 and latitude < 30
    in_alaska = latitude > 51 and longitude < -129
    return in_hawaii or (not in_alaska and longitude > -100)


def special_wind_region_at(conn, table: str, latitude: float, longitude: float) -> bool:
    """True when the point falls inside an ASCE 7 special wind region polygon."""
    from sqlalchemy import text

    from app.services.section_data_source_resolver import assert_safe_qualified_table

    table = assert_safe_qualified_table(table)
    return bool(conn.execute(text(
        f"SELECT EXISTS (SELECT 1 FROM {table} WHERE source_layer = 'special_wind_region' "
        "AND ST_Intersects(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)))"
    ), {"lat": latitude, "lng": longitude}).scalar())


def special_region_features(conn, table: str, bounds: list[list[float]], category: str) -> list[dict]:
    """Simplified special-region, hurricane-boundary and (RC II only) contour features for a map view."""
    from sqlalchemy import text

    from app.services.section_data_source_resolver import assert_safe_qualified_table

    table = assert_safe_qualified_table(table)
    (west, south), (east, north) = bounds
    sources = [s for s in SPECIAL_REGION_SOURCES if s != "wind_contour_vmph" or category == CONTOUR_CATEGORY]
    tolerance = max(east - west, north - south) / 2000.0  # ~1 px at a 2,000 px national view
    rows = conn.execute(text(
        f"""
        SELECT source_layer, contour_2,
               ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, :tol), 5)::json AS geometry
        FROM {table}
        WHERE source_layer = ANY(:sources)
          AND geom && ST_MakeEnvelope(:west, :south, :east, :north, 4326)
        """
    ), {"tol": tolerance, "sources": sources, "west": west, "south": south, "east": east, "north": north})
    features = []
    for source, contour_mph, geometry in rows:
        if geometry is None:
            continue
        features.append({
            "type": "Feature",
            "geometry": geometry,
            "properties": {
                "source": source,
                "label": f"{contour_mph} mph" if source == "wind_contour_vmph" and contour_mph else "",
            },
        })
    return features
