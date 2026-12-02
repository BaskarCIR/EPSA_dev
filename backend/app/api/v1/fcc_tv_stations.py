from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List, Dict, Any
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, DatabaseError, DisconnectionError
import psycopg2
import json
import logging
import time

from shapely.geometry import shape
from shapely.ops import unary_union
from app.utils.geometry_repair import safe_unary_union
from contextlib import contextmanager

from app.core.database import get_db
from app.services.fb_db_service import DatabaseService
from app.services.section_data_source_resolver import section_data_source_resolver

# Set up logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

class DatabaseConnectionError(Exception):
    """Custom exception for database connection issues"""
    pass

class DataProcessingError(Exception):
    """Custom exception for data processing issues"""
    pass

@contextmanager
def get_db_connection_with_retry(max_retries=3, retry_delay=1):
    """Context manager for database connections with retry logic."""
    db = None
    last_error = None
    
    for attempt in range(max_retries):
        try:
            db = next(get_db())
            yield db
            # Success path - connection will be closed in finally block
            break
        except (OperationalError, DatabaseError, DisconnectionError, psycopg2.OperationalError) as e:
            last_error = e
            logger.warning(f"Database connection attempt {attempt + 1}/{max_retries} failed: {str(e)}")
            
            # Clean up failed connection
            if db:
                try:
                    db.close()
                except Exception as cleanup_error:
                    logger.warning(f"Error cleaning up failed connection: {cleanup_error}")
                finally:
                    db = None
            
            # If this was the last attempt, raise the error
            if attempt == max_retries - 1:
                logger.error(f"All {max_retries} database connection attempts failed")
                raise DatabaseConnectionError(f"Database connection failed after {max_retries} attempts: {str(last_error)}")
            
            # Wait before retrying with exponential backoff
            time.sleep(retry_delay * (attempt + 1))
            
        except Exception as e:
            last_error = e
            logger.error(f"Unexpected database error on attempt {attempt + 1}: {str(e)}")
            
            # Clean up connection on unexpected error
            if db:
                try:
                    db.close()
                except Exception as cleanup_error:
                    logger.warning(f"Error cleaning up connection after unexpected error: {cleanup_error}")
                finally:
                    db = None
            raise
        finally:
            # Ensure connection is always closed after successful use or final failure
            if db and (attempt == max_retries - 1 or last_error is None):
                try:
                    db.close()
                except Exception as cleanup_error:
                    logger.warning(f"Error in final connection cleanup: {cleanup_error}")

@contextmanager
def get_db_connection():
    """Context manager for database connections."""
    db = None
    try:
        db = next(get_db())
        yield db
    except Exception as e:
        logger.error(f"Database connection error: {str(e)}")
        raise
    finally:
        if db:
            db.close()

def clip_project_fcc_tv_stations(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip FCC TV stations within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles

    Returns:
        GeoJSON FeatureCollection with FCC TV stations ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    tv_stations_table = section_data_source_resolver.get_table_sync(
        "US",
        "aviation_communication_compliance",
        "tv_stations",
    )

    # Use provided center coordinates or calculate from boundary
    if center_lat is not None and center_lng is not None:
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_SetSRID(ST_MakePoint(:center_lng, :center_lat), 4326) AS geom
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_tv_stations AS (
            SELECT 
              t.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(t.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {tv_stations_table} t
            JOIN search_area sa ON ST_Intersects(t.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(t.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_tv_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_tv_stations
        """)
    else:
        # Fallback to original query using ST_Centroid
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_Centroid(geom) AS geom FROM aoi
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_tv_stations AS (
            SELECT 
              t.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(t.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {tv_stations_table} t
            JOIN search_area sa ON ST_Intersects(t.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(t.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_tv_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_tv_stations
        """)

    try:
        logger.info(f"Selecting FCC TV stations within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} FCC TV stations back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during FCC TV station clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_fcc_tv_stations: {e}")
        raise DataProcessingError(f"Failed to process FCC TV stations: {e}")

def clip_project_fcc_fm_stations(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip FCC FM stations within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles

    Returns:
        GeoJSON FeatureCollection with FCC FM stations ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    fm_stations_table = section_data_source_resolver.get_table_sync(
        "US",
        "aviation_communication_compliance",
        "fm_stations",
    )

    # Use provided center coordinates or calculate from boundary
    if center_lat is not None and center_lng is not None:
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_SetSRID(ST_MakePoint(:center_lng, :center_lat), 4326) AS geom
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_fm_stations AS (
            SELECT 
              f.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(f.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {fm_stations_table} f
            JOIN search_area sa ON ST_Intersects(f.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(f.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_fm_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_fm_stations
        """)
    else:
        # Fallback to original query using ST_Centroid
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_Centroid(geom) AS geom FROM aoi
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_fm_stations AS (
            SELECT 
              f.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(f.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {fm_stations_table} f
            JOIN search_area sa ON ST_Intersects(f.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(f.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_fm_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_fm_stations
        """)

    try:
        logger.info(f"Selecting FCC FM stations within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} FCC FM stations back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during FCC FM station clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_fcc_fm_stations: {e}")
        raise DataProcessingError(f"Failed to process FCC FM stations: {e}")

def clip_project_fcc_am_stations(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip FCC AM stations within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles

    Returns:
        GeoJSON FeatureCollection with FCC AM stations ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    am_stations_table = section_data_source_resolver.get_table_sync(
        "US",
        "aviation_communication_compliance",
        "am_stations",
    )

    # Use provided center coordinates or calculate from boundary
    if center_lat is not None and center_lng is not None:
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_SetSRID(ST_MakePoint(:center_lng, :center_lat), 4326) AS geom
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_am_stations AS (
            SELECT 
              a.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(a.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {am_stations_table} a
            JOIN search_area sa ON ST_Intersects(a.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(a.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_am_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_am_stations
        """)
    else:
        # Fallback to original query using ST_Centroid
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_Centroid(geom) AS geom FROM aoi
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_am_stations AS (
            SELECT 
              a.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(a.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {am_stations_table} a
            JOIN search_area sa ON ST_Intersects(a.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(a.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_am_stations) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_am_stations
        """)

    try:
        logger.info(f"Selecting FCC AM stations within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} FCC AM stations back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during FCC AM station clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_fcc_am_stations: {e}")
        raise DataProcessingError(f"Failed to process FCC AM stations: {e}")

def clip_project_fcc_asr_towers(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip FCC ASR towers within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles

    Returns:
        GeoJSON FeatureCollection with FCC ASR towers ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    asr_towers_table = section_data_source_resolver.get_table_sync(
        "US",
        "aviation_communication_compliance",
        "asr_towers",
    )

    # Use provided center coordinates or calculate from boundary
    if center_lat is not None and center_lng is not None:
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_SetSRID(ST_MakePoint(:center_lng, :center_lat), 4326) AS geom
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_asr_towers AS (
            SELECT 
              a.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(a.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {asr_towers_table} a
            JOIN search_area sa ON ST_Intersects(a.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(a.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_asr_towers) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_asr_towers
        """)
    else:
        # Fallback to original query using ST_Centroid
        sql = text(f"""
        WITH 
          aoi AS (
            SELECT ST_SetSRID(
                     ST_GeomFromWKB(decode(:wkb, 'hex')),
                     4326
                   ) AS geom
          ),
          centroid AS (
            SELECT ST_Centroid(geom) AS geom FROM aoi
          ),
          buffer_3857 AS (
            SELECT ST_Buffer(
                     ST_Transform(centroid.geom, 3857),
                     :buffer_m
                   ) AS geom_3857
            FROM centroid
          ),
          search_area AS (
            SELECT ST_Transform(geom_3857, 4326) AS geom
            FROM buffer_3857
          ),
          intersecting_asr_towers AS (
            SELECT 
              a.*,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(a.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {asr_towers_table} a
            JOIN search_area sa ON ST_Intersects(a.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(a.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_asr_towers) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_asr_towers
        """)

    try:
        logger.info(f"Selecting FCC ASR towers within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} FCC ASR towers back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during FCC ASR tower clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_fcc_asr_towers: {e}")
        raise DataProcessingError(f"Failed to process FCC ASR towers: {e}")
    
def fcc_tv_stations_infra(
    buildable_geojson: Dict[str, Any],
    search_radius_miles: float = 2.0,
    project_coordinates: List[float] = None
) -> Dict[str, Any]:
    """
    Performs FCC TV and FM station infrastructure analysis within a radius from project boundary.
    
    Args:
        buildable_geojson: GeoJSON with project buildable areas
        search_radius_miles: Radius (in miles) for clipping FCC stations (default: 2.0)

    Returns:
        Dict with FCC TV and FM station GeoJSON data and summary
    """
    try:
        # Step 1: Union geometries & convert to WKB hex with repair
        shapes = [shape(f["geometry"]) for f in buildable_geojson["features"]]
        if not shapes:
            raise DataProcessingError("No buildable geometries provided")
        
        # Use safe union with geometry repair
        aoi_union = safe_unary_union(shapes)
        if aoi_union is None:
            raise DataProcessingError("Failed to create union geometry")
            
        boundary_wkb_hex = aoi_union.wkb_hex
        logger.info("Project boundary union and WKB hex conversion completed")
        
        # Use project coordinates if available, otherwise use centroid from union
        if project_coordinates and len(project_coordinates) == 2:
            center_lat = float(project_coordinates[0])
            center_lng = float(project_coordinates[1])
            logger.info(f"Using stored project center point: lat={center_lat}, lng={center_lng}")
        else:
            # Fallback to centroid from union
            center_point = aoi_union.centroid
            center_lat = center_point.y
            center_lng = center_point.x
            logger.info(f"Using calculated center point: lat={center_lat}, lng={center_lng}")
        
        # Step 2: Call clipping functions for TV, FM, and AM stations
        tv_stations_geojson = clip_project_fcc_tv_stations(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped FCC TV stations successfully")
        
        fm_stations_geojson = clip_project_fcc_fm_stations(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped FCC FM stations successfully")
        
        am_stations_geojson = clip_project_fcc_am_stations(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped FCC AM stations successfully")
        
        asr_towers_geojson = clip_project_fcc_asr_towers(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped FCC ASR towers successfully")
        
        # Step 3: Calculate totals
        total_tv = len(tv_stations_geojson["features"])
        total_fm = len(fm_stations_geojson["features"])
        total_am = len(am_stations_geojson["features"])
        total_asr = len(asr_towers_geojson["features"])
        total_towers = total_tv + total_fm + total_am + total_asr
        
        # Step 4: Format and return
        return {
            "search_radius_miles": search_radius_miles,
            "total_towers": total_towers,
            "total_tv_stations": total_tv,
            "total_fm_stations": total_fm,
            "total_am_stations": total_am,
            "total_asr_towers": total_asr,
            "tv_stations": tv_stations_geojson,
            "fm_stations": fm_stations_geojson,
            "am_stations": am_stations_geojson,
            "asr_towers": asr_towers_geojson
        }

    except (DatabaseConnectionError, DataProcessingError):
        raise
    except Exception as e:
        logger.error(f"Error in fcc_tv_stations_infra: {e}")
        raise DataProcessingError(f"Error in fcc_tv_stations_infra: {e}")

