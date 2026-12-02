"""DB integration: the flood zone policy predicate evaluated by Postgres (issue #133).

Uses an inline VALUES list, so it reads no tables and writes nothing.
"""

import os

import pytest
from sqlalchemy import text

from app.services.flood_zone_policy import excluded_flood_zone_sql

pytestmark = pytest.mark.integration

# (fld_zone, excluded)
ZONES = [
    ("A", True), ("AE", True), ("AH", True), ("AO", True), ("V", True), ("VE", True),
    ("OPEN WATER", True), ("A99", True), ("AR", True), ("", True),
    ("X", False), (" x ", False), ("D", False),
    ("AREA NOT INCLUDED", False), ("Area Not Included", False),
    (None, False),
]


@pytest.mark.skipif(
    (os.getenv("EPSA_RUN_DB_TESTS") or "").strip().lower() not in {"1", "true", "yes", "y", "on"},
    reason="Set EPSA_RUN_DB_TESTS=1 to run Postgres integration tests",
)
def test_postgres_evaluates_predicate_like_table():
    from app.core.database import engine

    values = ", ".join(f"({i}, CAST(:z{i} AS TEXT))" for i in range(len(ZONES)))
    sql = text(
        f"SELECT id FROM (VALUES {values}) AS f(id, fld_zone) "
        f"WHERE {excluded_flood_zone_sql('f.fld_zone')} ORDER BY id"
    )
    with engine.connect() as conn:
        selected = {r[0] for r in conn.execute(sql, {f"z{i}": z for i, (z, _) in enumerate(ZONES)})}

    assert selected == {i for i, (_, excluded) in enumerate(ZONES) if excluded}
