"""GeoServer HTTP client for server-side proxy and internal workspace calls."""

from __future__ import annotations

import os
from contextvars import ContextVar
from typing import Any, Mapping, Optional

import httpx
from fastapi import Response

# Docker Compose service name (same network as the backend) unless the environment says otherwise.
# Set it empty on a backend outside Docker: requests then go to the public, nginx-gated URL with
# the signed-in user's Firebase JWT, which nginx checks through /geoserver/verify.
GEOSERVER_INTERNAL_BASE = os.getenv("GEOSERVER_INTERNAL_BASE", "http://geoserver:8080/geoserver").rstrip("/")
GEOSERVER_PUBLIC_BASE = os.getenv("GEOSERVER_PUBLIC_BASE", "https://epsa.app/geoserver").rstrip("/")

# The user a request or report job runs for (set by the HTTP middleware and the report worker).
_user_token: ContextVar[Optional[str]] = ContextVar("geoserver_user_token", default=None)


def set_geoserver_user_token(authorization: Optional[str]) -> None:
    """Remember the user's JWT ("Bearer ..." or bare) for GeoServer calls in this context."""
    token = (authorization or "").strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    _user_token.set(token or None)


def _base_and_headers() -> tuple[str, dict[str, str]]:
    if GEOSERVER_INTERNAL_BASE:
        return GEOSERVER_INTERNAL_BASE, {}
    token = _user_token.get()
    if not token:
        raise RuntimeError("GEOSERVER_INTERNAL_BASE is empty and there is no user token for the public GeoServer")
    return GEOSERVER_PUBLIC_BASE, {"Authorization": f"Bearer {token}"}


class GeoServerService:
    async def proxy_get(self, workspace: str, service: str, params: Mapping[str, Any]) -> Response:
        base, headers = _base_and_headers()
        async with httpx.AsyncClient(timeout=120.0) as client:
            upstream = await client.get(f"{base}/{workspace}/{service}", params=dict(params), headers=headers)

        media_type = upstream.headers.get("content-type", "application/octet-stream")
        return Response(
            content=upstream.content,
            status_code=upstream.status_code,
            media_type=media_type,
        )

    def get_sync(self, workspace: str, service: str, params: Mapping[str, Any]) -> httpx.Response:
        base, headers = _base_and_headers()
        with httpx.Client(timeout=30.0) as client:
            return client.get(f"{base}/{workspace}/{service}", params=dict(params), headers=headers)


geoserver_service = GeoServerService()
