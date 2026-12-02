"""Fixes from the hybrid report review: feasibility, site access, parcel values, BESS text, constraint map."""

from types import SimpleNamespace

import pytest

from app.services import feasibility_matrix as fm


def _scores(result):
    return {c["id"]: (c["score"], c["remarks"]) for c in result["criteria"]}


def test_valuation_scores_market_value_per_acre():
    results = {"land_ownership_details": {"parcels": [
        {"acres": 100, "total_market_value": "$400,000"},
        {"acres": 50, "total_market_value": "-", "land_market_value": 350000},
        {"acres": 20, "total_market_value": "-", "land_market_value": "-"},  # no value: ignored
    ]}}
    m = fm.extract_metrics(results)
    assert m["valued_parcels"] == 2 and m["market_value_per_acre"] == pytest.approx(5000.0)
    score, remark = _scores(fm.score_matrix(m, ["solar"]))["valuation"]
    assert score == 4 and "$5,000/acre" in remark and "Scale ($/acre)" in remark
    assert _scores(fm.score_matrix({}, ["solar"]))["valuation"][0] is None


def test_topography_reads_the_largest_class_area():
    fc = lambda *areas: {"features": [{"properties": {"areaAcreage": a}} for a in areas]}
    m = fm.extract_metrics({"topography": {"lt10": fc(90.0, 90.0), "gt10to15": fc(10.0), "gt15": fc(0.0)}})
    assert m["slope_lt10_pct"] == pytest.approx(90.0)


def test_energy_remark_lists_the_whole_scale():
    _, remark = _scores(fm.score_matrix({"specific_yield": 1297}, ["solar"]))["energy"]
    assert "<1,500 = 5" in remark and "1,900-2,000 = 9" in remark and ">=2,000 = 10" in remark


def test_site_access_distances_are_geodesic_from_the_boundary():
    from app.api.v1.endpoints import geoprocessing as gp

    site = {"type": "Polygon", "coordinates": [[[-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.65, 34.58], [-93.65, 34.56]]]}
    assert gp.geodesic_miles_to_site(site, 34.57, -93.64, 34.57, -93.64) == 0.0  # inside the site
    assert gp.geodesic_miles_to_site(site, 34.57, -93.64, 34.58, -93.6305) == 0.0  # on the edge: adjacent
    from_edge = gp.geodesic_miles_to_site(site, 34.57, -93.64, 34.57, -93.53)
    from_centre = gp.geodesic_miles_to_site(None, 34.57, -93.64, 34.57, -93.53)
    assert 5.5 < from_edge < from_centre < 6.7


@pytest.fixture
def obs():
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )
    from tests.unit.pdf.helpers import make_state_manager, make_styles

    return ObservationsRecommendationsProcessor(make_state_manager(), make_styles())


def test_site_access_observation_names_road_airport_and_port(obs):
    from app.services.ai_report_writer import to_plain_bold

    text = to_plain_bold(obs._build_site_access_summary({
        "nearestRoad": {"name": "Walling Pecan Rd", "distance (miles)": 0.0, "travelTime": "Adjacent to site"},
        "nearestAirport": {"name": "Bearce (7M3)", "distance (miles)": 6.79},
        "nearestPort": {"name": "Port of Caddo-Bossier", "distance (miles)": 152.22},
    }))
    assert text.startswith("<b>Site Access:</b> The site demonstrates <b>good</b> accessibility")
    assert "directly from <b>Walling Pecan Rd</b>, which is adjacent to the site" in text
    assert "airport access via <b>Bearce (7M3)</b> located <b>6.79</b> miles away" in text


def test_wind_average_comes_from_the_monthly_series(obs):
    meteo = {"wind": {"monthly_avg_speed": [10.0, 12.0, 14.0], "monthly_max_speed": [20, 22, 23],
                      "predominant_direction": ["S", "S", "S"]},
             "temperature": {"monthly_max_temp": [80, 90], "monthly_min_temp": [60, 70]},
             "precipitation": {"monthly_rainfall": [3, 4]}, "clearDays": {"monthly_clear_days": [20, 25]}}
    wind = obs._build_meteorology_summaries(meteo, "datacenter")[0]
    assert "0.0 mph" not in wind and "12.0" in wind


def test_battery_sizing_write_up():
    from app.services.bess_sizing_summary import build_battery_sizing_summary

    text = build_battery_sizing_summary({
        "energy_requirement_mw": 50, "energy_backup_mwh": 210.41, "energy_buffer_pct": 2, "configuration": "4-Hour",
        "manufacturer": "LG Energy Solution", "model": "JF2 4HR DC LINK", "energy_per_container_mwh": 5.11,
        "num_containers": 42,
    })
    assert "deliver 50 MW for a 4-hour discharge" in text and "210.41 MWh" in text and "42 units" in text
    assert build_battery_sizing_summary({"available": False}) == ""


def test_parcel_values_without_data_read_na():
    from app.api.v1.endpoints.pdf.pdf_land_ownership_processor import _usd_or_na

    assert [_usd_or_na(v) for v in ("-", "", None, 0, "$0", "1234567", "$12,500")] == \
        ["NA", "NA", "NA", "NA", "NA", "$1,234,567", "$12,500"]


def test_constraint_screenshot_styles_like_the_web_and_drops_spikes():
    from app.services import screenshot_section_config as ssc

    spike = {"type": "Polygon", "coordinates": [[
        [-93.65, 34.56], [-93.63, 34.56], [-93.63, 34.58], [-93.64, 34.58],
        [-93.64, 34.60], [-93.64, 34.58],  # zero-width spike up and straight back
        [-93.65, 34.58], [-93.65, 34.56]]]}
    road = {"type": "Polygon", "coordinates": [[[-93.65, 34.57], [-93.63, 34.57], [-93.63, 34.5701], [-93.65, 34.5701], [-93.65, 34.57]]]}
    fc = ssc._process_constraint_map({"geojson": {"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": spike, "properties": {"constraintType": "buildable"}},
        {"type": "Feature", "geometry": road, "properties": {"constraintType": "roads"}},
        {"type": "Feature", "geometry": road, "properties": {"constraintType": "somethingNew"}},
    ]}})
    buildable, roads, unknown = fc["features"]
    assert (buildable["properties"]["fillColor"], buildable["properties"]["fillOpacity"]) == ("#FF8C00", 0.5)
    ys = [y for _, y in buildable["geometry"]["coordinates"][0]]
    assert max(ys) < 34.59  # the spike to 34.60 is gone
    assert (roads["properties"]["fillColor"], roads["properties"]["fillOpacity"]) == ("transparent", 0)
    assert unknown["properties"]["fillOpacity"] == 0  # never painted buildable orange
