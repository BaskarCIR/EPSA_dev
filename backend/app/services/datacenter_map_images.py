"""
Resolve datacenter facility map images stored under datacenter_map_images/ in Firebase Storage.

Explore-map popups use short-lived signed URLs; report UI/PDF use longer TTL or direct
bytes via the Admin SDK (bypasses Storage security rules).
"""

from __future__ import annotations

import copy
import logging
from typing import Any, Dict, Optional
from urllib.parse import unquote, urlparse

from app.services.storage_service import storage_service

logger = logging.getLogger(__name__)

DATACENTER_IMAGE_PREFIX = "datacenter_map_images/"
POPUP_SIGNED_IMAGE_TTL_SECONDS = 60
REPORT_SIGNED_IMAGE_TTL_SECONDS = 3600


def normalize_datacenter_storage_path(raw: str) -> str:
    """Return a Firebase Storage object path, or empty string if not recognized."""
    s = (raw or "").strip()
    if not s:
        return ""

    if s.startswith("gs://"):
        without_scheme = s[len("gs://") :]
        parts = without_scheme.split("/", 1)
        return parts[1] if len(parts) == 2 else ""

    if s.startswith("http://") or s.startswith("https://"):
        try:
            parsed = urlparse(s)
            if parsed.netloc in ("storage.googleapis.com",) or parsed.netloc.endswith(
                ".firebasestorage.app"
            ):
                p = parsed.path.lstrip("/")
                if "/" in p:
                    first, rest = p.split("/", 1)
                    if (
                        "." in first
                        or first.endswith("appspot.com")
                        or first.endswith("firebasestorage.app")
                    ):
                        return unquote(rest)
                return unquote(p)
            if "/o/" in parsed.path:
                encoded = parsed.path.split("/o/", 1)[1]
                return unquote(encoded.split("?", 1)[0])
        except Exception:
            return ""

    return s


def sign_datacenter_map_image(
    raw: Any,
    *,
    expiration_seconds: int = REPORT_SIGNED_IMAGE_TTL_SECONDS,
) -> Optional[str]:
    """Return a signed HTTPS URL for a datacenter map image, or None."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None

    path = normalize_datacenter_storage_path(s)
    if path and path.startswith(DATACENTER_IMAGE_PREFIX):
        try:
            return storage_service.get_signed_url(path, expiration_seconds=expiration_seconds)
        except Exception as exc:
            logger.warning("Failed to sign datacenter image %s: %s", path, exc)
            return None

    if s.startswith("http://") or s.startswith("https://"):
        return s

    return None


def load_datacenter_map_image_bytes(raw: Any) -> Optional[bytes]:
    """Load image bytes from Storage (preferred) or HTTP URL."""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None

    path = normalize_datacenter_storage_path(s)
    if path and path.startswith(DATACENTER_IMAGE_PREFIX):
        try:
            return storage_service.get_file_by_path(path)
        except Exception as exc:
            logger.warning("Failed to load datacenter image %s: %s", path, exc)

    if s.startswith("http://") or s.startswith("https://"):
        try:
            import requests

            resp = requests.get(
                s,
                timeout=15,
                headers={"User-Agent": "EPSA-Report-Export/1.0"},
                allow_redirects=True,
            )
            resp.raise_for_status()
            content_type = (resp.headers.get("content-type") or "").lower()
            if content_type.startswith("image/"):
                return resp.content
        except Exception as exc:
            logger.warning("Failed to download datacenter image URL: %s", exc)

    return None


def _enrich_datacenters_geojson(geojson: Any, *, expiration_seconds: int) -> None:
    if not isinstance(geojson, dict):
        return
    features = geojson.get("features")
    if not isinstance(features, list):
        return
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties")
        if not isinstance(props, dict):
            continue
        signed = sign_datacenter_map_image(
            props.get("map_image_firebase_url"), expiration_seconds=expiration_seconds
        )
        if signed:
            props["map_image_firebase_url"] = signed


def enrich_existing_datacenters_data(data: Any, *, expiration_seconds: int = REPORT_SIGNED_IMAGE_TTL_SECONDS) -> Any:
    """Deep-copy section data and attach signed image URLs for report clients."""
    if not isinstance(data, dict):
        return data
    out = copy.deepcopy(data)
    _enrich_datacenters_geojson(out.get("datacenters"), expiration_seconds=expiration_seconds)
    return out


def enrich_existing_datacenters_section(
    section_payload: Any,
    *,
    expiration_seconds: int = REPORT_SIGNED_IMAGE_TTL_SECONDS,
) -> Any:
    """Enrich chunked or legacy section JSON returned to the report UI."""
    if section_payload is None:
        return section_payload
    if isinstance(section_payload, dict) and "data" in section_payload:
        out = copy.deepcopy(section_payload)
        out["data"] = enrich_existing_datacenters_data(
            out.get("data"), expiration_seconds=expiration_seconds
        )
        return out
    return enrich_existing_datacenters_data(section_payload, expiration_seconds=expiration_seconds)
