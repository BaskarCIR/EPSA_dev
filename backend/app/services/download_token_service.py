"""Short-lived, single-use tokens for confidential report file downloads."""

from __future__ import annotations

import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Request

from app.services.cache_service import cache_service

logger = logging.getLogger(__name__)

REPORT_DOWNLOAD_TOKEN_TTL_SECONDS = 5 * 60
REPORT_DOWNLOAD_SIGNED_URL_SECONDS = REPORT_DOWNLOAD_TOKEN_TTL_SECONDS
_TOKEN_PREFIX = "report_dl:"


def _token_key(token: str) -> str:
    return f"{_TOKEN_PREFIX}{token}"


def create_download_token(
    *,
    storage_path: str,
    user_id: str,
    disposition: Optional[str] = None,
) -> tuple[str, datetime]:
    """Store a one-time download grant; returns (token, expires_at)."""
    token = secrets.token_urlsafe(32)
    payload = {
        "storage_path": storage_path,
        "user_id": user_id,
        "disposition": disposition or "",
    }
    if not cache_service.set(_token_key(token), payload, ttl=REPORT_DOWNLOAD_TOKEN_TTL_SECONDS):
        logger.error("Failed to store report download token (cache unavailable)")
        raise RuntimeError("Download token service unavailable")

    expires_at = datetime.now(timezone.utc) + timedelta(seconds=REPORT_DOWNLOAD_TOKEN_TTL_SECONDS)
    return token, expires_at


def consume_download_token(token: str) -> Optional[dict]:
    """Validate token, remove it (single-use), and return stored payload."""
    if not token or len(token) > 256:
        return None

    key = _token_key(token)
    payload = cache_service.get(key)
    if not payload:
        return None

    cache_service.delete(key)
    storage_path = payload.get("storage_path")
    user_id = payload.get("user_id")
    if not storage_path or not user_id:
        return None

    return payload


def _is_local_dev_host(host_header: str) -> bool:
    host = (host_header or "").split(":")[0].lower()
    return host in ("localhost", "127.0.0.1")


def build_download_url(request: Request, token: str) -> str:
    """
    Same-origin path for GET /reports/file/{token}.

    Local dev (Vite → :8000): /api/v1/reports/file/{token}
    Production (nginx /backend): /backend/api/v1/reports/file/{token}
  """
    configured = os.getenv("PUBLIC_API_BASE_URL", "").rstrip("/")
    if configured:
        return f"{configured}/reports/file/{token}"

    host = request.headers.get("host", "")
    if _is_local_dev_host(host):
        return f"/api/v1/reports/file/{token}"

    public_prefix = os.getenv("API_PUBLIC_PATH_PREFIX", "/backend").rstrip("/")
    return f"{public_prefix}/api/v1/reports/file/{token}"
