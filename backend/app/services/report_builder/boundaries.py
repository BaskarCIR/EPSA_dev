"""Administrative boundaries for report maps, from EPSA's own PostGIS tables.

State outlines come from the permitting ``state_boundary`` table and county
outlines from the county-sentiment ``boundary`` table (the same tables the
rest of EPSA uses), resolved through ``section_data_source_resolver``.
"""

from __future__ import annotations

import json
from typing import Literal, Optional

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.section_data_source_resolver import assert_safe_qualified_table, section_data_source_resolver

Level = Literal["state", "county"]

# Simplification tolerance in degrees: invisible at the scale each map is drawn
# (a whole state; a whole county) and keeps responses small (Texas ~85 KB, a county ~5 KB).
_TOLERANCE = {"state": 0.002, "county": 0.0002}


def _tables(country_code: str = "US") -> tuple[str, str]:
    state = section_data_source_resolver.get_table_sync(country_code, "permitting", "state_boundary")
    county = section_data_source_resolver.get_table_sync(country_code, "county_sentiment_analysis", "boundary")
    return assert_safe_qualified_table(state), assert_safe_qualified_table(county)


def _county_base_name(name: str) -> str:
    base = name.strip()
    for suffix in (" county", " parish", " borough", " census area", " municipality"):
        if base.lower().endswith(suffix):
            return base[: -len(suffix)].strip()
    return base


def boundary_geojson(db: Session, level: Level, state: str, county: Optional[str] = None) -> dict:
    """GeoJSON FeatureCollection with the state, or the county within the state (empty if not found)."""
    state_table, county_table = _tables()
    tolerance = _TOLERANCE[level]
    if level == "state":
        sql = text(
            f"""
            SELECT name, state_code,
                   ST_AsGeoJSON(ST_SimplifyPreserveTopology(geometry, :tol), 5) AS geojson
            FROM {state_table}
            WHERE UPPER(state_code) = UPPER(:state)
            """
        )
        rows = db.execute(sql, {"tol": tolerance, "state": state.strip()}).fetchall()
        features = [
            {"type": "Feature", "properties": {"name": r[0], "state": r[1]}, "geometry": json.loads(r[2])}
            for r in rows
            if r[2]
        ]
    else:
        sql = text(
            f"""
            SELECT county_name, state_abbreviation, state_name,
                   ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, :tol), 6) AS geojson
            FROM {county_table}
            WHERE UPPER(state_abbreviation) = UPPER(:state)
              AND (LOWER(county_name) = LOWER(:county) OR LOWER(county_name) = LOWER(:county_full))
            """
        )
        base = _county_base_name(county or "")
        rows = db.execute(
            sql, {"tol": tolerance, "state": state.strip(), "county": base, "county_full": f"{base} County"}
        ).fetchall()
        features = [
            {
                "type": "Feature",
                "properties": {"name": r[0], "state": r[1], "state_name": r[2]},
                "geometry": json.loads(r[3]),
            }
            for r in rows
            if r[3]
        ]
    return {"type": "FeatureCollection", "features": features}


__all__ = ["boundary_geojson", "Level"]
