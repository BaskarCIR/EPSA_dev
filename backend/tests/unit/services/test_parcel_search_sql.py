"""Tests for staged parcel-search job SQL builders."""

from app.services.parcel_search_sql import (
    build_parcel_search_geom_page_sql,
    build_parcel_search_hc_enrichment_sql,
    build_parcel_search_job_filter_sql,
)

TABLES = {
    "parcels": "public.us_parcels",
    "transmission": "public.transmission_lines",
    "substations": "public.us_substations",
    "distribution": "public.us_distribution_lines_leadgen",
}


def _sql(statement) -> str:
    return str(statement).lower()


def test_job_filter_sql_uses_staged_infra_ctes_without_lateral():
    sql = _sql(
        build_parcel_search_job_filter_sql(
            TABLES,
            tx_active=True,
            ss_active=True,
            hc_active=True,
        )
    )
    assert "tx_in as" in sql
    assert "ss_in as" in sql
    assert "hc_in as" not in sql
    assert "parcels_in_county" in sql
    assert "parcels_acreage" in sql
    assert "parcels_tx as" in sql
    assert "parcels_ss as" in sql
    assert "parcels_hc as" in sql
    assert "us_distribution_lines_leadgen" in sql
    assert "join lateral" not in sql


def test_job_filter_sql_skips_infra_when_disabled():
    sql = _sql(
        build_parcel_search_job_filter_sql(
            TABLES,
            tx_active=False,
            ss_active=False,
            hc_active=False,
        )
    )
    assert "tx_in as" not in sql
    assert "join lateral" not in sql
    assert "null::double precision as hosting_capacity_kw" in sql


def test_hc_enrichment_sql_uses_lateral_per_page():
    sql = _sql(build_parcel_search_hc_enrichment_sql(TABLES))
    assert "join lateral" in sql
    assert "objectid = any" in sql
    assert "us_distribution_lines_leadgen" in sql


def test_geom_page_sql_uses_objectid_any():
    sql = _sql(build_parcel_search_geom_page_sql("public.us_parcels"))
    assert "objectid = any" in sql
    assert "st_asgeojson" in sql
    assert "st_simplifypreservetopology" in sql
