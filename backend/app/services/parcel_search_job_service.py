"""Redis-backed parcel search job registry (metadata + scalar page chunks only)."""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import redis

from app.core.config import settings

logger = logging.getLogger(__name__)

PARCEL_SEARCH_JOB_TTL_SEC = 300
PARCEL_SEARCH_PAGE_SIZE = 500
PARCEL_SEARCH_MAX_STREAM_PARCELS = 5000

JOB_STATUS_QUEUED = "queued"
JOB_STATUS_FILTERING = "filtering"
JOB_STATUS_STREAMING = "streaming"
JOB_STATUS_COMPLETE = "complete"
JOB_STATUS_FAILED = "failed"

ACTIVE_JOB_STATUSES = frozenset(
    {JOB_STATUS_QUEUED, JOB_STATUS_FILTERING, JOB_STATUS_STREAMING}
)


def _redis_client() -> Optional[redis.Redis]:
    try:
        params: Dict[str, Any] = {
            "host": getattr(settings, "REDIS_HOST", "localhost"),
            "port": getattr(settings, "REDIS_PORT", 6379),
            "db": getattr(settings, "REDIS_DB", 0),
            "decode_responses": True,
            "socket_connect_timeout": 5,
            "socket_timeout": 5,
        }
        password = getattr(settings, "REDIS_PASSWORD", None)
        if password and str(password).strip():
            params["password"] = str(password).strip()
        if getattr(settings, "REDIS_USE_SSL", False):
            params["ssl"] = True
            params["ssl_cert_reqs"] = None
        client = redis.Redis(**params)
        client.ping()
        return client
    except Exception as exc:
        logger.warning("Parcel search job Redis unavailable: %s", exc)
        return None


def require_redis() -> redis.Redis:
    client = _redis_client()
    if client is None:
        raise RuntimeError("Redis is required for parcel search jobs")
    return client


def normalize_lookup_key_part(value: Optional[str]) -> str:
    return (value or "").strip().lower().replace(" ", "_")


def compute_filters_hash(filters: Dict[str, Any], boundary: Dict[str, Any]) -> str:
    payload = json.dumps(
        {"filters": filters or {}, "boundary": boundary},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def lookup_key(user_id: str, state: str, county: str, filters_hash: str) -> str:
    return ":".join(
        [
            "parcel_search",
            "lookup",
            normalize_lookup_key_part(str(user_id)),
            normalize_lookup_key_part(state),
            normalize_lookup_key_part(county),
            filters_hash,
        ]
    )


def meta_key(job_id: str) -> str:
    return f"parcel_search:job:{job_id}:meta"


def page_key(job_id: str, page_index: int) -> str:
    return f"parcel_search:job:{job_id}:page:{page_index}"


def job_page_keys_pattern(job_id: str) -> str:
    return f"parcel_search:job:{job_id}:page:*"


class ParcelSearchJobService:
    def __init__(self, client: Optional[redis.Redis] = None):
        self._client = client

    @property
    def client(self) -> redis.Redis:
        if self._client is None:
            self._client = require_redis()
        return self._client

    def get_meta(self, job_id: str) -> Optional[Dict[str, Any]]:
        raw = self.client.get(meta_key(job_id))
        if not raw:
            return None
        return json.loads(raw)

    def set_meta(self, job_id: str, meta: Dict[str, Any]) -> None:
        self.client.set(meta_key(job_id), json.dumps(meta), ex=PARCEL_SEARCH_JOB_TTL_SEC)

    def update_meta(self, job_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
        meta = self.get_meta(job_id)
        if meta is None:
            return None
        meta.update(fields)
        self.set_meta(job_id, meta)
        return meta

    def write_page(self, job_id: str, page_index: int, rows: List[Dict[str, Any]]) -> None:
        self.client.set(
            page_key(job_id, page_index),
            json.dumps(rows),
            ex=PARCEL_SEARCH_JOB_TTL_SEC,
        )

    def read_page(self, job_id: str, page_index: int) -> List[Dict[str, Any]]:
        raw = self.client.get(page_key(job_id, page_index))
        if not raw:
            return []
        return json.loads(raw)

    def delete_job(self, job_id: str, lookup: Optional[str] = None) -> None:
        for key in self.client.scan_iter(match=job_page_keys_pattern(job_id)):
            self.client.delete(key)
        self.client.delete(meta_key(job_id))
        if lookup:
            self.client.delete(lookup)

    def find_reusable_job(
        self, user_id: str, state: str, county: str, filters_hash: str
    ) -> Optional[str]:
        lk = lookup_key(user_id, state, county, filters_hash)
        job_id = self.client.get(lk)
        if not job_id:
            return None
        meta = self.get_meta(job_id)
        if not meta:
            self.client.delete(lk)
            return None
        if meta.get("status") in ACTIVE_JOB_STATUSES or meta.get("status") == JOB_STATUS_COMPLETE:
            if meta.get("user_id") == str(user_id):
                return job_id
        return None

    def create_job(
        self,
        *,
        user_id: str,
        state: str,
        county: str,
        filters_hash: str,
        country_code: str = "US",
        supersede_existing: bool = True,
    ) -> str:
        client = self.client
        lk = lookup_key(user_id, state, county, filters_hash)

        if supersede_existing:
            existing = client.get(lk)
            if existing:
                self.delete_job(existing, lookup=lk)

        job_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        meta = {
            "job_id": job_id,
            "user_id": str(user_id),
            "state": state,
            "county": county,
            "filters_hash": filters_hash,
            "country_code": country_code,
            "status": JOB_STATUS_QUEUED,
            "total_count": 0,
            "page_size": PARCEL_SEARCH_PAGE_SIZE,
            "pages_total": 0,
            "pages_written": 0,
            "filter_summary": None,
            "audit_steps": [],
            "audit_complete": False,
            "error": None,
            "created_at": now,
        }
        pipe = client.pipeline()
        pipe.set(meta_key(job_id), json.dumps(meta), ex=PARCEL_SEARCH_JOB_TTL_SEC)
        pipe.set(lk, job_id, ex=PARCEL_SEARCH_JOB_TTL_SEC)
        pipe.execute()
        return job_id

    def refresh_ttl(
        self, job_id: str, state: str, county: str, filters_hash: str, user_id: str
    ) -> None:
        lk = lookup_key(user_id, state, county, filters_hash)
        client = self.client
        client.expire(meta_key(job_id), PARCEL_SEARCH_JOB_TTL_SEC)
        client.expire(lk, PARCEL_SEARCH_JOB_TTL_SEC)
        for key in client.scan_iter(match=job_page_keys_pattern(job_id)):
            client.expire(key, PARCEL_SEARCH_JOB_TTL_SEC)


parcel_search_job_service = ParcelSearchJobService()
