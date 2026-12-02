"""Incremental filter audit for parcel search jobs (streamed via SSE)."""

from __future__ import annotations

import logging
import time
from typing import Any, Dict, List, Optional

from sqlalchemy import text

from app.services.database_service import database_service
from app.services.parcel_search_job_service import parcel_search_job_service
from app.services.parcel_search_job_timing import record_audit_stage, record_audit_total
from app.services.section_data_source_resolver import section_data_source_resolver

logger = logging.getLogger(__name__)

METERS_PER_DEGREE = 111_320.0
AUDIT_STAGE_TIMEOUT_MS = 90_000


def resolve_parcel_search_tables(country_code: str = "US") -> Dict[str, str]:
    return {
        "parcels": section_data_source_resolver.get_table_sync(
            country_code, "land_ownership_details", "parcels"
        ),
        "transmission": section_data_source_resolver.get_table_sync(
            country_code, "electrical", "transmission_lines"
        ),
        "substations": section_data_source_resolver.get_table_sync(
            country_code, "electrical", "substations"
        ),
        "distribution": section_data_source_resolver.get_table_sync(
            country_code, "electrical", "distribution_lines_leadgen"
        ),
    }


def _hc_capacity_predicate(alias: str = "d") -> str:
    return f"""(
      {alias}."Hosting_capacity_Kw" BETWEEN :hc_min_kw AND :hc_max_kw
      OR {alias}."Hosting_capacity_Kw" IS NULL
    )"""


def _audit_predicates(
    tables: Dict[str, str],
    *,
    tx_active: bool,
    ss_active: bool,
    hc_active: bool,
) -> Dict[str, str]:
    transmission_table = tables["transmission"]
    substations_table = tables["substations"]
    distribution_table = tables["distribution"]
    hc_capacity = _hc_capacity_predicate("d")

    tx_coverage = "FALSE"
    tx_match = "TRUE"
    if tx_active:
        tx_coverage = f"""EXISTS (
          SELECT 1 FROM {transmission_table} t
          WHERE t.geom && b.bbox AND ST_Intersects(t.geom, b.bbox)
            AND (t.voltage BETWEEN :tx_min_kv AND :tx_max_kv OR t.voltage IS NULL)
        )"""
        tx_match = f"""EXISTS (
          SELECT 1 FROM {transmission_table} t
          WHERE t.geom && ST_Expand(p.geom, :tx_buf_deg)
            AND ST_DWithin(p.geom, t.geom, :tx_buf_deg)
            AND (t.voltage BETWEEN :tx_min_kv AND :tx_max_kv OR t.voltage IS NULL)
        )"""

    ss_coverage = "FALSE"
    ss_match = "TRUE"
    if ss_active:
        ss_voltage = """(
          (
            COALESCE(s.min_volt, s.max_volt) <= :ss_max_kv
            AND COALESCE(s.max_volt, s.min_volt) >= :ss_min_kv
          )
          OR (s.min_volt IS NULL AND s.max_volt IS NULL)
        )"""
        ss_coverage = f"""EXISTS (
          SELECT 1 FROM {substations_table} s
          WHERE s.geom && b.bbox AND ST_Intersects(s.geom, b.bbox)
            AND {ss_voltage}
        )"""
        ss_match = f"""EXISTS (
          SELECT 1 FROM {substations_table} s
          WHERE s.geom && ST_Expand(p.geom, :ss_buf_deg)
            AND ST_DWithin(p.geom, s.geom, :ss_buf_deg)
            AND {ss_voltage}
        )"""

    hc_coverage = "FALSE"
    hc_match = "TRUE"
    if hc_active:
        hc_coverage = f"""EXISTS (
          SELECT 1 FROM {distribution_table} d
          WHERE d.geom && b.bbox AND ST_Intersects(d.geom, b.bbox)
            AND {hc_capacity}
        )"""
        hc_match = f"""EXISTS (
          SELECT 1 FROM {distribution_table} d
          WHERE d.geom && ST_Expand(p.geom, :hc_buf_deg)
            AND ST_DWithin(p.geom, d.geom, :hc_buf_deg)
            AND {hc_capacity}
        )"""

    return {
        "tx_coverage": tx_coverage,
        "tx_match": tx_match,
        "ss_coverage": ss_coverage,
        "ss_match": ss_match,
        "hc_coverage": hc_coverage,
        "hc_match": hc_match,
    }


def _build_count_sql(parcels_table: str, where_clause: str) -> text:
    return text(
        f"""
        WITH boundary_geom AS (
          SELECT ST_SetSRID(ST_GeomFromGeoJSON(CAST(:boundary AS text)), 4326) AS bbox
        )
        SELECT count(*)::bigint AS cnt
        FROM {parcels_table} p, boundary_geom b
        WHERE p.geom && b.bbox
          AND ST_Intersects(p.geom, b.bbox)
          AND ({where_clause})
        """
    )


def _build_coverage_sql(tables: Dict[str, str], preds: Dict[str, str]) -> text:
    return text(
        f"""
        WITH boundary_geom AS (
          SELECT ST_SetSRID(ST_GeomFromGeoJSON(CAST(:boundary AS text)), 4326) AS bbox
        )
        SELECT
          {preds['tx_coverage']} AS tx_has_data,
          {preds['ss_coverage']} AS ss_has_data,
          {preds['hc_coverage']} AS hc_has_data
        FROM boundary_geom b
        """
    )


def _build_filter_summary(
    *,
    initial_count: int,
    stage_definitions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    current_count = initial_count
    stopped = False
    steps = []
    for stage in stage_definitions:
        if stopped:
            status = "stopped"
            after_count = current_count
            reason = "No parcels remaining"
            metrics = None
        elif not stage["active"]:
            status = "skipped"
            after_count = current_count
            reason = "Filter not enabled"
            metrics = None
        elif not stage["has_data"]:
            status = "skipped"
            after_count = current_count
            reason = stage["reason"]
            metrics = stage["metrics"]
        else:
            status = "applied"
            after_count = stage["count"]
            reason = None
            metrics = stage["metrics"]

        steps.append(
            {
                "key": stage["key"],
                "label": stage["label"],
                "status": status,
                "beforeCount": current_count,
                "afterCount": after_count,
                "removedCount": current_count - after_count,
                "reason": reason,
                "metrics": metrics,
            }
        )
        current_count = after_count
        stopped = current_count == 0

    return {
        "initialCount": initial_count,
        "finalCount": current_count,
        "steps": steps,
    }


def _push_audit_step(job_id: str, step: Dict[str, Any], summary: Dict[str, Any]) -> None:
    meta = parcel_search_job_service.get_meta(job_id)
    if meta is None:
        return
    steps = list(meta.get("audit_steps") or [])
    steps.append(step)
    parcel_search_job_service.update_meta(
        job_id,
        audit_steps=steps,
        filter_summary=summary,
    )


def run_incremental_filter_audit(
    job_id: str,
    *,
    boundary_json: str,
    min_acres: Optional[float],
    max_acres: Optional[float],
    tx_enabled: bool,
    tx_buf_m: float,
    tx_min_kv: float,
    tx_max_kv: float,
    ss_enabled: bool,
    ss_buf_m: float,
    ss_min_kv: float,
    ss_max_kv: float,
    hc_enabled: bool,
    hc_buf_m: float,
    hc_min_kw: float,
    hc_max_kw: float,
    country_code: str = "US",
) -> None:
    """Run audit one stage at a time; push partial results to Redis for SSE."""
    audit_started = time.perf_counter()
    tx_active = tx_enabled and tx_buf_m > 0
    ss_active = ss_enabled and ss_buf_m > 0
    hc_active = hc_enabled and hc_buf_m > 0
    tables = resolve_parcel_search_tables(country_code)
    preds = _audit_predicates(
        tables, tx_active=tx_active, ss_active=ss_active, hc_active=hc_active
    )
    params = {
        "boundary": boundary_json,
        "min_acres": min_acres,
        "max_acres": max_acres,
        "tx_buf_deg": tx_buf_m / METERS_PER_DEGREE,
        "tx_min_kv": tx_min_kv,
        "tx_max_kv": tx_max_kv,
        "ss_buf_deg": ss_buf_m / METERS_PER_DEGREE,
        "ss_min_kv": ss_min_kv,
        "ss_max_kv": ss_max_kv,
        "hc_buf_deg": hc_buf_m / METERS_PER_DEGREE,
        "hc_min_kw": hc_min_kw,
        "hc_max_kw": hc_max_kw,
    }
    parcels_table = tables["parcels"]

    acreage_clause = """(
      (:min_acres IS NULL OR p.acres >= :min_acres)
      AND (:max_acres IS NULL OR p.acres <= :max_acres)
    )"""
    tx_clause = f"(NOT :tx_has_data OR ({preds['tx_match']}))"
    ss_clause = f"(NOT :ss_has_data OR ({preds['ss_match']}))"
    hc_clause = f"(NOT :hc_has_data OR ({preds['hc_match']}))"

    stage_queries = [
        ("acreage", acreage_clause),
        ("transmission", f"{acreage_clause} AND {tx_clause}"),
        ("substation", f"{acreage_clause} AND {tx_clause} AND {ss_clause}"),
        ("hosting_capacity", f"{acreage_clause} AND {tx_clause} AND {ss_clause} AND {hc_clause}"),
    ]

    try:
        with database_service.get_connection_with_retry() as session:
            session.execute(
                text(f"SET LOCAL statement_timeout = {AUDIT_STAGE_TIMEOUT_MS}")
            )

            t0 = time.perf_counter()
            coverage = session.execute(
                _build_coverage_sql(tables, preds), params
            ).mappings().one()
            record_audit_stage(job_id, "coverage", (time.perf_counter() - t0) * 1000)

            tx_has_data = bool(coverage["tx_has_data"])
            ss_has_data = bool(coverage["ss_has_data"])
            hc_has_data = bool(coverage["hc_has_data"])
            count_params = {
                **params,
                "tx_has_data": tx_has_data,
                "ss_has_data": ss_has_data,
                "hc_has_data": hc_has_data,
            }

            t0 = time.perf_counter()
            initial_count = int(
                session.execute(
                    _build_count_sql(parcels_table, "TRUE"), params
                ).scalar_one()
            )
            record_audit_stage(job_id, "initial", (time.perf_counter() - t0) * 1000)

            stage_definitions: List[Dict[str, Any]] = []

            for stage_key, where_clause in stage_queries:
                stage_started = time.perf_counter()
                try:
                    count = int(
                        session.execute(
                            _build_count_sql(parcels_table, where_clause),
                            count_params,
                        ).scalar_one()
                    )
                    record_audit_stage(
                        job_id, stage_key, (time.perf_counter() - stage_started) * 1000
                    )
                except Exception as stage_err:
                    logger.warning(
                        "Parcel search job %s audit stage %s failed: %s",
                        job_id,
                        stage_key,
                        stage_err,
                    )
                    count = (
                        stage_definitions[-1]["_count"]
                        if stage_definitions
                        else initial_count
                    )

                if stage_key == "acreage":
                    stage_def = {
                        "key": "acreage",
                        "label": "Acreage",
                        "active": min_acres is not None or max_acres is not None,
                        "has_data": True,
                        "count": count,
                        "reason": None,
                        "metrics": {"minAcres": min_acres, "maxAcres": max_acres},
                    }
                elif stage_key == "transmission":
                    stage_def = {
                        "key": "transmission",
                        "label": "Transmission Lines",
                        "active": tx_active,
                        "has_data": tx_has_data,
                        "count": count,
                        "reason": "No transmission line data in EPSA for this county - filter not applied",
                        "metrics": {
                            "bufferMiles": tx_buf_m / 1609.34,
                            "minKv": tx_min_kv,
                            "maxKv": tx_max_kv,
                        },
                    }
                elif stage_key == "substation":
                    stage_def = {
                        "key": "substation",
                        "label": "Substations",
                        "active": ss_active,
                        "has_data": ss_has_data,
                        "count": count,
                        "reason": "No substation data in EPSA for this county - filter not applied",
                        "metrics": {
                            "bufferMiles": ss_buf_m / 1609.34,
                            "minKv": ss_min_kv,
                            "maxKv": ss_max_kv,
                        },
                    }
                else:
                    stage_def = {
                        "key": "hosting_capacity",
                        "label": "Hosting Capacity",
                        "active": hc_active,
                        "has_data": hc_has_data,
                        "count": count,
                        "reason": "No distribution line data in EPSA for this county - filter not applied",
                        "metrics": {
                            "bufferMiles": hc_buf_m / 1609.34,
                            "minKw": hc_min_kw,
                            "maxKw": hc_max_kw,
                        },
                    }

                stage_def["_count"] = count
                stage_definitions.append(stage_def)
                summary = _build_filter_summary(
                    initial_count=initial_count,
                    stage_definitions=[
                        {k: v for k, v in s.items() if k != "_count"}
                        for s in stage_definitions
                    ],
                )
                if summary["steps"]:
                    _push_audit_step(job_id, summary["steps"][-1], summary)

        parcel_search_job_service.update_meta(job_id, audit_complete=True)
        logger.info(
            "Parcel search job %s incremental audit complete (%d steps)",
            job_id,
            len(stage_definitions),
        )
    except Exception as exc:
        logger.warning("Parcel search job %s incremental audit failed: %s", job_id, exc)
    finally:
        record_audit_total(job_id, (time.perf_counter() - audit_started) * 1000)
