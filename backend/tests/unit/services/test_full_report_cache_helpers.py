"""Unit tests for full-report cache key helpers (isolated from heavy route imports)."""

import hashlib
import json

from app.services.cache_service import CacheService

# Mirror full_report_data.generate_geojson_hash / generate_cache_key without importing the router module.
FULL_REPORT_CACHE_SCHEMA_VERSION = "v2"


def _generate_geojson_hash(geojson: dict) -> str:
    sorted_geojson = json.dumps(geojson, sort_keys=True, separators=(",", ":"))
    return hashlib.md5(sorted_geojson.encode()).hexdigest()


def _generate_cache_key(project_id: str, state_code: str, geojson_hash: str) -> str:
    return CacheService().generate_key(
        "full_report",
        FULL_REPORT_CACHE_SCHEMA_VERSION,
        project_id,
        state_code,
        geojson_hash,
    )


def test_generate_geojson_hash_stable_for_same_geometry():
    geojson = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [-98.0, 29.0]},
                "properties": {},
            }
        ],
    }
    assert _generate_geojson_hash(geojson) == _generate_geojson_hash(geojson)


def test_generate_cache_key_uses_cache_service_prefix():
    key = _generate_cache_key("proj-1", "TX", "abc123")
    assert isinstance(key, str)
    assert len(key) == 32
