"""Flood Hazard Zones (``epsa:floodland``) colours for the report's FEMA figure.

One entry per rule of ``backend/scripts/geoserver/floodland.sld``; the frontend copy is
``frontend/src/constants/floodZoneStyles.ts``. Keep all three in step.
"""

from typing import Dict, List, Optional

FLOOD_ZONE_FILL_OPACITY = 0.6

ONE_PCT = {"label": "1% Annual Chance Flood (A, AO, AE, AH, V, VE)", "color": "#99CCFF"}
A99 = {"label": "Area with Reduced Risk (A99)", "color": "#A0A7AC"}
UNDETERMINED = {"label": "Undetermined Area (D)", "color": "#FFFFCC"}
NOT_INCLUDED_OR_OPEN_WATER = {"label": "Area Not Included or Open Water", "color": "#268094"}

X_SUBTYPES: Dict[str, Dict[str, str]] = {
    "0.2 PCT ANNUAL CHANCE FLOOD HAZARD": {"label": "0.2% Annual Chance Flood Hazard", "color": "#FDBA74"},
    "AREA OF MINIMAL FLOOD HAZARD": {"label": "Area of Minimal Flood Hazard", "color": "#A8DDB5"},
    "AREA WITH REDUCED FLOOD RISK DUE TO LEVEE": {"label": "Area with Reduced Flood Risk due to Levee", "color": "#FFD9B2"},
    "AREA WITH RISK DUE TO LEVEE": {"label": "Area with Risk due to Levee", "color": "#FBF7D5"},
}

ONE_PCT_ZONES = {"A", "AO", "AE", "AH", "V", "VE"}

# The FEMA figure draws the constraint map's flood features, which hold only zones
# excluded from buildable area (X and D are buildable and never clipped).
REPORT_LEGEND_ITEMS: List[Dict[str, str]] = [ONE_PCT, A99, NOT_INCLUDED_OR_OPEN_WATER]


def flood_zone_report_color(fld_zone: Optional[str], zone_subty: Optional[str] = None) -> str:
    """Fill colour of a flood feature in the report figure, by its SLD rule.

    Excluded zones the SLD leaves unstyled (AR, AR/AE, ...) are still special flood
    hazard areas, so they take the 1% colour rather than disappearing from the figure.
    """
    if fld_zone is None:
        return NOT_INCLUDED_OR_OPEN_WATER["color"]
    zone = fld_zone.strip().upper()
    if zone == "X":
        return X_SUBTYPES.get((zone_subty or "").strip().upper(), ONE_PCT)["color"]
    if zone in ONE_PCT_ZONES:
        return ONE_PCT["color"]
    if zone == "A99":
        return A99["color"]
    if zone == "D":
        return UNDETERMINED["color"]
    if zone in ("OPEN WATER", "AREA NOT INCLUDED"):
        return NOT_INCLUDED_OR_OPEN_WATER["color"]
    return ONE_PCT["color"]
