"""Dev-only per-job query timing for parcel search (filter, audit, geom pages)."""

from __future__ import annotations

import logging
import os
import time
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

_timings: Dict[str, Dict[str, Any]] = {}


def is_dev_environment() -> bool:
    env = os.getenv("APP_ENV", os.getenv("NODE_ENV", "development")).lower()
    return env not in {"production", "prod"}


def start_job_timing(job_id: str) -> None:
    if not is_dev_environment():
        return
    _timings[job_id] = {
        "started_at": time.perf_counter(),
        "audit_stages_ms": {},
        "audit_total_ms": None,
        "filter_ms": None,
        "geom_pages_ms": [],
        "geom_total_ms": 0.0,
        "hc_enrich_ms": 0.0,
        "stream_ms": None,
    }


def record_audit_stage(job_id: str, stage: str, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["audit_stages_ms"][stage] = round(duration_ms, 1)


def record_audit_total(job_id: str, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["audit_total_ms"] = round(duration_ms, 1)


def record_filter(job_id: str, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["filter_ms"] = round(duration_ms, 1)


def record_geom_page(job_id: str, page_index: int, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["geom_pages_ms"].append({"page": page_index, "ms": round(duration_ms, 1)})
    timing["geom_total_ms"] = round(
        sum(p["ms"] for p in timing["geom_pages_ms"]), 1
    )


def record_hc_enrich(job_id: str, page_index: int, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["hc_enrich_ms"] = round(timing.get("hc_enrich_ms", 0.0) + duration_ms, 1)


def record_stream(job_id: str, duration_ms: float) -> None:
    if not is_dev_environment():
        return
    timing = _timings.get(job_id)
    if timing is None:
        return
    timing["stream_ms"] = round(duration_ms, 1)


def log_job_timing(job_id: str) -> None:
    if not is_dev_environment():
        return
    timing = _timings.pop(job_id, None)
    if timing is None:
        return

    wall_ms = (time.perf_counter() - timing["started_at"]) * 1000
    geom_pages = timing["geom_pages_ms"]
    logger.info(
        "[DEV] parcel_search job=%s timing_ms: wall=%.1f filter=%s audit=%s "
        "audit_stages=%s geom_total=%s hc_enrich=%s geom_pages=%d stream=%s",
        job_id,
        wall_ms,
        _fmt(timing.get("filter_ms")),
        _fmt(timing.get("audit_total_ms")),
        timing.get("audit_stages_ms") or {},
        _fmt(timing.get("geom_total_ms")),
        _fmt(timing.get("hc_enrich_ms")),
        len(geom_pages),
        _fmt(timing.get("stream_ms")),
    )


def _fmt(value: Optional[float]) -> str:
    if value is None:
        return "n/a"
    return f"{value:.1f}"
