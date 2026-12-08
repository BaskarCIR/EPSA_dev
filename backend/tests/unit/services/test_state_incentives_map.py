from datetime import date
from unittest.mock import MagicMock

import pytest

from app.services.state_incentives_map import (
    COMBINED_LABEL,
    DATACENTER_ONLY_MESSAGE,
    PROGRAM_COLUMNS,
    StateIncentivesParamError,
    fetch_incentives_geojson,
    fetch_state_programs,
    normalize_state_code,
    normalize_technologies,
    resolve_technologies,
    technologies_for_project,
)


# ── project type → technology filter (all 7 project-type options) ────────────


@pytest.mark.parametrize(
    "project_type, components, expected",
    [
        ("solar", None, ["solar"]),
        ("bess", None, ["bess"]),
        ("solar", ["bess"], ["solar", "bess"]),
        ("datacenter", None, []),
        ("datacenter", ["solar"], ["solar"]),
        ("datacenter", ["bess"], ["bess"]),
        ("datacenter", ["solar", "bess"], ["solar", "bess"]),
    ],
)
def test_technologies_for_project(project_type, components, expected):
    assert technologies_for_project(project_type, components) == expected


def test_technologies_for_project_ignores_case_and_duplicates():
    assert technologies_for_project("DataCenter", ["BESS", "bess", "Solar"]) == ["solar", "bess"]


# ── parameter validation ─────────────────────────────────────────────────────


def test_normalize_technologies_canonical_order_and_case():
    assert normalize_technologies(["BESS", " solar ", "bess"]) == ["solar", "bess"]


@pytest.mark.parametrize("bad", ["wind", "Wind(All)", "datacenter", "solar'; DROP TABLE x;--", "Solar,BESS"])
def test_normalize_technologies_rejects_values_outside_allow_list(bad):
    with pytest.raises(StateIncentivesParamError):
        normalize_technologies([bad])


def test_resolve_technologies_prefers_explicit_values():
    assert resolve_technologies(["bess"], "solar", None) == ["bess"]


def test_resolve_technologies_falls_back_to_project_type():
    assert resolve_technologies(None, "datacenter", ["solar"]) == ["solar"]
    assert resolve_technologies([""], "bess", None) == ["bess"]


def test_resolve_technologies_needs_technology_or_project_type():
    with pytest.raises(StateIncentivesParamError):
        resolve_technologies(None, None, None)


@pytest.mark.parametrize("code, expected", [("tx", "TX"), (" NY ", "NY")])
def test_normalize_state_code(code, expected):
    assert normalize_state_code(code) == expected


@pytest.mark.parametrize("bad", ["", None, "Texas", "T", "T1", "TX'"])
def test_normalize_state_code_rejects_non_codes(bad):
    with pytest.raises(StateIncentivesParamError):
        normalize_state_code(bad)


# ── queries (DB mocked) ──────────────────────────────────────────────────────


def _db_returning(rows=None, mapping_rows=None):
    db = MagicMock()
    result = db.execute.return_value
    result.fetchall.return_value = rows or []
    result.mappings.return_value.all.return_value = mapping_rows or []
    return db


def test_geojson_passes_technologies_as_bound_parameters():
    db = _db_returning(
        rows=[("Texas", "TX", '{"type":"Polygon","coordinates":[]}', 24), ("Nowhere", "NW", None, 0)]
    )
    fc = fetch_incentives_geojson(db, ["solar", "bess"])

    sql, params = db.execute.call_args.args
    assert params["techs"] == ["Solar", "BESS"]
    assert "Solar" not in str(params["tol"])
    assert ":techs" in str(sql) and "state_boundary" in str(sql)
    assert fc["technologies"] == ["solar", "bess"]
    assert "message" not in fc
    assert [f["properties"]["state_code"] for f in fc["features"]] == ["TX"]  # empty geometry dropped
    assert fc["features"][0]["properties"] == {"name": "Texas", "state_code": "TX", "incentive_count": 24}


def test_geojson_counts_distinct_programs_not_rows():
    db = _db_returning()
    fetch_incentives_geojson(db, ["solar"])
    sql = str(db.execute.call_args.args[0])
    assert "count(DISTINCT COALESCE(raw_data->>'program_id', \"Name\"))" in sql


def test_geojson_for_datacenter_only_has_message():
    db = _db_returning(rows=[])
    fc = fetch_incentives_geojson(db, [])
    assert db.execute.call_args.args[1]["techs"] == []
    assert fc["message"] == DATACENTER_ONLY_MESSAGE


def _program_row(key, name, technology, website="https://example.org/p"):
    # to_jsonb() of the row: every column except state_name / raw_data, in jsonb key order.
    columns = {
        "Name": name,
        "Status": "Active",
        "Created": "2009-03-31",
        "Category": "Financial Incentive",
        "Validity": "None",
        "Technology": technology,
        "Description": "Rebates for upgrades",
        "Last Updated": "2025-11-24",
        "State/Territory": "MA",
        "Applicable Sector": "Residential",
        "Policy/Incentive Type": "Rebate Program",
        "Implementing Jurisdiction": "Massachusetts",
        "Added Later": "kept",
    }
    raw = {"program_id": int(key), "program_name": name, "website": website,
           "created": "03/27/2006", "last_updated": "July 7, 2025",
           "contacts": [{"name": "Member Services", "phone": "(800) 000-0000"}],
           "details": {"Incentive Amount": "$650"}}
    return {"state_name": "Massachusetts", "program_key": key, "technology": technology,
            "columns": columns, "raw_data": raw}


def test_programs_merge_technology_rows_into_one_program():
    db = _db_returning(
        mapping_rows=[
            _program_row("1", "Both rows", "Solar"),
            _program_row("1", "Both rows", "BESS"),
            _program_row("2", "Blank tech", None),
            _program_row("3", "Storage only", "BESS", website="javascript:alert(1)"),
        ]
    )
    out = fetch_state_programs(db, "MA", ["solar", "bess"])

    assert db.execute.call_args.args[1] == {"state": "MA", "techs": ["Solar", "BESS"]}
    assert "to_jsonb(i) - 'state_name' - 'raw_data'" in str(db.execute.call_args.args[0])
    assert out["state_name"] == "Massachusetts"
    assert [(p["name"], p["technology"]) for p in out["programs"]] == [
        ("Both rows", COMBINED_LABEL),
        ("Blank tech", COMBINED_LABEL),
        ("Storage only", "BESS"),
    ]
    assert out["programs"][2]["website"] is None  # only http(s) links are passed on
    assert out["message"] is None


def test_programs_return_every_column_in_table_order_and_full_raw_data():
    out = fetch_state_programs(_db_returning(mapping_rows=[_program_row("1", "Both rows", "Solar"),
                                                           _program_row("1", "Both rows", "BESS")]), "MA", ["solar"])
    program = out["programs"][0]
    assert list(program["columns"]) == [*PROGRAM_COLUMNS, "Added Later"]
    assert "state_name" not in program["columns"] and "raw_data" not in program["columns"]
    assert program["columns"]["Technology"] == COMBINED_LABEL
    assert program["raw_data"]["contacts"][0]["name"] == "Member Services"
    assert program["raw_data"]["details"] == {"Incentive Amount": "$650"}


def test_programs_hide_id_and_created_and_updated_dates():
    out = fetch_state_programs(_db_returning(mapping_rows=[_program_row("1", "P", "Solar")]), "MA", ["solar"])
    program = out["programs"][0]
    assert not {"Created", "Last Updated"} & set(program["columns"])
    assert not {"program_id", "created", "last_updated"} & set(program["raw_data"])
    assert program["raw_data"]["program_name"] == "P"


def test_programs_for_datacenter_only():
    out = fetch_state_programs(_db_returning(), "TX", [])
    assert out["programs"] == []
    assert out["message"] == DATACENTER_ONLY_MESSAGE


@pytest.mark.parametrize(
    "project_type, components, expected",
    [
        ("solar", [], ["solar"]),
        ("bess", [], ["bess"]),
        ("datacenter", [], []),
        ("solar", ["bess"], ["solar", "bess"]),
        ("datacenter", ["solar", "bess"], ["solar", "bess"]),
        ("datacenter", ["bess"], ["bess"]),
        ("datacenter", ["solar"], ["solar"]),
    ],
)
def test_report_state_incentives_list_programs_per_project_technology(project_type, components, expected):
    from app.services.state_incentives_map import fetch_report_state_incentives

    db = _db_returning(mapping_rows=[_program_row("1", "Rebate", "Solar")])
    db.execute.return_value.fetchone.return_value = ("Massachusetts", "MA", '{"type":"Polygon","coordinates":[]}', 7)
    out = fetch_report_state_incentives(db, "ma", project_type, components)

    assert out["technologies"] == expected
    assert list(out["programs"]) == expected
    db_techs = [{"solar": "Solar", "bess": "BESS"}[t] for t in expected]
    calls = [call.args[1] for call in db.execute.call_args_list]
    # one program query per technology, then the state polygon for all of them
    assert [c["techs"] for c in calls] == [[t] for t in db_techs] + ([db_techs] if expected else [])
    if expected:
        program = out["programs"][expected[0]][0]
        assert out["state_code"] == "MA" and out["state_name"] == "Massachusetts" and out["message"] is None
        assert program["name"] == "Rebate"
        assert program["applicable_sector"] == "Residential"
        assert program["details"] == {"Incentive Amount": "$650"}
        # Same tables as the map popup: every column and the raw_data, without the hidden fields.
        assert list(program["columns"]) == [*PROGRAM_COLUMNS, "Added Later"]
        assert program["raw_data"]["contacts"][0]["name"] == "Member Services"
        assert not {"program_id", "created", "last_updated"} & set(program["raw_data"])
        assert not {"Created", "Last Updated"} & set(program["columns"])
        state = out["state_geojson"]["features"][0]["properties"]
        assert state == {"name": "Massachusetts", "state_code": "MA", "incentive_count": 7, "fillColor": "#31A354"}
    else:
        assert out["message"] == DATACENTER_ONLY_MESSAGE
        assert out["state_geojson"] is None


def test_report_state_incentives_with_bad_state_code_returns_no_programs():
    from app.services.state_incentives_map import fetch_report_state_incentives

    db = _db_returning()
    out = fetch_report_state_incentives(db, "South Carolina", "solar")
    assert out["programs"] == {} and out["technologies"] == ["solar"]
    db.execute.assert_not_called()


def test_report_state_polygon_failure_keeps_the_programs():
    from app.services.state_incentives_map import fetch_report_state_incentives

    db = _db_returning(mapping_rows=[_program_row("1", "Rebate", "Solar")])
    db.execute.return_value.fetchone.side_effect = RuntimeError("geometry error")
    out = fetch_report_state_incentives(db, "MA", "solar")
    assert out["state_geojson"] is None and len(out["programs"]["solar"]) == 1


@pytest.mark.parametrize("count, color", [(0, "#E5E7EB"), (2, "#C7E9C0"), (3, "#74C476"), (10, "#31A354"), (22, "#006D2C")])
def test_incentive_color_matches_the_map_layer_steps(count, color):
    from app.services.state_incentives_map import incentive_color

    assert incentive_color(count) == color
