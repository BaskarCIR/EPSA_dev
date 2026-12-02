"""ASCE 7-22 wind zone: site wind speed lookup, map screenshot config, capture gating."""

from unittest.mock import MagicMock, patch

import pytest

from app.api.v1.endpoints import weather
from app.services.asce_wind import RISK_CATEGORIES, WIND_SPEED_LAYER, governing_risk_category, legend_items
from app.services import screenshot_section_config as ssc
from app.services.screenshot_capture_service import (
    TABBED_SCREENSHOT_KEYS,
    _capture_wind_zone_tab,
    _targets_for_section,
)

AOI = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[[-75.83, 38.67], [-75.81, 38.67], [-75.81, 38.69], [-75.83, 38.69], [-75.83, 38.67]]],
            },
            "properties": {},
        }
    ],
}


@pytest.fixture(autouse=True)
def _no_live_region_query():
    """Map-config tests never reach the database for the special-region layers."""
    with patch.object(ssc, "special_region_features", return_value=[]), patch("app.core.database.SessionLocal"):
        yield


def _response(json_body=None, content=b"", content_type="application/json"):
    resp = MagicMock()
    resp.json.return_value = json_body
    resp.content = content
    resp.headers = {"content-type": content_type}
    resp.raise_for_status.return_value = None
    return resp


BEE_GARY = {"BAND_1": 108.7, "BAND_2": 115.5, "BAND_3": 126.2, "BAND_4": 129.1}  # sampled from the 4-band raster


def test_query_wind_speeds_reads_every_band_in_order():
    body = {"features": [{"properties": BEE_GARY}]}
    with patch.object(weather.geoserver_service, "get_sync", return_value=_response(body)) as get:
        speeds = weather.query_wind_speeds_mph(38.68, -75.82)
    assert speeds == {"I": 108.7, "II": 115.5, "III": 126.2, "IV": 129.1}
    params = get.call_args.args[2]
    assert params["QUERY_LAYERS"] == WIND_SPEED_LAYER
    assert params["REQUEST"] == "GetFeatureInfo"


def test_query_wind_speeds_treats_nodata_as_missing():
    body = {"features": [{"properties": {"BAND_1": 0.0, "BAND_2": 0.0, "BAND_3": 0.0, "BAND_4": 0.0}}]}
    with patch.object(weather.geoserver_service, "get_sync", return_value=_response(body)):
        assert weather.query_wind_speeds_mph(10.0, 10.0) == {}


def _speeds():
    return {"I": 108.7, "II": 115.5, "III": 126.2, "IV": 129.1}


def test_solar_and_bess_use_risk_category_ii():
    with patch.object(weather, "query_wind_speeds_mph", return_value=_speeds()):
        data = weather.fetch_wind_zone_data(38.68, -75.82, ["solar", "bess"])
    assert data["risk_category"] == "II"
    assert data["basic_wind_speed_mph"] == 116
    assert data["categories"] == [{"technology": "Solar PV / BESS", "project_types": ["solar", "bess"],
                                   "risk_category": "II", "mri_years": 700, "speed_mph": 116}]
    # Why each technology is in its category comes before the speeds.
    assert "Solar PV falls under Risk Category II because the 2024 International Building Code" in data["analysis_summary"]
    assert "The BESS falls under Risk Category II because ASCE 7 Table 1.5-1 does not name" in data["analysis_summary"]
    assert data["table_data"][0]["value"] == "116 mph"
    assert "Risk Category II (MRI 700 years)" in data["analysis_summary"]
    assert "tornado" not in data["analysis_summary"]


def test_datacenter_uses_risk_category_iv_and_mentions_tornado_provisions():
    with patch.object(weather, "query_wind_speeds_mph", return_value=_speeds()):
        data = weather.fetch_wind_zone_data(38.68, -75.82, ["datacenter"])
    assert data["risk_category"] == "IV"
    assert data["basic_wind_speed_mph"] == 129
    assert "MRI 3,000 years" in data["analysis_summary"]
    assert "Chapter 32" in data["analysis_summary"]


def test_hybrid_lists_each_category_and_is_governed_by_the_highest():
    with patch.object(weather, "query_wind_speeds_mph", return_value=_speeds()):
        data = weather.fetch_wind_zone_data(38.68, -75.82, ["datacenter", "solar", "bess"])
    assert data["risk_category"] == "IV"
    assert [(c["technology"], c["risk_category"], c["speed_mph"]) for c in data["categories"]] == [
        ("Data Center", "IV", 129),
        ("Solar PV / BESS", "II", 116),
    ]
    assert "most demanding is Risk Category IV at 129 mph" in data["analysis_summary"]


def test_fetch_wind_zone_data_handles_geoserver_failure():
    with patch.object(weather, "query_wind_speeds_mph", side_effect=RuntimeError("down")):
        data = weather.fetch_wind_zone_data(38.68, -75.82, ["solar"])
    assert data["basic_wind_speed_mph"] is None
    assert data["table_data"] == []


def test_risk_category_mapping():
    assert governing_risk_category(["solar"]) == "II"
    assert governing_risk_category(["bess"]) == "II"
    assert governing_risk_category(["datacenter"]) == "IV"
    assert governing_risk_category(["solar", "datacenter"]) == "IV"
    assert governing_risk_category([]) == "II"


def test_wind_zone_map_config_is_national_image_with_legend():
    png = _response(content=b"\x89PNG", content_type="image/png")
    with patch.object(ssc.geoserver_service, "get_sync", return_value=png) as get:
        config = ssc.build_map_config(
            section_id="meteorology_assessment",
            tab_id="wind-zone",
            geojson=AOI,
            section_data={"data": {}},
            token="t",
            style_url="mapbox://styles/x",
        )
    params = get.call_args.args[2]
    assert params["REQUEST"] == "GetMap"
    assert params["LAYERS"] == WIND_SPEED_LAYER
    assert params["STYLES"] == "asce722_wind_rc_ii"  # default without wind data
    assert params["SRS"] == "EPSG:3857"

    image_layers = [l for l in config["layers"] if l.get("imageSource")]
    assert len(image_layers) == 1
    assert image_layers[0]["imageSource"]["url"].startswith("data:image/png;base64,")
    west, north = image_layers[0]["imageSource"]["coordinates"][0]
    east, south = image_layers[0]["imageSource"]["coordinates"][2]
    assert west < -125 and east > -66.5 and south < 24 and north > 49.5

    # Fits the contiguous US, not just the parcel
    (bw, bs), (be, bn) = config["bounds"]
    assert bw <= -125 and be >= -66.5 and bs <= 24 and bn >= 49.5
    assert config["inset"] == {"enabled": False}
    assert config["legend"]["items"] == legend_items("II")
    # Project marker is still drawn on top of the raster
    assert any((l.get("data") or {}).get("features", [{}])[0].get("properties", {}).get("label") == "Project Location"
               for l in config["layers"] if l.get("data"))


def test_wind_zone_map_config_skips_image_on_geoserver_error():
    err = _response(content=b"<ServiceException/>", content_type="application/vnd.ogc.se_xml")
    with patch.object(ssc.geoserver_service, "get_sync", return_value=err):
        config = ssc.build_map_config("meteorology_assessment", "wind-zone", AOI, {"data": {}}, "t", "s")
    assert not [l for l in config["layers"] if l.get("imageSource")]


def test_datacenter_wind_map_uses_rc_iv_style_and_legend():
    png = _response(content=b"\x89PNG", content_type="image/png")
    data = {"data": {"meteorologyData": {"windZone": {"risk_category": "IV", "basic_wind_speed_mph": 129}}}}
    with patch.object(ssc.geoserver_service, "get_sync", return_value=png) as get:
        config = ssc.build_map_config("meteorology_assessment", "wind-zone", AOI, data, "t", "s")
    assert get.call_args.args[2]["STYLES"] == "asce722_wind_rc_iv"
    assert "Risk Cat. IV, MRI 3,000 yr" in config["legend"]["title"]
    labels = [i["label"] for i in config["legend"]["items"]]
    assert "< 90 mph" not in labels and labels[-1] == "> 250 mph"  # RC IV starts above 100 mph


def test_sld_per_band_matches_shared_classes():
    import pathlib
    import re

    from app.services.asce_wind import WIND_SPEED_CLASSES

    folder = pathlib.Path(__file__).parents[3] / "scripts" / "geoserver"
    for rc in RISK_CATEGORIES.values():
        text = (folder / f"{rc.style}.sld").read_text(encoding="utf-8")
        assert f"<SourceChannelName>{rc.band}</SourceChannelName>" in text
        assert f"<Name>{rc.style}</Name>" in text
        colors = re.findall(r'color="(#[0-9A-Fa-f]{6})" quantity="\d+" label="[^"]+"', text)
        assert colors == [c for _, c, _ in WIND_SPEED_CLASSES]


def _meteo_results(speed):
    return {"meteorology_assessment": {"data": {"meteorologyData": {"windZone": {"basic_wind_speed_mph": speed}}}}}


def test_wind_zone_tab_registered():
    assert ("meteorology_assessment", "wind-zone", "wind-zone") in TABBED_SCREENSHOT_KEYS


def test_wind_zone_capture_gated_on_wind_speed():
    assert _capture_wind_zone_tab(_meteo_results(116))
    assert not _capture_wind_zone_tab(_meteo_results(None))
    assert not _capture_wind_zone_tab({})
    assert _targets_for_section(_meteo_results(116), "meteorology_assessment") == [
        ("meteorology_assessment", "wind-zone", None)
    ]
    assert _targets_for_section(_meteo_results(None), "meteorology_assessment") == []


# ---------------------------------------------------------------- special wind regions / hurricane-prone


def test_hurricane_prone_follows_asce_7_22_definition():
    from app.services.asce_wind import is_hurricane_prone

    assert is_hurricane_prone(25.76, -80.19, 169.3)  # Miami
    assert is_hurricane_prone(21.31, -157.86, 139.0)  # Honolulu
    assert not is_hurricane_prone(41.88, -87.63, 107.1)  # Chicago, RC II <= 115
    assert not is_hurricane_prone(57.0, -170.0, 150.0)  # Alaska coast: high speed, not hurricane-prone
    assert not is_hurricane_prone(30.0, -90.0, None)


def test_wind_zone_reports_special_region_and_hurricane_prone():
    speeds = {"I": 157.1, "II": 169.3, "III": 181.5, "IV": 189.4}
    with patch.object(weather, "query_wind_speeds_mph", return_value=speeds):
        data = weather.fetch_wind_zone_data(25.76, -80.19, ["solar"], in_special_region=True)
    assert data["in_special_wind_region"] is True and data["hurricane_prone"] is True
    rows = {r["metric"]: r["value"] for r in data["table_data"]}
    assert rows["Special Wind Region (ASCE 7)"] == "Yes"
    assert rows["Hurricane-Prone Region (ASCE 7-22 26.2)"] == "Yes"
    assert "special wind region" in data["analysis_summary"]
    assert "wind-borne debris" in data["analysis_summary"]
    assert data["table_data"][0]["value"] == "169 mph"  # category rows stay first


def test_wind_zone_unchecked_special_region_shows_dash():
    with patch.object(weather, "query_wind_speeds_mph", return_value=_speeds()):
        data = weather.fetch_wind_zone_data(41.88, -87.63, ["solar"])
    rows = {r["metric"]: r["value"] for r in data["table_data"]}
    assert rows["Special Wind Region (ASCE 7)"] == "-"
    assert "special wind region" not in data["analysis_summary"]


def _region_features():
    return [
        {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[-106, 39], [-105, 39], [-105, 40], [-106, 39]]]},
         "properties": {"source": "special_wind_region", "label": ""}},
        {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-98.9, 25.7], [-67.0, 43.7]]},
         "properties": {"source": "hurricane_prone_region", "label": ""}},
        {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[-120, 40], [-80, 40]]},
         "properties": {"source": "wind_contour_vmph", "label": "110 mph"}},
    ]


def test_wind_map_colors_regions_by_source_and_keeps_national_view():
    from app.services.asce_wind import SPECIAL_REGION_SOURCES

    png = _response(content=b"\x89PNG", content_type="image/png")
    data = {"data": {"meteorologyData": {"windZone": {"risk_category": "II", "basic_wind_speed_mph": 116}}}}
    with patch.object(ssc.geoserver_service, "get_sync", return_value=png), \
            patch.object(ssc, "special_region_features", return_value=_region_features()), \
            patch("app.core.database.SessionLocal"):
        config = ssc.build_map_config("meteorology_assessment", "wind-zone", AOI, data, "t", "s")
    region_layers = [l for l in config["layers"] if l.get("regionSource")]
    colors = {l["regionSource"]: (l.get("paint") or l.get("line") or {}).get("fill-color") or (l.get("line") or {}).get("line-color")
              for l in region_layers if l.get("paint") or l.get("line")}
    assert colors == {s: c for s, (c, _) in SPECIAL_REGION_SOURCES.items()}
    assert any(l.get("symbol") and l["regionSource"] == "wind_contour_vmph" for l in region_layers)
    labels = [i["label"] for i in config["legend"]["items"]]
    assert "Special Wind Region (ASCE 7)" in labels and "Basic Wind Speed Contour (RC II, mph)" in labels
    (bw, bs), (be, bn) = config["bounds"]
    assert bw >= -126 and be <= -66  # context layers do not widen the national view


def test_contours_only_requested_for_rc_ii():
    from app.services.asce_wind import special_region_features

    class Conn:
        def execute(self, query, params):
            self.params = params
            return []

    conn = Conn()
    special_region_features(conn, "public.us_f_wind_hurricane_special_region", [[-130, 20], [-60, 52]], "IV")
    assert conn.params["sources"] == ["special_wind_region", "hurricane_prone_region"]
    special_region_features(conn, "public.us_f_wind_hurricane_special_region", [[-130, 20], [-60, 52]], "II")
    assert "wind_contour_vmph" in conn.params["sources"]


def test_hybrid_with_two_risk_categories_gets_a_second_wind_map():
    from app.services.screenshot_capture_service import _capture_wind_zone_tab

    hybrid = {"windZone": {"basic_wind_speed_mph": 129, "risk_category": "IV",
                           "categories": [{"risk_category": "IV"}, {"risk_category": "II"}, {"risk_category": "II"}]}}
    single = {"windZone": {"basic_wind_speed_mph": 115, "risk_category": "II", "categories": [{"risk_category": "II"}]}}
    assert ssc.wind_zone_tab_category(hybrid, "wind-zone") == "IV"
    assert ssc.wind_zone_tab_category(hybrid, "wind-zone-alt") == "II"
    assert ssc.wind_zone_tab_category(single, "wind-zone-alt") is None
    assert _capture_wind_zone_tab({}, {"data": hybrid}, "wind-zone-alt")
    assert not _capture_wind_zone_tab({}, {"data": single}, "wind-zone-alt")
    assert _capture_wind_zone_tab({}, {"data": single}, "wind-zone")


def test_wind_speed_comes_only_from_geoserver():
    """No local-file fallback: an unreachable GeoServer leaves the wind speed unavailable."""
    with patch.object(weather.geoserver_service, "get_sync", side_effect=OSError("getaddrinfo failed")):
        data = weather.fetch_wind_zone_data(34.57, -93.64, ["solar"])
        layer = None
        with patch.object(ssc.geoserver_service, "get_sync", side_effect=OSError("getaddrinfo failed")):
            layer = ssc._wind_speed_image_layer([[-125.0, 24.0], [-66.5, 49.5]], "IV")
    assert data["basic_wind_speed_mph"] is None and layer is None
