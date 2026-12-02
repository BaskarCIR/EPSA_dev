"""Flood Hazard Zones styling follows backend/scripts/geoserver/floodland.sld (issue #192)."""

import re
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from app.services import screenshot_section_config as ssc
from app.services.flood_zone_style import (
    FLOOD_ZONE_FILL_OPACITY,
    REPORT_LEGEND_ITEMS,
    flood_zone_report_color,
)

REPO = Path(__file__).resolve().parents[4]
SLD = REPO / "backend" / "scripts" / "geoserver" / "floodland.sld"
FRONTEND_STYLES = REPO / "frontend" / "src" / "constants" / "floodZoneStyles.ts"
NS = {"sld": "http://www.opengis.net/sld", "ogc": "http://www.opengis.net/ogc"}


def _sld_rules():
    """(title, fill, fill-opacity, [(fld_zone, zone_subty), ...]) per SLD rule.

    A NULL fld_zone is returned as None; zone_subty is None when the rule ignores it.
    """
    rules = []
    for rule in ET.parse(SLD).getroot().iter(f"{{{NS['sld']}}}Rule"):
        fill = rule.find(".//sld:PolygonSymbolizer//sld:CssParameter[@name='fill']", NS).text
        opacity = float(rule.find(".//sld:PolygonSymbolizer//sld:CssParameter[@name='fill-opacity']", NS).text)
        flt = rule.find("ogc:Filter", NS)
        zones, subty = [], None
        for cmp in flt.iter(f"{{{NS['ogc']}}}PropertyIsEqualTo"):
            prop = cmp.find("ogc:PropertyName", NS).text
            value = cmp.find("ogc:Literal", NS).text
            if prop == "fld_zone":
                zones.append(value)
            elif prop == "zone_subty":
                subty = value
        if flt.find(".//ogc:PropertyIsNull", NS) is not None:
            zones.append(None)
        rules.append((rule.find("sld:Title", NS).text, fill, opacity, [(z, subty) for z in zones]))
    return rules


SLD_RULES = _sld_rules()
SLD_CASES = [(z, s, fill) for _, fill, _, cases in SLD_RULES for z, s in cases]


def test_sld_has_the_eight_rules():
    assert len(SLD_RULES) == 8
    assert {opacity for _, _, opacity, _ in SLD_RULES} == {FLOOD_ZONE_FILL_OPACITY}


@pytest.mark.parametrize("fld_zone,zone_subty,fill", SLD_CASES)
def test_report_color_matches_sld_rule(fld_zone, zone_subty, fill):
    assert flood_zone_report_color(fld_zone, zone_subty) == fill


@pytest.mark.parametrize("fld_zone", ["AR", "AR/AE", "", " ae "])
def test_excluded_zones_without_an_sld_rule_take_the_1pct_color(fld_zone):
    assert flood_zone_report_color(fld_zone) == "#99CCFF"


def test_report_legend_uses_sld_colors():
    sld_fills = {fill for _, fill, _, _ in SLD_RULES}
    assert {item["color"] for item in REPORT_LEGEND_ITEMS} <= sld_fills
    assert ssc.get_legend_for_section("environmental_due_diligence", "fema")["items"] == REPORT_LEGEND_ITEMS


def test_frontend_copy_matches_sld_and_backend():
    """frontend/src/constants/floodZoneStyles.ts holds one entry per SLD rule, same colours."""
    source = FRONTEND_STYLES.read_text(encoding="utf-8")
    block = source[source.index("FLOOD_ZONE_STYLES = {"):source.index("} satisfies")]
    entries = re.findall(r"label: '([^']+)', color: '(#[0-9A-Fa-f]{6})'", block)
    assert [color for _, color in entries] == [fill for _, fill, _, _ in SLD_RULES]
    assert f"FLOOD_ZONE_FILL_OPACITY = {FLOOD_ZONE_FILL_OPACITY}" in source
    frontend_labels = dict((color, label) for label, color in entries)
    for item in REPORT_LEGEND_ITEMS:
        assert frontend_labels[item["color"]] == item["label"]


def test_fema_screenshot_colors_each_zone_by_sld_rule():
    square = {"type": "Polygon", "coordinates": [[[-100.41, 31.39], [-100.39, 31.39], [-100.39, 31.41], [-100.41, 31.41], [-100.41, 31.39]]]}
    aoi = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": square}]}
    zones = ["AE", "A99", "OPEN WATER", "AR"]
    features = [
        {"type": "Feature", "geometry": square, "properties": {"constraintType": "floodlands", "fld_zone": z, "fillColor": "#87CEEB"}}
        for z in zones
    ]
    data = {"fema_analysis": {"features": features}}

    config = ssc.build_map_config("environmental_due_diligence", "fema", aoi, {"data": data}, "t", "s")

    fema = next(l for l in config["layers"] if l["paint"].get("fill-color") == ["get", "fillColor"])
    colors = [f["properties"]["fillColor"] for f in fema["data"]["features"]]
    assert colors == ["#99CCFF", "#A0A7AC", "#268094", "#99CCFF"]
    assert fema["paint"]["fill-opacity"] == FLOOD_ZONE_FILL_OPACITY
    assert config["legend"]["items"] == REPORT_LEGEND_ITEMS
