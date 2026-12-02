"""DDR dataset sections: state T&E, mining, oil & gas wells, water wells, FAA notice criteria."""

import asyncio
import json
from unittest.mock import MagicMock
from unittest.mock import patch

import pytest

from app.services import faa_notice_criteria as faa
from app.services import site_dataset_analysis as sda
from app.services import screenshot_section_config as ssc
from app.services.report_request_builder import _env_dataset_subsections
from app.services.screenshot_capture_service import _capture_env_dataset_tab


@pytest.fixture(autouse=True)
def _no_live_runway_table():
    """FAA screens use the FAA airports service fake unless a test supplies runway rows."""
    with patch.object(faa, "db_nearby_airports", side_effect=RuntimeError("no database in unit tests")):
        yield


def _raw(src_attr, distance=0.5, within=False, constraint="oil_gas_well", admin1="TX", source="Texas RRC"):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [-100.4, 31.4]},
        "properties": {
            "id": 7,
            "admin1_code": admin1,
            "source": source,
            "src_attr": json.dumps(src_attr),
            "distance_miles": distance,
            "within_site": within,
            "constraintType": constraint,
        },
    }


# ---------------------------------------------------------------- site_dataset_analysis


def test_normalize_features_picks_publisher_fields_case_insensitively():
    feats = sda.normalize_features(
        sda.OIL_GAS_WELLS,
        [_raw({"wellid": "4245131234", "operatorname": "Acme Oil", "welltypedescription": "Gas", "wellstatusdescription": "Plugged"})],
    )
    props = feats[0]["properties"]
    assert props["well_id"] == "4245131234"
    assert props["operator"] == "Acme Oil"
    assert props["category"] == "Gas"
    assert props["status"] == "Plugged"
    assert props["name"] == "Unnamed oil or gas well"
    assert props["source"] == "Texas RRC"
    assert "src_attr" not in props


def test_dataset_result_counts_and_columns():
    feats = sda.normalize_features(
        sda.OIL_GAS_WELLS,
        [_raw({"api well number": "1"}, within=True), _raw({"api well number": "2"}, distance=0.9)],
    )
    result = sda.dataset_result(sda.OIL_GAS_WELLS, feats, status="covered", buffer_miles=1.0)
    assert result["count"] == 2
    assert result["within_site_count"] == 1
    assert result["sources"] == ["Texas RRC"]
    assert [c["key"] for c in result["columns"]][-2:] == ["distance_miles", "within_site"]
    assert result["table_data"][0]["well_id"] == "1"


def test_oil_gas_summary_flags_wells_inside_boundary():
    feats = sda.normalize_features(sda.OIL_GAS_WELLS, [_raw({"api well number": "1"}, within=True)])
    result = sda.dataset_result(sda.OIL_GAS_WELLS, feats, status="covered", buffer_miles=1.0)
    text = sda.build_oil_gas_wells_summary(result, "TX")
    assert "1 oil or gas well within a 1-mile radius" in text
    assert "1 of which lies within the project boundary" in text
    assert "operator" in text


def test_summaries_explain_missing_state_dataset():
    empty = sda.dataset_result(sda.STATE_SPECIES, [], status="unavailable", buffer_miles=5.0)
    assert "not available for Maryland" in sda.build_state_species_summary(empty, "MD")
    wells = sda.dataset_result(sda.OIL_GAS_WELLS, [], status="unavailable", buffer_miles=1.0)
    assert "not available for Texas" in sda.build_oil_gas_wells_summary(wells, "TX")


def test_mining_summary_combines_mrds_and_state_mines():
    minerals = sda.dataset_result(sda.MINERAL_RESOURCES, [], status="covered", buffer_miles=2.0)
    mines = sda.dataset_result(sda.MINES, [], status="unavailable", buffer_miles=2.0)
    text = sda.build_mining_summary(mines, minerals, "CA")
    assert "Mineral Resources Data System" in text
    assert "state mines dataset was not available for California" in text
    assert "low constraint profile" in text


def test_query_dataset_features_limits_state_partition():
    class Conn:
        def execute(self, query, params):
            self.sql, self.params = str(query), params

            class R:
                def scalar(self_inner):
                    return []

            return R()

    conn = Conn()
    sda.query_dataset_features(
        conn, "public.us_s_oil_and_gas_wells", lat=31.0, lng=-100.0, buffer_miles=1.0,
        admin1_code="TX", constraint_type="oil_gas_well",
    )
    assert "t.admin1_code = :admin1_code" in conn.sql
    assert conn.params["admin1_code"] == "TX"
    assert conn.params["buffer_meters"] == pytest.approx(1609.344)

    sda.query_dataset_features(
        conn, "public.us_f_waterwells", lat=31.0, lng=-100.0, buffer_miles=2.0,
        constraint_type="water_well",
    )
    assert "admin1_code = :admin1_code" not in conn.sql


# ---------------------------------------------------------------- orchestration


def test_environmental_dataset_tabs_follow_project_type():
    from app.api.v1.endpoints import full_report_data as frd

    async def fake(project_id):
        return {"datasets": []}

    names = ["analyze_state_species", "analyze_mining", "analyze_oil_gas_wells", "analyze_water_wells"]
    others = [
        "analyze_wetlands", "analyze_federal_wetlands", "analyze_state_wetlands", "analyze_fema_flood_zones",
        "analyze_te_species", "analyze_archaeological_sites", "analyze_conservation_easements", "analyze_land_cover",
    ]
    patches = [patch.object(frd.environmental, n, side_effect=fake) for n in names]
    patches += [patch.object(frd.environmental, n, side_effect=lambda req: fake(None)) for n in others]
    for p in patches:
        p.start()
    try:
        keys = {
            "+".join(t): {
                k for k in asyncio.run(frd.process_environmental_analyses("p", list(t))) if k in frd.ENVIRONMENTAL_DATASET_TABS
            }
            for t in (("solar",), ("bess",), ("datacenter",), ("solar", "bess"), ("datacenter", "bess"))
        }
    finally:
        for p in patches:
            p.stop()
    common = {"state_species_analysis", "mining_analysis", "oil_gas_wells_analysis"}
    assert keys["solar"] == common
    assert keys["bess"] == common
    # Water wells are reported under Water Availability (waterbodies), not here.
    assert keys["datacenter"] == common
    # Hybrids get the union of their technologies' tabs.
    assert keys["solar+bess"] == common
    assert keys["datacenter+bess"] == common


# ---------------------------------------------------------------- screenshots & PDF payload


def _env_with_wells(status="covered"):
    feats = sda.normalize_features(sda.OIL_GAS_WELLS, [_raw({"api well number": "1"})])
    result = sda.dataset_result(sda.OIL_GAS_WELLS, feats, status=status, buffer_miles=1.0)
    return {"oil_gas_wells_analysis": {"analysis_summary": "Wells text.", "datasets": [result]}}


def test_dataset_tab_map_config_and_legend():
    aoi = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
        "type": "Polygon", "coordinates": [[[-100.41, 31.39], [-100.39, 31.39], [-100.39, 31.41], [-100.41, 31.41], [-100.41, 31.39]]]}}]}
    config = ssc.build_map_config("environmental_due_diligence", "oil-gas-wells", aoi, {"data": _env_with_wells()}, "t", "s")
    circles = [l for l in config["layers"] if l.get("circle")]
    assert circles and circles[0]["data"]["features"][0]["properties"]["constraintType"] == "oil_gas_well"
    assert config["legend"]["title"] == "Oil & Gas Wells"
    assert config["legend"]["items"][-1]["label"] == "1-Mile Search Radius"


def test_dataset_tab_capture_gating():
    results = {"environmental_due_diligence": {"data": _env_with_wells()}}
    assert _capture_env_dataset_tab("oil-gas-wells", results)
    assert not _capture_env_dataset_tab("mining", results)  # not generated for this project type
    results = {"environmental_due_diligence": {"data": _env_with_wells("unavailable")}}
    assert not _capture_env_dataset_tab("oil-gas-wells", results)


def test_env_dataset_subsections_for_pdf():
    subs = _env_dataset_subsections(_env_with_wells(), {"oil-gas-wells": None})
    assert [s["name"] for s in subs] == ["oil-gas-wells"]
    assert subs[0]["environmentalData"]["analysis_summary"] == "Wells text."
    assert subs[0]["datasetTables"][0]["table_data"][0]["well_id"] == "1"


def test_keys_match_regardless_of_case_spaces_and_underscores():
    # MSHA (spaced) vs a snake_case export of the same field
    for key in ("current mine name", "Current_Mine_Name", "CURRENTMINENAME"):
        feats = sda.normalize_features(sda.MINES, [_raw({key: "Big Pit"}, constraint="mine")])
        assert feats[0]["properties"]["name"] == "Big Pit"


def test_flat_table_reads_row_columns():
    raw = _raw({"site_name": "Williamsburg Mine", "mineral_code_list": "FE", "development_status": "Past Producer",
                "deposit_identification_number": "10194686"}, constraint="mineral_resource", admin1=None,
               source="USGS Mineral Resources Data System (MRDS)")
    props = sda.normalize_features(sda.MINERAL_RESOURCES, [raw])[0]["properties"]
    assert (props["name"], props["commodity"], props["status"], props["site_id"]) == (
        "Williamsburg Mine", "FE", "Past Producer", "10194686")


def test_flat_query_builds_attributes_from_row():
    class Conn:
        def execute(self, query, params):
            self.sql, self.params = str(query), params

            class R:
                def scalar(self_inner):
                    return []

            return R()

    conn = Conn()
    sda.query_dataset_features(conn, "public.us_f_waterwells", lat=31.0, lng=-100.0, buffer_miles=5,
                               constraint_type="water_well", layout="flat", source="USGS", source_column="agency_name")
    assert "to_jsonb(t) - 'geom'" in conn.sql and "COALESCE(t.agency_name" in conn.sql
    assert "ST_DWithin(t.geom::geography" in conn.sql  # geodesic radius, not Web Mercator


def test_table_lists_nearest_25_but_keeps_inside_records():
    feats = [_raw({"api well number": str(i)}, distance=i / 10) for i in range(40)]
    feats.append(_raw({"api well number": "inside"}, distance=9.9, within=True))
    result = sda.dataset_result(sda.OIL_GAS_WELLS, sda.normalize_features(sda.OIL_GAS_WELLS, feats),
                                status="covered", buffer_miles=1.0)
    assert result["count"] == 41 and len(result["table_data"]) == 25
    assert result["table_data"][0]["well_id"] == "inside"


# ---------------------------------------------------------------- FAA notice criteria (official FAA tool)


SQUARE = {"type": "Polygon", "coordinates": [[[-76.000, 38.550], [-75.995, 38.550], [-75.995, 38.555], [-76.000, 38.555], [-76.000, 38.550]]]}


def test_site_points_simplifies_large_boundaries():
    import math

    ring = [[-76 + 0.01 * math.cos(a / 200 * 2 * math.pi), 38.5 + 0.01 * math.sin(a / 200 * 2 * math.pi)] for a in range(200)]
    ring.append(ring[0])
    pts = faa.site_points({"type": "Polygon", "coordinates": [ring]})
    assert 4 <= len(pts) <= faa.MAX_POINTS
    assert pts[0]["label"] == "P1"


def test_representative_points_keeps_highest_and_exceeding():
    rows = [{"label": f"P{i}", "lat": 38 + (i % 5) * 0.001, "lon": -76 + (i // 5) * 0.001, "amsl_ft": 100 + i,
             "exceeds": i == 7} for i in range(20)]
    rows[12]["amsl_ft"] = 999
    labels = [r["label"] for r in faa.representative_points(rows)]
    assert "P12" in labels and "P7" in labels
    assert len(labels) <= faa.TABLE_POINTS + 2


class _FakeFAA:
    """Stands in for httpx.Client: FAA elevation + noticeCriteria + ADDS airports."""

    def __init__(self, exceed_codes=(), maintenance=False):
        self.exceed_codes, self.maintenance, self.notice_calls = set(exceed_codes), maintenance, []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def _resp(self, body, content_type="application/json"):
        resp = MagicMock()
        resp.raise_for_status.return_value = None
        resp.headers = {"content-type": content_type}
        resp.text = body if isinstance(body, str) else json.dumps(body)
        resp.json.return_value = body
        return resp

    def post(self, url, json=None):
        if self.maintenance:
            return self._resp("<html>OEAAA Maintenance Notification</html>", "text/html")
        if url.endswith("namedOperation.do"):
            return self._resp({"value": 37.4})
        self.notice_calls.append(json)
        return self._resp([{"EXCEEDENCE": json["structureType"] in self.exceed_codes}])

    def get(self, url, params=None):
        if "US_Airport" in url:
            return self._resp({"features": [{"attributes": {"GLOBAL_ID": "A1", "IDENT": "CGE", "NAME": "Cambridge-Dorchester Rgnl",
                                                             "TYPE_CODE": "AD", "PRIVATEUSE": 0, "MIL_CODE": "CIVIL"},
                                              "geometry": {"x": -76.03, "y": 38.54}}]})
        return self._resp({"features": [{"attributes": {"AIRPORT_ID": "A1", "LENGTH": 4477, "DIM_UOM": "FT"}}]})


def test_screen_uses_faa_decision_per_project_type_structure():
    fake = _FakeFAA()
    with patch.object(faa.httpx, "Client", return_value=fake):
        result = faa.screen_notice_criteria(SQUARE, "bess")
    assert result["verdict"] == "not_required"
    s = result["structures"][0]
    assert (s["faa_structure_type"], s["faa_structure_code"], s["height_ft"]) == ("Power Plant", "POWER_PLANT", 20.0)
    assert s["points_screened"] == 4 and len(fake.notice_calls) == 4
    assert {c["siteElevation"] for c in fake.notice_calls} == {37}
    assert result["nearby_airports"][0]["id"] == "CGE" and result["nearby_airports"][0]["longest_runway_ft"] == 4477
    assert "evaluated under the FAA structure type 'Power Plant'" in result["analysis_summary"]
    assert result["energy_note"]


def test_hybrid_screens_every_structure_and_any_exceedance_requires_notice():
    fake = _FakeFAA(exceed_codes={"BUILDING"})
    with patch.object(faa.httpx, "Client", return_value=fake):
        result = faa.screen_notice_criteria(SQUARE, ["datacenter", "solar", "bess"])
    assert [s["faa_structure_type"] for s in result["structures"]] == ["Building", "Solar Panel", "Power Plant"]
    assert [s["height_ft"] for s in result["structures"]] == [60.0, 10.0, 20.0]
    assert result["verdict"] == "required"
    assert "Form 7460-1" in result["analysis_summary"]


def test_faa_maintenance_page_is_never_a_result():
    with patch.object(faa.httpx, "Client", return_value=_FakeFAA(maintenance=True)), patch.object(faa.time, "sleep"):
        with patch.object(faa, "_get_json", side_effect=RuntimeError("usgs down")):
            result = faa.screen_notice_criteria(SQUARE, "solar")
    assert result["verdict"] == "unavailable"
    assert result["structures"] == []
    assert "could not be reached" in result["analysis_summary"]


# ---------------------------------------------------------------- water wells section


def _water_wells(distances, buffer_miles=5.0, fallback=False):
    feats = sda.normalize_features(sda.WATER_WELLS, [
        _raw({"monitoring_location_id": f"USGS-{i}"}, distance=d, constraint="water_well", admin1=None, source="USGS")
        for i, d in enumerate(distances)
    ])
    result = sda.dataset_result(sda.WATER_WELLS, feats, status="covered", buffer_miles=buffer_miles)
    if fallback:
        result["nearest_fallback_from_miles"] = 5.0
    return result


def test_water_wells_summary_reports_nearest_wells_when_none_within_radius():
    text = sda.build_water_wells_summary(_water_wells([10.8, 19.6], buffer_miles=25.0, fallback=True))
    assert "No water wells were identified" in text and "5-mile radius" in text
    assert "nearest 2 monitored wells lie between 10.8 and 19.6 miles away" in text
    assert "No water wells were identified" in sda.build_water_wells_summary(_water_wells([]))


def test_water_wells_fall_back_to_the_nearest_wells():
    from app.api.v1.endpoints import environmental as env

    calls = []

    def fake_query(spec, key, *, buffer_miles, **kwargs):
        calls.append(buffer_miles)
        return _water_wells([] if buffer_miles == env.WATER_WELLS_BUFFER_MILES else [10.8, 12, 13, 14, 15, 16],
                            buffer_miles=buffer_miles)

    async def fake_site(project_id):
        return {}, 31.32, -100.42, None, "TX"

    with patch.object(env, "_load_site", side_effect=fake_site), patch.object(env, "_query_dataset", side_effect=fake_query):
        out = asyncio.run(env.analyze_water_wells("p"))
    result = out["datasets"][0]
    assert calls == [env.WATER_WELLS_BUFFER_MILES, env.WATER_WELLS_FALLBACK_MILES]
    assert result["count"] == env.WATER_WELLS_FALLBACK_COUNT and result["buffer_miles"] == env.WATER_WELLS_FALLBACK_MILES
    assert result["nearest_fallback_from_miles"] == env.WATER_WELLS_BUFFER_MILES


def test_water_wells_is_its_own_section():
    from app.api.v1.endpoints import full_report_data as frd

    async def fake_wells(project_id):
        return {"analysis_summary": "Wells.", "datasets": [_water_wells([1.0])]}

    with patch.object(frd.environmental, "analyze_water_wells", side_effect=fake_wells):
        out = asyncio.run(frd._water_wells("p"))
    assert out["water_wells_analysis"]["analysis_summary"] == "Wells."


def test_water_wells_tab_map_uses_the_radius_actually_searched():
    aoi = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
        "type": "Polygon", "coordinates": [[[-100.41, 31.39], [-100.39, 31.39], [-100.39, 31.41], [-100.41, 31.41], [-100.41, 31.39]]]}}]}
    data = {"water_wells_analysis": {"datasets": [_water_wells([10.8], 25.0, True)]}}
    config = ssc.build_map_config("water_wells", "water-wells", aoi, {"data": data}, "t", "s")
    assert config["legend"]["title"] == "Water Wells"
    assert config["legend"]["items"][-1]["label"] == "25-Mile Search Radius"
    assert any(l.get("circle") for l in config["layers"])
    results = {"water_wells": {"data": data}}
    assert _capture_env_dataset_tab("water-wells", results, section_id="water_wells")


def _wells_section_pdf(report_json):
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_water_wells_processor import WaterWellsProcessor
    from app.services.report_request_builder import build_report_request
    from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

    request = build_report_request(report_json, "P", "Tom Green, TX")
    names = [s.sectionName for s in request.sections]
    section = next(s for s in request.sections if s.sectionName == "water-wells")
    flowables = WaterWellsProcessor(make_state_manager(), make_styles()).process_section(section)
    return names, paragraph_blob(flowables), any(isinstance(f, Table) for f in flowables)


def test_water_wells_pdf_section_follows_nearby_water_body():
    wells = {"analysis_summary": "Nearest wells text.", "datasets": [_water_wells([10.8])]}
    names, blob, has_table = _wells_section_pdf({
        "project_id": "p", "project_type": "datacenter", "screenshots": {},
        "sections": {"waterbodies": {"data": {"total_waterbodies": 0, "search_radius_miles": 2}},
                     "water_wells": {"data": {"water_wells_analysis": wells}}},
    })
    assert names.index("water-wells") == names.index("nearby-water-body") + 1
    assert "Water Wells" in blob and "Nearest wells text." in blob and has_table


def test_older_reports_move_the_wells_out_of_nearby_water_body():
    wells = {"analysis_summary": "Older wells text.", "datasets": [_water_wells([3.0])]}
    names, blob, _ = _wells_section_pdf({
        "project_id": "p", "project_type": "datacenter", "screenshots": {},
        "sections": {"waterbodies": {"data": {"total_waterbodies": 0, "search_radius_miles": 2,
                                              "water_wells_analysis": wells}}},
    })
    assert "water-wells" in names and "Older wells text." in blob


def test_nearby_water_body_pdf_no_longer_lists_wells():
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from app.api.v1.endpoints.pdf.pdf_waterbodies_processor import WaterBodiesProcessor
    from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

    data = {"total_waterbodies": 0, "search_radius_miles": 2,
            "water_wells_analysis": {"analysis_summary": "Nearest wells text.", "datasets": [_water_wells([10.8])]}}
    section = Section(sectionName="nearby-water-body", title="Nearby Water Body", waterbodiesData=data)
    blob = paragraph_blob(WaterBodiesProcessor(make_state_manager(), make_styles()).process_section(section))
    assert "Groundwater Wells" not in blob and "Nearest wells text." not in blob


def test_nearby_airports_come_from_the_runway_table():
    class Conn:
        def execute(self, query, params):
            self.sql, self.params = str(query), params
            rows = [{"airport_id": "SJT", "name": "SAN ANGELO RGNL/MATHIS FLD", "type": "Airport", "use": "Public",
                     "longest_runway_ft": 8054.0, "distance_m": 7800.0, "lat": 31.36, "lon": -100.50}]

            class R:
                def mappings(self_inner):
                    return self_inner

                def all(self_inner):
                    return rows

            return R()

    conn = Conn()
    [a] = faa.airports_from_runways(conn, "public.us_f_runway", 31.32, -100.42, use="Public")
    assert "GROUP BY r.airport_id" in conn.sql and "r.airport_use = :use" in conn.sql
    assert (a["id"], a["name"], a["longest_runway_ft"], a["distance_nm"]) == ("SJT", "San Angelo Rgnl/Mathis Fld", 8054, 4.2)
    assert a["direction"] in ("NW", "WNW")


# ---------------------------------------------------------------- FAA notice criteria map


def _notice_with_features():
    return {
        "context_radius_nm": 10.0,
        "screened_points": [{"label": "P1", "lat": 31.39, "lon": -100.41, "site_elev_ft": 1900, "exceeds": False},
                            {"label": "P2", "lat": 31.41, "lon": -100.39, "site_elev_ft": 1910, "exceeds": True}],
        "nearby_airports": [{"id": "SJT", "name": "San Angelo Rgnl", "type": "Airport", "use": "Public",
                             "distance_mi": 4.86, "lat": 31.36, "lon": -100.50,
                             "runways": {"type": "MultiLineString", "coordinates": [[[-100.51, 31.35], [-100.49, 31.37]]]}}],
    }


def test_notice_criteria_map_draws_points_airports_and_runways():
    aoi = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
        "type": "Polygon", "coordinates": [[[-100.41, 31.39], [-100.39, 31.39], [-100.39, 31.41], [-100.41, 31.41], [-100.41, 31.39]]]}}]}
    data = {"obstacles": {"type": "FeatureCollection", "features": []}, "notice_criteria": _notice_with_features()}
    config = ssc.build_map_config("aviation_communication_compliance", "faa-notice-criteria", aoi, {"data": data}, "t", "s")
    lines = [l for l in config["layers"] if l.get("line") and l["data"]["features"]
             and l["data"]["features"][0]["geometry"]["type"] == "MultiLineString"]
    assert lines and lines[0]["line"]["line-color"] == ssc.NOTICE_RUNWAY_COLOR
    point_layers = [l for l in config["layers"] if l.get("circle")]
    labels = {f["properties"].get("label") for l in point_layers for f in l["data"]["features"]}
    assert {"P1", "P2", "SJT"} <= labels
    legend = [i["label"] for i in config["legend"]["items"]]
    assert "Screened point - exceeds notice criteria" in legend and "Runway" in legend and "10 NM Radius" in legend


def test_notice_criteria_screenshot_only_when_screened():
    from app.services.screenshot_capture_service import _capture_notice_criteria_tab

    assert _capture_notice_criteria_tab({"aviation_communication_compliance": {"data": {"notice_criteria": _notice_with_features()}}})
    assert not _capture_notice_criteria_tab({"aviation_communication_compliance": {"data": {}}})


def test_runway_table_returns_runway_geometry_for_the_map():
    class Conn:
        def execute(self, query, params):
            rows = [{"airport_id": "SJT", "name": "SAN ANGELO RGNL", "type": "Airport", "use": "Public",
                     "longest_runway_ft": 8054.0, "distance_m": 7800.0, "lat": 31.36, "lon": -100.50,
                     "runways": json.dumps({"type": "MultiLineString", "coordinates": [[[-100.51, 31.35], [-100.49, 31.37]]]})}]

            class R:
                def mappings(self_inner):
                    return self_inner

                def all(self_inner):
                    return rows

            return R()

    [a] = faa.airports_from_runways(Conn(), "public.us_f_runway", 31.32, -100.42)
    assert a["runways"]["type"] == "MultiLineString" and (a["lat"], a["lon"]) == (31.36, -100.50)


def test_screen_returns_every_point_for_the_map():
    fake = _FakeFAA(exceed_codes={"BUILDING"})
    with patch.object(faa.httpx, "Client", return_value=fake):
        result = faa.screen_notice_criteria(SQUARE, ["datacenter", "solar"])
    points = result["screened_points"]
    assert len(points) == result["structures"][0]["points_screened"] and result["context_radius_nm"] == 10.0
    assert all(p["exceeds"] for p in points)  # the 60 ft building exceeds everywhere in this fake
    assert {"label", "lat", "lon", "site_elev_ft"} <= set(points[0])
