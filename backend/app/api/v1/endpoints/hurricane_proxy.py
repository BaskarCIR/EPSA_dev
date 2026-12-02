from fastapi import APIRouter, Depends, HTTPException, Response
import asyncio
import logging
import math
import os
from typing import Iterable, Optional, Sequence, Tuple

import httpx

from app.core.auth import get_current_user
from app.models.user import User
from app.services.cache_service import cache_service

router = APIRouter()
logger = logging.getLogger(__name__)

NOAA_BASE_URL = "https://coast.noaa.gov/hurricanes/tiles/spatial.segments"
HURRICANE_TILE_TTL = int(os.getenv("HURRICANE_TILE_CACHE_TTL", str(24 * 3600)))
HURRICANE_TILE_PREFETCH_LIMIT = int(os.getenv("HURRICANE_TILE_PREFETCH_LIMIT", "16"))
HURRICANE_TILE_FETCH_TIMEOUT = float(os.getenv("HURRICANE_TILE_FETCH_TIMEOUT", "4"))
HURRICANE_PREFETCH_BUDGET_S = float(os.getenv("HURRICANE_PREFETCH_BUDGET_S", "6"))


def hurricane_tile_cache_key(z: int, x: int, y: int) -> str:
    return f"hurricane:tile:{z}:{x}:{y}"


def _tile_response(content: bytes) -> Response:
    return Response(
        content=content,
        media_type="application/x-protobuf",
        headers={
            "Content-Type": "application/x-protobuf",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET",
            "Access-Control-Allow-Headers": "*",
            "Cache-Control": "public, max-age=3600",
        },
    )


def _lonlat_to_tile(lon: float, lat: float, zoom: int) -> Tuple[int, int]:
    n = 2**zoom
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


async def fetch_hurricane_tile_bytes(z: int, x: int, y: int) -> Optional[bytes]:
    """Return a NOAA hurricane tile, preferring Redis/memory cache from a prior report-page load."""
    key = hurricane_tile_cache_key(z, x, y)
    cached = cache_service.get_bytes(key)
    if cached:
        return cached

    tile_url = f"{NOAA_BASE_URL}/{z}/{x}/{y}.pbf"
    async with httpx.AsyncClient(timeout=HURRICANE_TILE_FETCH_TIMEOUT) as client:
        response = await client.get(tile_url)

    if response.status_code != 200:
        return None

    cache_service.set_bytes(key, response.content, ttl=HURRICANE_TILE_TTL)
    return response.content


async def prefetch_hurricane_tiles(
    bounds: Optional[Sequence],
    zooms: Iterable[int] = (6, 7, 8),
    limit: int = HURRICANE_TILE_PREFETCH_LIMIT,
    budget_s: float = HURRICANE_PREFETCH_BUDGET_S,
) -> int:
    """Warm the tile cache for the screenshot viewport so Playwright does not hit NOAA cold."""
    if not bounds or len(bounds) < 2:
        return 0
    try:
        (min_lon, min_lat), (max_lon, max_lat) = bounds[0], bounds[1]
    except Exception:
        return 0

    tiles = set()
    for zoom in zooms:
        x0, y1 = _lonlat_to_tile(float(min_lon), float(min_lat), zoom)
        x1, y0 = _lonlat_to_tile(float(max_lon), float(max_lat), zoom)
        for x in range(min(x0, x1), max(x0, x1) + 1):
            for y in range(min(y0, y1), max(y0, y1) + 1):
                tiles.add((zoom, x, y))
                if len(tiles) >= limit:
                    break
            if len(tiles) >= limit:
                break
        if len(tiles) >= limit:
            break

    if not tiles:
        return 0

    try:
        results = await asyncio.wait_for(
            asyncio.gather(
                *[fetch_hurricane_tile_bytes(z, x, y) for z, x, y in tiles],
                return_exceptions=True,
            ),
            timeout=budget_s,
        )
    except asyncio.TimeoutError:
        logger.warning(
            "[SS hurricane] tile prefetch budget exceeded (%ss) for %s tiles",
            budget_s,
            len(tiles),
        )
        return 0
    warmed = sum(1 for item in results if isinstance(item, (bytes, bytearray)))
    logger.info("Prefetched %s/%s hurricane tiles into cache", warmed, len(tiles))
    return warmed


@router.get("/tiles/{z}/{x}/{y}.pbf")
async def get_hurricane_tile(
    z: int,
    x: int,
    y: int,
    current_user: User = Depends(get_current_user),
):
    """
    Proxy endpoint for NOAA hurricane spatial segments tiles.
    Serves Redis-cached bytes first so report-page views warm Playwright captures.
    """
    try:
        content = await fetch_hurricane_tile_bytes(z, x, y)
        if content is not None:
            return _tile_response(content)
        raise HTTPException(status_code=502, detail="Failed to fetch tile from NOAA")
    except httpx.TimeoutException:
        cached = cache_service.get_bytes(hurricane_tile_cache_key(z, x, y))
        if cached:
            return _tile_response(cached)
        raise HTTPException(status_code=504, detail="Timeout while fetching tile from NOAA")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error fetching hurricane tile: {str(e)}")
