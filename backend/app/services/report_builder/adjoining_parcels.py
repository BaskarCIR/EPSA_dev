"""Parcels that adjoin a project boundary, for the "surrounding properties" map (A5).

Built from the ReportAll parcel vector tiles EPSA already serves on its map
(the same data as the parcel layer), not the per-parcel ReportAll search API,
so it uses no per-parcel credits. Tiles clip parcels at their edges, so pieces
are merged by ``robust_id``, and tiles are fetched again around any adjoining
parcel that runs off the fetched area until it is complete.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
import os
from collections import OrderedDict
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

import httpx
import mercantile
import numpy as np
from mapbox_vector_tile import decode
from shapely.geometry import mapping, shape, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform, unary_union

logger = logging.getLogger(__name__)

TILE_ZOOM = 15  # ~0.3 m per tile unit: exact enough for a site map, few tiles per site
MAX_TILES = 120  # a hard stop for very large parcels or sites
# ``land_cover`` is acres per USGS NLCD class for each parcel (there for every parcel);
# ``land_use_class`` is the county's own classification, which only some counties publish
# (e.g. Dallas yes, Hill no); ``buildings`` tells developed tracts from open land.
OUT_FIELDS = (
    "owner,parcel_id,robust_id,acreage_calc,county_name,state_abbr,muni_name,mail_placename,"
    "land_use_class,land_use_code,land_cover,buildings,mkt_val_bldg,usps_residential"
)
# A parcel adjoins the project if it comes within this distance of the boundary
# (covers road rights-of-way and small digitising gaps between neighbours).
TOUCH_DISTANCE_M = 25.0
# A parcel lying mostly inside the project boundary is one of the project's own parcels.
INSIDE_SHARE = 0.5

_cache: "OrderedDict[str, dict]" = OrderedDict()
_CACHE_SIZE = 64


class ParcelTilesUnavailable(RuntimeError):
    """The parcel tile service could not be reached or is not configured."""


def _tile_url(tile: mercantile.Tile) -> str:
    key = os.getenv("REPORTALL_CLIENT_KEY")
    if not key:
        raise ParcelTilesUnavailable("Parcel data is not configured on this server")
    return (
        f"https://reportallusa.com/api/rest_services/client={key}/outFields={OUT_FIELDS}"
        f"/ParcelsVectorTile/MapBoxVectorTileServer/tile/{tile.z}/{tile.x}/{tile.y}.mvt"
    )


def _metres_to_degrees(metres: float, lat: float) -> float:
    """A rough degree distance for buffering in lon/lat (fine at site scale)."""
    return metres / (111_320.0 * max(0.2, math.cos(math.radians(lat))))


def _tile_features(tile: mercantile.Tile, content: bytes) -> Iterable[Tuple[Dict[str, Any], BaseGeometry]]:
    """Decode one tile into (properties, lon/lat geometry) pairs."""
    data = decode(content)
    layer = data.get("parcels") or next(iter(data.values()), None)
    if not layer:
        return []
    extent = layer.get("extent", 4096)
    left, bottom, right, top = mercantile.xy_bounds(tile)
    sx, sy = (right - left) / extent, (top - bottom) / extent

    def to_lonlat(x, y, z=None):
        # mapbox_vector_tile flips y by default, so y grows upwards from the tile's bottom edge.
        mx = left + np.asarray(x) * sx
        my = bottom + np.asarray(y) * sy
        lon = mx / 6378137.0 * 57.29577951308232
        lat = (2 * np.arctan(np.exp(my / 6378137.0)) - np.pi / 2) * 57.29577951308232
        return lon, lat

    out = []
    for feature in layer["features"]:
        geometry = feature.get("geometry")
        if not geometry or geometry.get("type") not in ("Polygon", "MultiPolygon"):
            continue
        try:
            geom = transform(to_lonlat, shape(geometry))
            if not geom.is_valid:
                geom = geom.buffer(0)
        except Exception:  # a broken piece should not spoil the map
            continue
        if not geom.is_empty:
            out.append((feature.get("properties") or {}, geom))
    return out


async def _fetch_tiles(client: httpx.AsyncClient, tiles: List[mercantile.Tile]) -> Dict[mercantile.Tile, bytes]:
    semaphore = asyncio.Semaphore(8)

    async def one(tile: mercantile.Tile) -> Tuple[mercantile.Tile, Optional[bytes]]:
        async with semaphore:
            try:
                response = await client.get(_tile_url(tile), headers={"Accept": "application/x-protobuf"})
            except httpx.HTTPError as err:
                logger.warning("Parcel tile %s failed: %s", tile, err)
                return tile, None
            return tile, response.content if response.status_code == 200 else b""

    results = await asyncio.gather(*(one(t) for t in tiles))
    failed = [t for t, content in results if content is None]
    if failed and len(failed) == len(results):
        raise ParcelTilesUnavailable("The parcel data service did not answer")
    return {t: content for t, content in results if content}


def _tiles_for(bounds: Tuple[float, float, float, float]) -> Set[mercantile.Tile]:
    west, south, east, north = bounds
    return set(mercantile.tiles(west, south, east, north, zooms=TILE_ZOOM))


async def adjoining_parcels(boundary: dict, exclude_ids: Iterable[str] = ()) -> dict:
    """GeoJSON FeatureCollection of the parcels around ``boundary`` (a GeoJSON FeatureCollection)."""
    geometries = [shape(f["geometry"]) for f in boundary.get("features", []) if f.get("geometry")]
    project = unary_union([g if g.is_valid else g.buffer(0) for g in geometries])
    if project.is_empty:
        return {"type": "FeatureCollection", "features": []}

    exclude = {str(i) for i in exclude_ids if i}
    cache_key = hashlib.sha1(
        json.dumps([mapping(project), sorted(exclude)], sort_keys=True, default=str).encode()
    ).hexdigest()
    if cache_key in _cache:
        _cache.move_to_end(cache_key)
        return _cache[cache_key]

    lat = project.centroid.y
    probe = project.buffer(_metres_to_degrees(TOUCH_DISTANCE_M, lat))

    pieces: Dict[str, List[BaseGeometry]] = {}
    props: Dict[str, Dict[str, Any]] = {}
    fetched: Set[mercantile.Tile] = set()
    wanted = _tiles_for(probe.bounds)

    async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": "EPSA-Backend/1.0"}) as client:
        for _ in range(4):  # first pass + up to three rounds to complete large parcels
            todo = sorted(wanted - fetched)[: max(0, MAX_TILES - len(fetched))]
            if not todo:
                break
            contents = await _fetch_tiles(client, todo)
            fetched.update(todo)
            for tile, content in contents.items():
                for properties, geom in _tile_features(tile, content):
                    rid = str(properties.get("robust_id") or properties.get("parcel_id") or "")
                    if not rid:
                        continue
                    pieces.setdefault(rid, []).append(geom)
                    props.setdefault(rid, properties)

            # Which parcels adjoin the project, and do any run beyond the tiles we have?
            covered = unary_union([box(*mercantile.bounds(t)) for t in fetched])
            wanted = set(fetched)
            for rid, parts in pieces.items():
                if not any(p.intersects(probe) for p in parts):
                    continue
                merged = unary_union(parts)
                if not covered.buffer(-1e-6).contains(merged):
                    wanted |= _tiles_for(merged.bounds)

    features = []
    # The project's own parcels: what the boundary covers when it is an uploaded shape rather than
    # ReportAll parcels, so the editor can still name the parcels, owners, place and land cover.
    site_parcels = []
    for rid, parts in pieces.items():
        if not any(p.intersects(probe) for p in parts):
            continue
        properties = props[rid]
        if str(properties.get("parcel_id") or "") in exclude or rid in exclude:
            continue
        geom = unary_union(parts).buffer(0)
        if geom.is_empty or geom.area == 0:
            continue
        if geom.intersection(project).area / geom.area >= INSIDE_SHARE:
            site_parcels.append(
                {
                    "parcel_id": properties.get("parcel_id"),
                    "owner": properties.get("owner"),
                    "acreage_calc": properties.get("acreage_calc"),
                    "land_cover": parse_land_cover(properties.get("land_cover")) or None,
                    "county_name": properties.get("county_name") or None,
                    "state_abbr": properties.get("state_abbr") or None,
                    "muni_name": properties.get("muni_name") or None,
                    "mail_placename": properties.get("mail_placename") or None,
                }
            )
            continue  # one of the project's own parcels
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "parcel_id": properties.get("parcel_id"),
                    "owner": properties.get("owner"),
                    "acres": round(float(properties["acreage_calc"]), 2) if properties.get("acreage_calc") else None,
                    "robust_id": properties.get("robust_id"),
                    "land_use": properties.get("land_use_class") or None,
                    "buildings": _int(properties.get("buildings")),
                    "address_type": properties.get("usps_residential") or None,
                    "land_cover": parse_land_cover(properties.get("land_cover")) or None,
                    "county": properties.get("county_name") or None,
                },
                "geometry": mapping(geom.simplify(_metres_to_degrees(0.5, lat), preserve_topology=True)),
            }
        )

    result = {"type": "FeatureCollection", "features": features, "summary": summarize(features), "site_parcels": site_parcels}
    _cache[cache_key] = result
    while len(_cache) > _CACHE_SIZE:
        _cache.popitem(last=False)
    return result


def _int(value: Any) -> Optional[int]:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def _counts(values: Iterable[str]) -> str:
    """'Residential (5), Commercial (2)' — most common first."""
    tally: Dict[str, int] = {}
    for v in values:
        tally[v] = tally.get(v, 0) + 1
    return ", ".join(f"{k} ({n})" for k, n in sorted(tally.items(), key=lambda kv: (-kv[1], kv[0])))


# NLCD classes (as ReportAll's ``land_cover`` names them) grouped into plain-language covers,
# matched on the start of the class name ("Developed, Low Intensity", "Barren Land (Rock/Sand/Clay)" ...).
_COVER_GROUPS = (
    ("cultivated crops", "cropland"),
    ("pasture", "pasture/hay"),
    ("grassland", "grassland"),
    ("deciduous forest", "forest"),
    ("evergreen forest", "forest"),
    ("mixed forest", "forest"),
    ("shrub", "shrubland"),
    ("woody wetlands", "wetlands"),
    ("emergent herbaceous wetlands", "wetlands"),
    ("open water", "open water"),
    ("perennial ice", "ice/snow"),
    ("barren", "barren land"),
    ("developed", "developed land"),
)


def _cover_group(name: str) -> str:
    lowered = name.strip().lower()
    return next((group for prefix, group in _COVER_GROUPS if lowered.startswith(prefix)), lowered)


def parse_land_cover(value: Any) -> Dict[str, float]:
    """ReportAll ``land_cover``: a JSON object of NLCD class -> acres (a string in tiles)."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return {}
    if not isinstance(value, dict):
        return {}
    out: Dict[str, float] = {}
    for name, acres in value.items():
        try:
            out[str(name)] = float(acres)
        except (TypeError, ValueError):
            continue
    return out


def land_cover_shares(features: List[dict]) -> List[Tuple[str, int]]:
    """Grouped land cover across the parcels, as (cover, percent) largest first, 1% and up."""
    totals: Dict[str, float] = {}
    for f in features:
        for name, acres in (f["properties"].get("land_cover") or {}).items():
            group = _cover_group(name)
            totals[group] = totals.get(group, 0.0) + acres
    whole = sum(totals.values())
    if whole <= 0:
        return []
    shares = [(group, round(100 * acres / whole)) for group, acres in totals.items()]
    return [(g, pct) for g, pct in sorted(shares, key=lambda x: -x[1]) if pct >= 1]


def _and(items: List[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def main_covers(shares: List[Tuple[str, int]]) -> List[str]:
    """The one or two covers that characterise the area: each at least 20%, else just the largest."""
    main = [group for group, pct in shares if pct >= 20][:2]
    if main or not shares:
        return main
    return [shares[0][0]]


def summarize(features: List[dict]) -> Dict[str, Any]:
    """One short sentence on the adjoining parcels for the A5 notes.

    A5 is about the neighbouring properties; land cover in detail is Appendix B's
    job (Figure B2), so this only names the main cover. Everything comes from
    ReportAll's records: NLCD land cover per parcel (or the county land-use class
    where there is no land cover) and recorded buildings.
    """
    props = [f["properties"] for f in features]
    count = len(props)
    if not count:
        return {
            "count": 0,
            "acres": None,
            "land_use": "",
            "land_cover": "",
            "main_cover": "",
            "text": "No adjoining parcels were found in the parcel data.",
        }
    acres = sum(p.get("acres") or 0 for p in props)
    head = (
        f"1 parcel adjoins the project (about {acres:,.0f} ac)."
        if count == 1
        else f"{count} parcels adjoin the project (about {acres:,.0f} ac)."
    )

    shares = land_cover_shares(features)
    land_cover = ", ".join(f"{group} {pct}%" for group, pct in shares)
    classified = [p["land_use"] for p in props if p.get("land_use")]
    land_use = _counts(classified) if classified else ""

    covers = main_covers(shares)
    if not covers and classified:  # no land cover: fall back to the county's land-use classes
        tally: Dict[str, int] = {}
        for v in classified:
            tally[v] = tally.get(v, 0) + 1
        covers = [k.lower() for k, _ in sorted(tally.items(), key=lambda kv: (-kv[1], kv[0]))[:2]]
    main_cover = _and(covers) if covers else ""

    known = [p for p in props if p.get("buildings") is not None]
    built = sum(1 for p in known if p["buildings"] > 0)
    if known:
        buildings = (
            f"recorded buildings on {built} of them" if built else "no recorded buildings"
        )
    else:
        buildings = ""

    one = "It is" if count == 1 else "They are"
    if main_cover and buildings:
        detail = f" {one} mainly {main_cover}, with {buildings}."
    elif main_cover:
        detail = f" {one} mainly {main_cover}."
    elif known:
        has = "It has" if count == 1 else "They have"
        detail = f" {has} {buildings}." if not built else f" Buildings are recorded on {built} of them."
    else:
        detail = ""
    return {
        "count": count,
        "acres": round(acres, 1),
        "land_use": land_use,
        "land_cover": land_cover,
        "main_cover": main_cover,
        "text": head + detail,
    }


__all__ = ["adjoining_parcels", "land_cover_shares", "main_covers", "parse_land_cover", "summarize", "ParcelTilesUnavailable"]
