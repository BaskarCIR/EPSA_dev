"""Where the saved BESS layout lives: the cache for speed, project storage so it survives.

The layout used to live only in the cache for 24 hours. A report generated later, or by a
worker that cannot see the API's cache (Redis down, so each process keeps its own memory),
found no layout and the Battery Sizing section came out empty. Now every save also writes
projects/{id}/bess/layout.json, and a cache miss reads it back (and re-warms the cache).
"""

from __future__ import annotations

import json
import logging
from typing import Any, Optional

from app.services.cache_service import cache_service

logger = logging.getLogger(__name__)

CACHE_TTL_S = 24 * 60 * 60


def _cache_key(project_id: str) -> str:
    return cache_service.generate_key("bess_layout", project_id)


def storage_path(project_id: str) -> str:
    return f"projects/{project_id}/bess/layout.json"


def _storage():
    from app.services.storage_service import storage_service

    return storage_service


def save_layout(project_id: str, layout: dict[str, Any]) -> None:
    """Cache the layout and persist it (best effort: a storage failure only logs)."""
    cache_service.set(_cache_key(project_id), layout, ttl=CACHE_TTL_S)
    try:
        _storage().upload_bytes_to_path(json.dumps(layout, default=str).encode("utf-8"),
                                        storage_path(project_id), "application/json")
    except Exception as exc:
        logger.warning("BESS layout for %s not persisted (cache only): %s", project_id, exc)


def load_layout(project_id: str) -> Optional[dict[str, Any]]:
    """The saved layout: from the cache, else from project storage; None when never saved."""
    data = cache_service.get(_cache_key(project_id))
    if data:
        return data
    try:
        data = json.loads(_storage().get_file_by_path(storage_path(project_id)).decode("utf-8"))
    except Exception:
        return None
    if isinstance(data, dict) and data:
        cache_service.set(_cache_key(project_id), data, ttl=CACHE_TTL_S)
        return data
    return None
