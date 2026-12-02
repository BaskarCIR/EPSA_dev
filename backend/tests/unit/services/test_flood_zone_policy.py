"""Flood Hazard Zone buildable/excluded classification (issue #133)."""

import inspect
import sqlite3
from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import pytest

from app.services.flood_zone_policy import excluded_flood_zone_sql

# (fld_zone, zone_subty, excluded) — one row per line of the engineering table.
ENGINEERING_TABLE = [
    ("A", None, True),
    ("AE", None, True),
    ("AH", None, True),
    ("AO", None, True),
    ("V", None, True),
    ("VE", None, True),
    ("AE", "FLOODWAY", True),
    ("X", "0.2 PCT ANNUAL CHANCE FLOOD HAZARD", False),
    ("X", "AREA OF MINIMAL FLOOD HAZARD", False),
    ("X", "AREA WITH REDUCED FLOOD RISK DUE TO LEVEE", False),
    ("D", None, False),
    ("AREA NOT INCLUDED", None, False),
    ("OPEN WATER", None, True),
]

# Codes the table does not list stay excluded.
UNLISTED = [
    ("A99", None, True),
    ("AR", None, True),
    ("AR/AE", None, True),
    ("VE", "COASTAL FLOODPLAIN", True),
    ("", None, True),
]

# Source data is not always clean.
CASE_AND_WHITESPACE = [
    (" x ", "AREA OF MINIMAL FLOOD HAZARD", False),
    ("d", None, False),
    ("Area Not Included", None, False),
    (" AREA NOT INCLUDED ", None, False),
    ("ae", "floodway", True),
    ("open water", None, True),
]

ALL_ROWS = ENGINEERING_TABLE + UNLISTED + CASE_AND_WHITESPACE


def _is_excluded(fld_zone, zone_subty):
    """Evaluate the generated SQL predicate on one floodland row."""
    conn = sqlite3.connect(":memory:")
    conn.execute("CREATE TABLE floodland (fld_zone TEXT, zone_subty TEXT)")
    conn.execute("INSERT INTO floodland VALUES (?, ?)", (fld_zone, zone_subty))
    sql = f"SELECT COUNT(*) FROM floodland f WHERE {excluded_flood_zone_sql('f.fld_zone')}"
    return conn.execute(sql).fetchone()[0] == 1


@pytest.mark.parametrize("fld_zone,zone_subty,excluded", ALL_ROWS)
def test_sql_predicate_matches_table(fld_zone, zone_subty, excluded):
    assert _is_excluded(fld_zone, zone_subty) is excluded


def test_null_zone_is_not_excluded():
    assert _is_excluded(None, None) is False


def test_sql_predicate_uses_given_column():
    sql = excluded_flood_zone_sql("f.fld_zone")
    assert "f.fld_zone IS NOT NULL" in sql
    assert "UPPER(TRIM(f.fld_zone))" in sql


def test_clip_project_floodlands_filters_with_policy():
    from app.api.v1 import processed_aoi

    db = MagicMock()
    db.execute.return_value.scalar.return_value = {"type": "FeatureCollection", "features": []}

    @contextmanager
    def fake_conn():
        yield db

    with patch.object(processed_aoi, "get_db_connection_with_retry", fake_conn), patch.object(
        processed_aoi.section_data_source_resolver, "get_table_sync", return_value="public.floodland"
    ):
        processed_aoi.clip_project_floodlands("00")

    sql = str(db.execute.call_args_list[-1].args[0])
    assert excluded_flood_zone_sql("f.fld_zone") in sql
    assert "f.fld_zone != 'D'" not in sql


@pytest.mark.parametrize(
    "module_path",
    [
        "app.api.v1.processed_aoi",
        "app.api.v1.endpoints.geoprocessing",
        "app.api.v1.endpoints.parcel_analysis",
    ],
)
def test_floodland_queries_use_shared_policy(module_path):
    import importlib

    source = inspect.getsource(importlib.import_module(module_path))
    assert "excluded_flood_zone_sql(" in source
    assert "fld_zone NOT LIKE 'X%'" not in source
    assert "fld_zone != 'D'" not in source
