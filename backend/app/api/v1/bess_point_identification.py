from typing import Dict, Any, Optional
from sqlalchemy import text
import logging
from shapely.wkb import loads as load_wkb
from shapely.geometry import shape as shapely_shape, Point, LineString
from shapely.ops import nearest_points, transform
from pyproj import Transformer

# Reuse robust DB connection + error types
from app.api.v1.electric_infra import (
    get_db_connection_with_retry,
    DatabaseConnectionError,
    DataProcessingError,
)
from app.services.section_data_source_resolver import section_data_source_resolver


logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


def _nearest_feature(
    wkb_hex: str,
    table: str,
    geom_column: str = "geom",
    source_label: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Return the nearest feature (as GeoJSON Feature) from the given table to the input geometry.

    Uses KNN (<->) with a spatial index for fast nearest-neighbor lookup and computes
    distance in miles using EPSG:5070 for linear measurement.

    Args:
        wkb_hex: WKB hex string for an input geometry (SRID 4326 expected)
        table: fully-qualified table name (e.g. 'public.us_roads')
        geom_column: geometry column name in the table (default 'geom')
        source_label: label to inject into properties as 'source'

    Returns:
        A GeoJSON Feature dict or None if not found
    """

    sql = text(f"""
    WITH aoi AS (
      SELECT ST_SetSRID(
               ST_GeomFromWKB(decode(:wkb, 'hex')),
               4326
             ) AS geom
    )
    SELECT jsonb_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(t.{geom_column})::jsonb,
      'properties', (
        to_jsonb(t) - '{geom_column}'
      ) || jsonb_build_object(
        'source', :source_label,
        'distance_miles',
          ST_Distance(
            ST_Transform(aoi.geom, 5070),
            ST_Transform(t.{geom_column}, 5070)
          ) / 1609.34
      )
    ) AS feature
    FROM {table} t, aoi
    WHERE ST_IsValid(t.{geom_column})
    ORDER BY aoi.geom <-> t.{geom_column}
    LIMIT 1;
    """)

    try:
        with get_db_connection_with_retry() as conn:
            logger.info(f"Querying nearest feature from {table}")
            feature = conn.execute(sql, {"wkb": wkb_hex, "source_label": source_label or table}).scalar()
            return feature
    except DatabaseConnectionError:
        logger.error("Database connection failed during nearest-feature lookup")
        raise
    except Exception as e:
        logger.error(f"Error in _nearest_feature for {table}: {e}")
        raise DataProcessingError(f"Failed nearest-feature lookup for {table}: {e}")


def nearest_road(wkb_hex: str, country_code: str = "US") -> Optional[Dict[str, Any]]:
    """Find the nearest road from the country-configured roads table."""
    roads_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "roads"
    )
    return _nearest_feature(
        wkb_hex=wkb_hex,
        table=roads_table,
        geom_column="geom",
        source_label="us_roads",
    )


def nearest_transmission_line(wkb_hex: str, country_code: str = "US") -> Optional[Dict[str, Any]]:
    """Find the nearest transmission line from the country-configured table."""
    transmission_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "transmission_lines"
    )
    return _nearest_feature(
        wkb_hex=wkb_hex,
        table=transmission_table,
        geom_column="geom",
        source_label="transmission_lines",
    )



def find_bess_point_lat_lng(wkb_hex: str) -> Dict[str, float]:
    """
    Compute an optimal BESS connection point using weighted distances to infrastructure.

    Approach:
      - Find nearest road and transmission features to the AOI.
      - Compute closest points from AOI to each; form a line between those points.
      - Clip that line to the AOI; if multiple segments exist, pick the longest.
      - Sample points along the search line that lie within the AOI and score:
          cost = 0.30 * distance_to_road + 0.70 * distance_to_transmission (meters, EPSG:5070).
      - Choose the minimum-cost point; if none inside AOI, snap to AOI nearest the line midpoint.
      - Refine locally around the best point with a small grid in meters using the same weighted cost.

    Returns a dict with 'lat' and 'lng'.
    """

    try:
        aoi = load_wkb(bytes.fromhex(wkb_hex))
        if aoi is None or aoi.is_empty:
            raise DataProcessingError("Invalid AOI geometry")

        road_feature = nearest_road(wkb_hex)
        tx_feature = nearest_transmission_line(wkb_hex)

        if not road_feature and not tx_feature:
            rp = aoi.representative_point()
            return {"lat": float(rp.y), "lng": float(rp.x)}

        road_geom = shapely_shape(road_feature["geometry"]) if road_feature else None
        tx_geom = shapely_shape(tx_feature["geometry"]) if tx_feature else None

        road_nearest = None
        tx_nearest = None

        if road_geom is not None:
            _, road_nearest = nearest_points(aoi, road_geom)

        if tx_geom is not None:
            _, tx_nearest = nearest_points(aoi, tx_geom)

        if road_nearest is None and tx_nearest is not None:
            aoi_point, _ = nearest_points(aoi, tx_nearest)
            return {"lat": float(aoi_point.y), "lng": float(aoi_point.x)}

        if tx_nearest is None and road_nearest is not None:
            aoi_point, _ = nearest_points(aoi, road_nearest)
            return {"lat": float(aoi_point.y), "lng": float(aoi_point.x)}

        if road_nearest is not None and tx_nearest is not None:
            if road_nearest.distance(tx_nearest) < 1e-6:
                aoi_point, _ = nearest_points(aoi, road_nearest)
                return {"lat": float(aoi_point.y), "lng": float(aoi_point.x)}

        raw_line = LineString([road_nearest, tx_nearest])

        clipped = raw_line.intersection(aoi)

        if isinstance(clipped, LineString):
            search_line = clipped
        elif clipped.geom_type == "MultiLineString":
            search_line = max(clipped.geoms, key=lambda g: g.length) if len(clipped.geoms) > 0 else raw_line
        elif clipped.geom_type == "GeometryCollection":
            line_parts = [g for g in clipped.geoms if g.geom_type == "LineString"]
            search_line = max(line_parts, key=lambda g: g.length) if line_parts else raw_line
        else:
            search_line = raw_line

        if search_line.length == 0:
            aoi_point, _ = nearest_points(aoi, road_nearest)
            return {"lat": float(aoi_point.y), "lng": float(aoi_point.x)}

        to_5070 = Transformer.from_crs("EPSG:4326", "EPSG:5070", always_xy=True)
        to_4326 = Transformer.from_crs("EPSG:5070", "EPSG:4326", always_xy=True)

        def project_to_5070(geom):
            return transform(lambda x, y, z=None: to_5070.transform(x, y), geom)

        def project_to_4326(geom):
            return transform(lambda x, y, z=None: to_4326.transform(x, y), geom)

        road_5070 = project_to_5070(road_geom) if road_geom is not None else None
        tx_5070 = project_to_5070(tx_geom) if tx_geom is not None else None

        N = 75
        w_rd = 0.30
        w_tx = 0.70

        best_point = None
        best_cost = float("inf")

        for i in range(N + 1):
            p = search_line.interpolate(i / N, normalized=True)

            if not aoi.covers(p):
                continue

            pp = project_to_5070(p)
            d1 = pp.distance(road_5070) if road_5070 is not None else 0.0
            d2 = pp.distance(tx_5070) if tx_5070 is not None else 0.0

            cost = w_rd * d1 + w_tx * d2
            if cost < best_cost:
                best_cost = cost
                best_point = p

        if best_point is None:
            mid = raw_line.interpolate(0.5, normalized=True)
            aoi_point, _ = nearest_points(aoi, mid)
            best_point = aoi_point

        center_5070 = project_to_5070(best_point)
        bx, by = center_5070.x, center_5070.y

        for dx in range(-25, 26, 10):
            for dy in range(-25, 26, 10):
                cand_5070 = Point(bx + dx, by + dy)
                cand_4326 = project_to_4326(cand_5070)

                if not aoi.covers(cand_4326):
                    continue

                d1 = cand_5070.distance(road_5070) if road_5070 is not None else 0.0
                d2 = cand_5070.distance(tx_5070) if tx_5070 is not None else 0.0

                cost = w_rd * d1 + w_tx * d2
                if cost < best_cost:
                    best_cost = cost
                    best_point = cand_4326

        return {"lat": float(best_point.y), "lng": float(best_point.x)}

    except (DatabaseConnectionError, DataProcessingError):
        raise
    except Exception as e:
        logger.error(f"BESS point calculation failed {e}")
        raise DataProcessingError(f"Failed to compute BESS location {e}")

__all__ = [
    "nearest_road",
    "nearest_transmission_line",
    "find_bess_point_lat_lng",
]