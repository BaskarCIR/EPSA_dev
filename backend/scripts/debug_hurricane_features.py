"""
Debug hurricane map features for an existing report (no new report needed).

Runs only the hurricane feature-fetch / map-config / optional screenshot steps so you
can inspect storm IDs, vector-tile filters, and re-attach a screenshot to a job manifest.

Usage examples:

  # Inspect stored report section + map config (no browser)
  python -m scripts.debug_hurricane_features --project-id PROJ123 --job-id JOB_UUID

  # Re-fetch storms from NOAA for the project center (compare with stored data)
  python -m scripts.debug_hurricane_features --project-id PROJ123 --refetch-noaa

  # Re-capture hurricanes screenshot and patch manifest.json for an existing job
  python -m scripts.debug_hurricane_features --project-id PROJ123 --job-id JOB_UUID --recapture-screenshot

  # Use a local hurricanes section JSON instead of GCS
  python -m scripts.debug_hurricane_features --section-json path/to/hurricanes.json --geojson-json path/to/aoi.json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
import os
from typing import Any, Dict, List, Optional

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import httpx

from app.api.v1.endpoints.full_report_data import _load_project_context
from app.core.config import settings
from app.services.screenshot_section_config import (
    _get_hurricane_storm_ids,
    _hurricane_tile_url_template,
    build_map_config,
)
from app.services.screenshot_capture_service import capture_section_screenshot
from app.services.storage_service import storage_service

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger(__name__)


def _load_json_file(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _load_hurricane_section(project_id: str, job_id: str) -> Dict[str, Any]:
    section_path = f"projects/{project_id}/reports/{job_id}/sections/hurricanes.json"
    raw = storage_service.get_file_by_path(section_path)
    payload = json.loads(raw.decode("utf-8"))
    if isinstance(payload, dict) and "data" in payload:
        return payload
    return {"data": payload, "timing": {}}


async def _refetch_noaa_storms(project_id: str, buffer_nm: float = 30.0) -> List[Dict[str, Any]]:
    from app.services.fb_db_service import DatabaseService

    project_data = await DatabaseService.get_document("projects", project_id)
    if not project_data:
        raise RuntimeError(f"Project {project_id} not found")

    coords = project_data.get("projectCoordinates")
    if coords and len(coords) >= 2:
        center_lat, center_lng = float(coords[0]), float(coords[1])
    else:
        raise RuntimeError("No projectCoordinates on project; cannot refetch NOAA storms")

    buffer_meters = int(buffer_nm * 1852)
    payload = {
        "aoi": f"SRID=4326;POINT ({center_lng} {center_lat})",
        "buffer": buffer_meters,
    }
    url = "https://coast.noaa.gov/hurricanes/api/v1/search/stormsByAOI"
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        body = resp.json()

    storms = (body.get("data") or {}).get("storms") or []
    logger.info("NOAA returned %s storm(s) for project center (%.5f, %.5f)", len(storms), center_lat, center_lng)
    return storms


def _summarize_storms(storms: List[Dict[str, Any]], limit: int = 5) -> None:
    if not storms:
        logger.warning("No storms in list")
        return
    for i, storm in enumerate(storms[:limit]):
        logger.info(
            "  storm[%s]: stormID=%s name=%s category=%s dateRange=%s",
            i,
            storm.get("stormID") or storm.get("storm_id"),
            storm.get("name"),
            storm.get("category"),
            storm.get("dateRange") or storm.get("date_range"),
        )
    if len(storms) > limit:
        logger.info("  ... and %s more", len(storms) - limit)


def _inspect_map_config(section_data: Dict[str, Any], geojson: Dict[str, Any]) -> Dict[str, Any]:
    token = settings.MAPBOX_ACCESS_TOKEN or os.getenv("MAPBOX_ACCESS_TOKEN", "")
    config = build_map_config(
        section_id="hurricanes",
        tab_id=None,
        geojson=geojson,
        section_data=section_data,
        token=token or "debug-token",
        style_url=settings.MAPBOX_STYLE_URL,
    )
    data = (section_data or {}).get("data") or {}
    storm_ids = _get_hurricane_storm_ids(data if isinstance(data, dict) else {})
    vector_layers = [l for l in config.get("layers", []) if l.get("vectorSource")]
    buffer_layers = [
        l
        for l in config.get("layers", [])
        if isinstance(l.get("data"), dict)
        and any(
            (f.get("properties") or {}).get("bufferType") == "hurricane-30nm"
            for f in (l.get("data") or {}).get("features", [])
        )
    ]

    logger.info("Tile URL template: %s", _hurricane_tile_url_template())
    logger.info("Extracted storm IDs (%s): %s", len(storm_ids), storm_ids)
    logger.info("Map config layers: %s total (%s vector, %s buffer)", len(config.get("layers", [])), len(vector_layers), len(buffer_layers))

    if storm_ids and vector_layers:
        logger.info("Vector filter: %s", vector_layers[0].get("filter"))
    elif storm_ids and not vector_layers:
        logger.error("Storm IDs present but NO vector track layer was added to map config")
    elif not storm_ids:
        logger.error("No storm IDs extracted — tracks will NOT render (table may still show storms if keys differ)")

    return config


async def _verify_tile_storm_ids(storm_ids: List[str], sample_lng: float, sample_lat: float, z: int = 6) -> None:
    try:
        import mapbox_vector_tile
    except ImportError:
        logger.warning("mapbox-vector-tile not installed; skip tile verification")
        return

    # Rough Web Mercator tile for sample point
    import math

    n = 2**z
    x = int((sample_lng + 180.0) / 360.0 * n)
    lat_rad = math.radians(sample_lat)
    y = int((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0 * n)

    tile_url = _hurricane_tile_url_template().format(z=z, x=x, y=y)
    logger.info("Checking tile %s/%s/%s via %s", z, x, y, tile_url)
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.get(tile_url)
        if resp.status_code != 200:
            logger.error("Tile fetch failed: HTTP %s", resp.status_code)
            return
        decoded = mapbox_vector_tile.decode(resp.content)
        layer = decoded.get("spatial.segments") or next(iter(decoded.values()), {})
        tile_ids = {
            str((f.get("properties") or {}).get("stormid", "")).strip()
            for f in layer.get("features", [])
        }
        tile_ids.discard("")
        matched = [sid for sid in storm_ids if sid in tile_ids]
        logger.info("Tile contains %s unique stormid values; matched %s/%s configured IDs", len(tile_ids), len(matched), len(storm_ids))
        if matched:
            logger.info("Matched in tile: %s", matched)
        else:
            logger.warning("None of the configured storm IDs appear in this tile (try different zoom/location or check ID field names)")


def _patch_manifest_screenshot(project_id: str, job_id: str, screenshot_path: str) -> None:
    manifest_path = f"projects/{project_id}/reports/{job_id}/manifest.json"
    raw = storage_service.get_file_by_path(manifest_path)
    manifest = json.loads(raw.decode("utf-8"))
    screenshots = manifest.get("screenshots") or {}
    screenshots["hurricanes"] = screenshot_path
    manifest["screenshots"] = screenshots
    storage_service.upload_report_manifest(
        project_id,
        job_id,
        json.dumps(manifest, default=str).encode("utf-8"),
    )
    logger.info("Updated manifest screenshots.hurricanes -> %s", screenshot_path)


async def _run(args: argparse.Namespace) -> int:
    geojson: Dict[str, Any]
    section_data: Dict[str, Any]

    if args.section_json:
        section_data = _load_json_file(args.section_json)
        if "data" not in section_data:
            section_data = {"data": section_data, "timing": {}}
        if args.geojson_json:
            geojson = _load_json_file(args.geojson_json)
        elif args.project_id:
            geojson, _, _, _ = await _load_project_context(args.project_id)
        else:
            raise SystemExit("--geojson-json or --project-id required with --section-json")
    else:
        if not args.project_id or not args.job_id:
            raise SystemExit("--project-id and --job-id are required unless --section-json is provided")
        section_data = _load_hurricane_section(args.project_id, args.job_id)
        geojson, _, _, _ = await _load_project_context(args.project_id)

    data = section_data.get("data") or {}
    storms = data.get("storms") if isinstance(data, dict) else []
    logger.info("=== Stored hurricane section ===")
    logger.info("total_storms=%s storms_in_array=%s", data.get("total_storms"), len(storms or []))
    _summarize_storms(storms or [])

    if args.refetch_noaa:
        logger.info("=== NOAA refetch (live API) ===")
        live_storms = await _refetch_noaa_storms(args.project_id, args.buffer_nm)
        _summarize_storms(live_storms)
        live_ids = _get_hurricane_storm_ids({"storms": live_storms})
        logger.info("Live NOAA storm IDs: %s", live_ids)

    logger.info("=== Map config / feature layer build ===")
    config = _inspect_map_config(section_data, geojson)

    storm_ids = _get_hurricane_storm_ids(data if isinstance(data, dict) else {})
    if storm_ids and args.verify_tiles:
        from app.services.screenshot_section_config import _get_centroid

        center = _get_centroid(geojson)
        if center:
            await _verify_tile_storm_ids(storm_ids, center[0], center[1])

    if args.dump_config:
        out_path = args.dump_config
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(config, f, indent=2)
        logger.info("Wrote map config to %s", out_path)

    if args.recapture_screenshot:
        if not args.project_id or not args.job_id:
            raise SystemExit("--recapture-screenshot requires --project-id and --job-id")
        logger.info("=== Re-capturing hurricanes screenshot ===")
        img = capture_section_screenshot("hurricanes", geojson, section_data)
        if not img:
            logger.error("Screenshot capture returned no image (check MAPBOX_ACCESS_TOKEN / Playwright)")
            return 1
        path = storage_service.upload_screenshot(args.project_id, args.job_id, "hurricanes", img)
        logger.info("Uploaded screenshot: %s (%s bytes)", path, len(img))
        _patch_manifest_screenshot(args.project_id, args.job_id, path)

    return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Debug hurricane map features for an existing report")
    parser.add_argument("--project-id", help="Firebase project id")
    parser.add_argument("--job-id", help="Report job UUID")
    parser.add_argument("--section-json", help="Local hurricanes section JSON (instead of GCS chunk)")
    parser.add_argument("--geojson-json", help="Local AOI GeoJSON file")
    parser.add_argument("--refetch-noaa", action="store_true", help="Call NOAA stormsByAOI for project center")
    parser.add_argument("--buffer-nm", type=float, default=30.0, help="NOAA buffer in nautical miles (default 30)")
    parser.add_argument("--verify-tiles", action="store_true", help="Fetch one vector tile and check storm ID overlap")
    parser.add_argument("--dump-config", metavar="PATH", help="Write build_map_config JSON to file")
    parser.add_argument("--recapture-screenshot", action="store_true", help="Capture PNG and patch job manifest")
    args = parser.parse_args()
    raise SystemExit(asyncio.run(_run(args)))


if __name__ == "__main__":
    main()
