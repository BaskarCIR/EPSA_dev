"""SQL builders for parcel-search jobs (staged filter + geometry pages)."""

from typing import Dict

from sqlalchemy import text


def _hc_capacity_predicate(alias: str = "d") -> str:
    return f"""(
      {alias}."Hosting_capacity_Kw" BETWEEN :hc_min_kw AND :hc_max_kw
      OR {alias}."Hosting_capacity_Kw" IS NULL
    )"""


def build_parcel_search_job_filter_sql(
    tables: Dict[str, str],
    *,
    tx_active: bool,
    ss_active: bool,
    hc_active: bool,
):
    """Staged filter returning scalar ids only — no LATERAL (enriched per geom page)."""
    parcels_table = tables["parcels"]
    transmission_table = tables["transmission"]
    substations_table = tables["substations"]
    distribution_table = tables["distribution"]
    hc_capacity = _hc_capacity_predicate("d")

    tx_in_cte = ""
    ss_in_cte = ""
    if tx_active:
        tx_in_cte = f"""
        tx_in AS (
          SELECT t.geom
          FROM {transmission_table} t, boundary_geom b
          WHERE t.geom && ST_Expand(b.bbox, :tx_buf_deg)
            AND (t.voltage BETWEEN :tx_min_kv AND :tx_max_kv OR t.voltage IS NULL)
        ),"""
    if ss_active:
        ss_voltage = """(
          (
            COALESCE(s.min_volt, s.max_volt) <= :ss_max_kv
            AND COALESCE(s.max_volt, s.min_volt) >= :ss_min_kv
          )
          OR (s.min_volt IS NULL AND s.max_volt IS NULL)
        )"""
        ss_in_cte = f"""
        ss_in AS (
          SELECT s.geom
          FROM {substations_table} s, boundary_geom b
          WHERE s.geom && ST_Expand(b.bbox, :ss_buf_deg)
            AND {ss_voltage}
        ),"""

    if tx_active:
        tx_step = """
        parcels_tx AS (
          SELECT pa.*
          FROM parcels_acreage pa
          WHERE EXISTS (
            SELECT 1 FROM tx_in t
            WHERE t.geom && ST_Expand(pa.geom, :tx_buf_deg)
              AND ST_DWithin(pa.geom, t.geom, :tx_buf_deg)
          )
        )"""
    else:
        tx_step = "parcels_tx AS (SELECT pa.* FROM parcels_acreage pa)"

    if ss_active:
        ss_step = """
        parcels_ss AS (
          SELECT pt.*
          FROM parcels_tx pt
          WHERE EXISTS (
            SELECT 1 FROM ss_in s
            WHERE s.geom && ST_Expand(pt.geom, :ss_buf_deg)
              AND ST_DWithin(pt.geom, s.geom, :ss_buf_deg)
          )
        )"""
    else:
        ss_step = "parcels_ss AS (SELECT pt.* FROM parcels_tx pt)"

    if hc_active:
        hc_step = f"""
        parcels_hc AS (
          SELECT ps.*
          FROM parcels_ss ps
          WHERE EXISTS (
            SELECT 1
            FROM {distribution_table} d
            WHERE d.geom && ST_Expand(ps.geom, :hc_buf_deg)
              AND ST_DWithin(ps.geom, d.geom, :hc_buf_deg)
              AND {hc_capacity}
          )
        )"""
    else:
        hc_step = "parcels_hc AS (SELECT ps.* FROM parcels_ss ps)"

    final_select = """
        SELECT
          ph.objectid,
          ph.acres,
          ph.owner_name,
          NULL::double precision AS hosting_capacity_kw,
          NULL::text AS dist_owner_name
        FROM parcels_hc ph
        ORDER BY ph.objectid ASC
        """

    return text(
        f"""
        WITH boundary_geom AS (
          SELECT ST_SetSRID(ST_GeomFromGeoJSON(CAST(:boundary AS text)), 4326) AS bbox
        ),
        parcels_in_county AS (
          SELECT p.objectid, p.acres, p.geom, p.owner_name
          FROM {parcels_table} p, boundary_geom b
          WHERE p.geom && b.bbox
            AND ST_Intersects(p.geom, b.bbox)
        ),
        parcels_acreage AS (
          SELECT pc.*
          FROM parcels_in_county pc
          WHERE (:min_acres IS NULL OR pc.acres >= :min_acres)
            AND (:max_acres IS NULL OR pc.acres <= :max_acres)
        ),
        {tx_in_cte}
        {ss_in_cte}
        {tx_step},
        {ss_step},
        {hc_step}
        {final_select}
        """
    )


def build_parcel_search_hc_enrichment_sql(
    tables: Dict[str, str],
) -> text:
    """Nearest hosting-capacity line for a page of objectids (LATERAL once per page)."""
    parcels_table = tables["parcels"]
    distribution_table = tables["distribution"]
    hc_capacity = _hc_capacity_predicate("d")
    return text(
        f"""
        SELECT
          p.objectid,
          nearest.hosting_capacity_kw,
          nearest.dist_owner_name
        FROM {parcels_table} p
        LEFT JOIN LATERAL (
          SELECT
            d."Hosting_capacity_Kw" AS hosting_capacity_kw,
            d.owner_name AS dist_owner_name
          FROM {distribution_table} d
          WHERE d.geom && ST_Expand(p.geom, :hc_buf_deg)
            AND ST_DWithin(p.geom, d.geom, :hc_buf_deg)
            AND {hc_capacity}
          ORDER BY d.geom <-> p.geom
          LIMIT 1
        ) nearest ON TRUE
        WHERE p.objectid = ANY(:objectids)
        ORDER BY p.objectid ASC
        """
    )


def build_parcel_search_geom_page_sql(parcels_table: str):
    """Fetch simplified geometry for a page of objectids."""
    return text(
        f"""
        SELECT
          p.objectid,
          ST_AsGeoJSON(
            ST_ReducePrecision(
              ST_SimplifyPreserveTopology(p.geom, 0.0001),
              0.000001
            )
          )::json AS geometry
        FROM {parcels_table} p
        WHERE p.objectid = ANY(:objectids)
        ORDER BY p.objectid ASC
        """
    )
