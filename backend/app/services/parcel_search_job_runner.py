"""Parcel search job execution: filter once, Redis pages, geometry batches."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import time
from typing import Any, AsyncIterator, Dict, List, Optional

from sqlalchemy import text

from app.services.database_service import database_service
from app.services.parcel_search_job_service import (
    JOB_STATUS_COMPLETE,
    JOB_STATUS_FAILED,
    JOB_STATUS_FILTERING,
    JOB_STATUS_STREAMING,
    PARCEL_SEARCH_JOB_TTL_SEC,
    PARCEL_SEARCH_MAX_STREAM_PARCELS,
    PARCEL_SEARCH_PAGE_SIZE,
    parcel_search_job_service,
)
from app.services.parcel_search_job_timing import (
    log_job_timing,
    record_filter,
    record_geom_page,
    record_hc_enrich,
    record_stream,
)
from app.services.parcel_search_sql import (
    build_parcel_search_geom_page_sql,
    build_parcel_search_hc_enrichment_sql,
    build_parcel_search_job_filter_sql,
)

import os

logger = logging.getLogger(__name__)

# Filter can take several minutes on large counties with infra filters enabled.
PARCEL_SEARCH_FILTER_TIMEOUT_MS = int(
    os.getenv("PARCEL_SEARCH_FILTER_TIMEOUT_MS", "300000")
)
GEOM_PAGE_CONCURRENCY = 6
# SSE client wait must exceed filter timeout (filter ms / 1000 + buffer).
STREAM_WAIT_TIMEOUT_SEC = float(
    os.getenv("PARCEL_SEARCH_STREAM_WAIT_SEC", "330")
)
# After geom batches, wait for incremental audit thread to finish before SSE complete.
AUDIT_TAIL_WAIT_SEC = float(
    os.getenv("PARCEL_SEARCH_AUDIT_TAIL_WAIT_SEC", "120")
)


def _row_to_scalar(row: Any) -> Dict[str, Any]:
    return {
        "objectid": int(row["objectid"]),
        "acres": float(row["acres"]) if row["acres"] is not None else None,
        "owner_name": row["owner_name"],
        "hosting_capacity_kw": (
            float(row["hosting_capacity_kw"])
            if row["hosting_capacity_kw"] is not None
            else None
        ),
        "dist_owner_name": row["dist_owner_name"],
    }


def _features_from_page(
    scalars: List[Dict[str, Any]], geom_rows: List[Any]
) -> List[Dict[str, Any]]:
    geom_by_id = {int(r["objectid"]): r["geometry"] for r in geom_rows}
    features = []
    for row in scalars:
        oid = int(row["objectid"])
        geometry = geom_by_id.get(oid)
        if geometry is None:
            continue
        features.append(
            {
                "type": "Feature",
                "id": oid,
                "geometry": geometry,
                "properties": {
                    "objectid": oid,
                    "acres": row.get("acres"),
                    "owner_name": row.get("owner_name"),
                    "hosting_capacity_kw": row.get("hosting_capacity_kw"),
                    "dist_owner_name": row.get("dist_owner_name"),
                },
            }
        )
    return features


def _sanitize_job_error(exc: Exception) -> str:
    msg = str(exc)
    if "QueryCanceled" in msg or "statement timeout" in msg.lower():
        return (
            "Parcel search timed out for this county and filter combination. "
            "Try narrowing filters or reducing buffer distances."
        )
    if len(msg) > 400:
        return msg[:400] + "..."
    return msg


def _enrich_hc_scalars(
    *,
    tables: Dict[str, str],
    scalars: List[Dict[str, Any]],
    hc_params: Dict[str, Any],
    job_id: Optional[str] = None,
    page_index: Optional[int] = None,
) -> List[Dict[str, Any]]:
    if not scalars:
        return scalars
    objectids = [int(r["objectid"]) for r in scalars]
    sql = build_parcel_search_hc_enrichment_sql(tables)
    enrich_started = time.perf_counter()
    with database_service.get_connection_with_retry() as session:
        rows = session.execute(sql, {**hc_params, "objectids": objectids}).fetchall()
    if job_id is not None and page_index is not None:
        record_hc_enrich(
            job_id, page_index, (time.perf_counter() - enrich_started) * 1000
        )
    hc_by_id: Dict[int, Any] = {}
    for r in rows:
        mapping = r._mapping if hasattr(r, "_mapping") else r
        hc_by_id[int(mapping["objectid"])] = mapping
    enriched = []
    for row in scalars:
        oid = int(row["objectid"])
        hc_row = hc_by_id.get(oid)
        merged = dict(row)
        if hc_row is not None:
            kw = hc_row.get("hosting_capacity_kw")
            merged["hosting_capacity_kw"] = float(kw) if kw is not None else None
            merged["dist_owner_name"] = hc_row.get("dist_owner_name")
        enriched.append(merged)
    return enriched


def run_filter_job(
    job_id: str,
    *,
    boundary_json: str,
    tables: Dict[str, str],
    params: Dict[str, Any],
    tx_active: bool,
    ss_active: bool,
    hc_active: bool,
    filter_summary: Optional[Dict[str, Any]] = None,
) -> None:
    """Execute staged filter SQL once and write scalar pages to Redis."""
    service = parcel_search_job_service
    service.update_meta(job_id, status=JOB_STATUS_FILTERING)

    sql = build_parcel_search_job_filter_sql(
        tables,
        tx_active=tx_active,
        ss_active=ss_active,
        hc_active=hc_active,
    )

    page_index = 0
    page_buffer: List[Dict[str, Any]] = []
    total_count = 0
    filter_started = time.perf_counter()

    try:
        with database_service.get_connection_with_retry() as session:
            session.execute(
                text(f"SET LOCAL statement_timeout = {PARCEL_SEARCH_FILTER_TIMEOUT_MS}")
            )
            result = session.execute(sql, {**params, "boundary": boundary_json})
            while True:
                rows = result.fetchmany(PARCEL_SEARCH_PAGE_SIZE)
                if not rows:
                    break
                for row in rows:
                    mapping = row._mapping if hasattr(row, "_mapping") else row
                    page_buffer.append(_row_to_scalar(mapping))
                    total_count += 1
                    if len(page_buffer) >= PARCEL_SEARCH_PAGE_SIZE:
                        service.write_page(job_id, page_index, page_buffer)
                        page_index += 1
                        page_buffer = []
            if page_buffer:
                service.write_page(job_id, page_index, page_buffer)
                page_index += 1

        record_filter(job_id, (time.perf_counter() - filter_started) * 1000)
        pages_total = page_index
        service.update_meta(
            job_id,
            status=JOB_STATUS_STREAMING,
            total_count=total_count,
            pages_total=pages_total,
            pages_written=pages_total,
            filter_summary=filter_summary,
            error=None,
        )
        logger.info(
            "Parcel search job %s filter complete: %s parcels, %s pages",
            job_id,
            total_count,
            pages_total,
        )
    except Exception as exc:
        record_filter(job_id, (time.perf_counter() - filter_started) * 1000)
        logger.exception("Parcel search filter job %s failed", job_id)
        service.update_meta(
            job_id,
            status=JOB_STATUS_FAILED,
            error=_sanitize_job_error(exc),
        )
        raise


def fetch_geom_page(
    *,
    job_id: Optional[str] = None,
    page_index: Optional[int] = None,
    tables: Dict[str, str],
    scalars: List[Dict[str, Any]],
    hc_active: bool = False,
    hc_params: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    if not scalars:
        return []
    working_scalars = scalars
    if hc_active and hc_params:
        working_scalars = _enrich_hc_scalars(
            tables=tables,
            scalars=scalars,
            hc_params=hc_params,
            job_id=job_id,
            page_index=page_index,
        )
    objectids = [int(r["objectid"]) for r in working_scalars]
    parcels_table = tables["parcels"]
    sql = build_parcel_search_geom_page_sql(parcels_table)
    geom_started = time.perf_counter()
    with database_service.get_connection_with_retry() as session:
        rows = session.execute(sql, {"objectids": objectids}).fetchall()
    if job_id is not None and page_index is not None:
        record_geom_page(
            job_id, page_index, (time.perf_counter() - geom_started) * 1000
        )
    geom_rows = [r._mapping if hasattr(r, "_mapping") else r for r in rows]
    return _features_from_page(working_scalars, geom_rows)


def max_pages_to_stream(pages_total: int, page_size: int = PARCEL_SEARCH_PAGE_SIZE) -> int:
    cap = math.ceil(PARCEL_SEARCH_MAX_STREAM_PARCELS / page_size)
    return min(pages_total, cap)


def _audit_events_from_meta(meta: Dict[str, Any], last_idx: int) -> tuple[List[str], int]:
    """Build SSE lines for newly completed audit steps."""
    lines: List[str] = []
    steps = meta.get("audit_steps") or []
    summary = meta.get("filter_summary")
    while last_idx < len(steps):
        payload: Dict[str, Any] = {
            "type": "filter_audit_step",
            "step": steps[last_idx],
            "step_index": last_idx,
            "steps_total": 4,
        }
        if summary:
            payload["initialCount"] = summary.get("initialCount")
            payload["finalCount"] = summary.get("finalCount")
            payload["filter_summary"] = summary
        lines.append(f"data: {json.dumps(payload)}\n\n")
        last_idx += 1
    return lines, last_idx


async def _collect_audit_tail(
    job_id: str,
    last_audit_idx: int,
    audit_complete_emitted: bool,
) -> tuple[List[str], int, bool]:
    """Poll for remaining audit steps; include filter_audit_complete when audit finishes."""
    deadline = time.monotonic() + AUDIT_TAIL_WAIT_SEC
    idx = last_audit_idx
    emitted = audit_complete_emitted
    out: List[str] = []

    while time.monotonic() < deadline:
        meta = parcel_search_job_service.get_meta(job_id)
        if meta is None:
            break

        lines, idx = _audit_events_from_meta(meta, idx)
        out.extend(lines)

        if meta.get("audit_complete") and meta.get("filter_summary"):
            if not emitted:
                out.append(
                    f"data: {json.dumps({'type': 'filter_audit_complete', 'filter_summary': meta.get('filter_summary')})}\n\n"
                )
                emitted = True
            break

        await asyncio.sleep(0.25)
    else:
        meta = parcel_search_job_service.get_meta(job_id)
        if meta:
            lines, idx = _audit_events_from_meta(meta, idx)
            out.extend(lines)
            if (
                meta.get("audit_complete")
                and meta.get("filter_summary")
                and not emitted
            ):
                out.append(
                    f"data: {json.dumps({'type': 'filter_audit_complete', 'filter_summary': meta.get('filter_summary')})}\n\n"
                )
                emitted = True

    return out, idx, emitted


async def _fetch_geom_page_async(
    job_id: str,
    page_index: int,
    tables: Dict[str, str],
    scalars: List[Dict[str, Any]],
    *,
    hc_active: bool = False,
    hc_params: Optional[Dict[str, Any]] = None,
):
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        None,
        lambda: fetch_geom_page(
            job_id=job_id,
            page_index=page_index,
            tables=tables,
            scalars=scalars,
            hc_active=hc_active,
            hc_params=hc_params,
        ),
    )


async def stream_job_events(
    job_id: str,
    *,
    tables: Dict[str, str],
    country_code: str = "US",
) -> AsyncIterator[str]:
    """Yield SSE data lines for job progress and ordered GeoJSON batches."""
    stream_started = time.perf_counter()
    last_audit_idx = 0
    audit_complete_emitted = False
    deadline = time.monotonic() + STREAM_WAIT_TIMEOUT_SEC
    meta: Optional[Dict[str, Any]] = None

    try:
        while time.monotonic() < deadline:
            meta = parcel_search_job_service.get_meta(job_id)
            if meta is None:
                raise RuntimeError("Job not found")

            lines, last_audit_idx = _audit_events_from_meta(meta, last_audit_idx)
            for line in lines:
                yield line

            status = meta.get("status")
            if status == JOB_STATUS_FAILED:
                raise RuntimeError(meta.get("error") or "Filter job failed")
            if status == JOB_STATUS_STREAMING:
                break
            if status == JOB_STATUS_COMPLETE:
                break
            await asyncio.sleep(0.5)
        else:
            raise TimeoutError("Timed out waiting for parcel search filter job")

        if meta is None:
            raise RuntimeError("Job not found")
    except Exception as exc:
        log_job_timing(job_id)
        yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"
        return

    pages_total = int(meta.get("pages_total") or 0)
    page_size = int(meta.get("page_size") or PARCEL_SEARCH_PAGE_SIZE)
    stream_pages = max_pages_to_stream(pages_total, page_size)
    hc_active = bool(meta.get("hc_active"))
    hc_params = meta.get("hc_enrich_params")

    yield f"data: {json.dumps({'type': 'status', 'status': 'streaming', 'message': 'Filter complete, streaming results', 'pages_total': stream_pages, 'pages_completed': 0})}\n\n"

    yield f"data: {json.dumps({'type': 'metadata', 'total_count': meta.get('total_count', 0), 'filter_summary': meta.get('filter_summary')})}\n\n"

    if stream_pages == 0:
        tail_lines, last_audit_idx, audit_complete_emitted = await _collect_audit_tail(
            job_id, last_audit_idx, audit_complete_emitted
        )
        for line in tail_lines:
            yield line
        record_stream(job_id, (time.perf_counter() - stream_started) * 1000)
        log_job_timing(job_id)
        parcel_search_job_service.update_meta(job_id, status=JOB_STATUS_COMPLETE)
        yield f"data: {json.dumps({'type': 'complete', 'total_count': 0})}\n\n"
        return

    semaphore = asyncio.Semaphore(GEOM_PAGE_CONCURRENCY)
    pending: Dict[int, asyncio.Task] = {}
    completed: Dict[int, List[Dict[str, Any]]] = {}
    next_emit = 0

    async def load_page(page_index: int) -> None:
        async with semaphore:
            scalars = parcel_search_job_service.read_page(job_id, page_index)
            features = await _fetch_geom_page_async(
                job_id,
                page_index,
                tables,
                scalars,
                hc_active=hc_active,
                hc_params=hc_params,
            )
            completed[page_index] = features

    for page_index in range(stream_pages):
        pending[page_index] = asyncio.create_task(load_page(page_index))

    while next_emit < stream_pages:
        meta = parcel_search_job_service.get_meta(job_id)
        if meta:
            lines, last_audit_idx = _audit_events_from_meta(meta, last_audit_idx)
            for line in lines:
                yield line
            if (
                meta.get("audit_complete")
                and meta.get("filter_summary")
                and not audit_complete_emitted
            ):
                yield f"data: {json.dumps({'type': 'filter_audit_complete', 'filter_summary': meta.get('filter_summary')})}\n\n"
                audit_complete_emitted = True

        if next_emit not in completed:
            await pending[next_emit]
        features = completed.pop(next_emit)
        offset = next_emit * page_size
        batch_payload = {
            "type": "batch",
            "offset": offset,
            "features": features,
            "batch_count": len(features),
        }
        yield f"data: {json.dumps(batch_payload)}\n\n"
        progress_payload = {
            "type": "status",
            "status": "streaming",
            "pages_total": stream_pages,
            "pages_completed": next_emit + 1,
        }
        yield f"data: {json.dumps(progress_payload)}\n\n"
        next_emit += 1

    for task in pending.values():
        if not task.done():
            task.cancel()

    tail_lines, last_audit_idx, audit_complete_emitted = await _collect_audit_tail(
        job_id, last_audit_idx, audit_complete_emitted
    )
    for line in tail_lines:
        yield line

    record_stream(job_id, (time.perf_counter() - stream_started) * 1000)
    log_job_timing(job_id)
    parcel_search_job_service.update_meta(job_id, status=JOB_STATUS_COMPLETE)
    meta = parcel_search_job_service.get_meta(job_id) or meta or {}
    total_streamed = min(int(meta.get("total_count") or 0), PARCEL_SEARCH_MAX_STREAM_PARCELS)
    yield f"data: {json.dumps({'type': 'complete', 'total_count': total_streamed})}\n\n"
