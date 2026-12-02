"""Regression tests for index-backed parcel-search SQL construction."""

from unittest.mock import MagicMock, patch

from app.api.v1.endpoints.geoprocessing import (
    _build_filter_audit_sql,
    _build_parcel_search_sql,
    _compute_filter_audit,
)


TABLES = {
    "parcels": "public.us_parcels",
    "transmission": "public.transmission_lines",
    "substations": "public.us_substations",
    "distribution": "public.us_distribution_lines_leadgen",
}


def _sql(statement) -> str:
    return str(statement).lower()


def test_hc_search_filters_with_exists_and_enriches_after_limit():
    sql = _sql(
        _build_parcel_search_sql(
            TABLES,
            tx_active=False,
            ss_active=False,
            hc_active=True,
            include_total_count=True,
        )
    )

    assert sql.count("public.us_distribution_lines_leadgen") == 2
    assert "and exists" in sql
    assert "join lateral" in sql
    assert "order by d.geom <-> l.geom" in sql
    assert "from limited l" in sql
    assert "hc_in_boundary" not in sql
    assert "count(*) over()" not in sql
    assert "filtered_parcels" in sql
    assert sql.index("filtered_parcels") < sql.index("limited")
    assert sql.index("limited") < sql.index("join lateral")


def test_disabled_filters_do_not_add_infrastructure_scans():
    sql = _sql(
        _build_parcel_search_sql(
            TABLES,
            tx_active=False,
            ss_active=False,
            hc_active=False,
            include_total_count=False,
        )
    )

    assert "public.transmission_lines" not in sql
    assert "public.us_substations" not in sql
    assert "public.us_distribution_lines_leadgen" not in sql
    assert "count(*) over()" not in sql
    assert "join lateral" not in sql
    assert "null::double precision as hosting_capacity_kw" in sql


def test_total_count_uses_filtered_set_not_window():
    sql = _sql(
        _build_parcel_search_sql(
            TABLES,
            tx_active=False,
            ss_active=False,
            hc_active=True,
            include_total_count=True,
        )
    )

    assert "select count(*)::bigint from filtered_parcels" in sql
    assert "count(*) over()" not in sql


def test_audit_is_one_statement_with_direct_spatial_probes():
    sql = _sql(
        _build_filter_audit_sql(
            TABLES,
            tx_active=True,
            ss_active=True,
            hc_active=True,
        )
    )

    assert "tx_in_boundary" not in sql
    assert "ss_in_boundary" not in sql
    assert "hc_in_boundary" not in sql
    assert "filter (where" in sql
    assert "st_dwithin(p.geom, d.geom, :hc_buf_deg)" in sql


def test_filter_audit_preserves_skipped_and_cumulative_stage_semantics():
    row = {
        "initial_count": 100,
        "acreage_count": 80,
        "tx_count": 80,
        "ss_count": 50,
        "hc_count": 20,
        "tx_has_data": False,
        "ss_has_data": True,
        "hc_has_data": True,
    }
    mapping_result = MagicMock()
    mapping_result.mappings.return_value.one.return_value = row
    session = MagicMock()
    session.execute.return_value = mapping_result

    with patch(
        "app.api.v1.endpoints.geoprocessing._resolve_parcel_search_tables",
        return_value=TABLES,
    ):
        summary = _compute_filter_audit(
            session=session,
            boundary_json='{"type":"Polygon","coordinates":[]}',
            min_acres=10,
            max_acres=200,
            tx_enabled=True,
            tx_buf_m=1609.34,
            tx_min_kv=0,
            tx_max_kv=1000,
            ss_enabled=True,
            ss_buf_m=1609.34,
            ss_min_kv=0,
            ss_max_kv=1000,
            hc_enabled=True,
            hc_buf_m=1609.34,
            hc_min_kw=100,
            hc_max_kw=100_000_000,
        )

    assert session.execute.call_count == 1
    assert summary["initialCount"] == 100
    assert summary["finalCount"] == 20
    assert [step["status"] for step in summary["steps"]] == [
        "applied",
        "skipped",
        "applied",
        "applied",
    ]
    assert [step["afterCount"] for step in summary["steps"]] == [80, 80, 50, 20]
