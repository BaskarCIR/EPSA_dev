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

def clip_project_waterbodies(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip water bodies within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles (default: 2.0)
        center_lat: Optional center latitude
        center_lng: Optional center longitude

    Returns:
        GeoJSON FeatureCollection with water bodies ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    waterbodies_table = section_data_source_resolver.get_table_sync(
        "US",
        "waterbodies",
        "waterbodies",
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
          intersecting_waterbodies AS (
            SELECT 
              w.id3dhp,
              w.featuretypelabel,
              w.geom,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(w.geom, 5070)
              ) / 1609.34 AS distance_from_edge,
              ST_Area(ST_Transform(w.geom, 5070)) * 0.000247105 AS area_acres
            FROM {waterbodies_table} w
            JOIN search_area sa ON ST_Intersects(w.geom, sa.geom)
            JOIN aoi ON true
            WHERE w.geom IS NOT NULL
            AND ST_IsValid(w.geom)
            AND ST_Area(ST_Transform(w.geom, 5070)) * 0.000247105 >= 0.1
            ORDER BY distance_from_edge
            LIMIT 50
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', jsonb_build_object(
                'id3dhp', id3dhp,
                'featuretypelabel', featuretypelabel,
                'distance_from_edge', distance_from_edge
              )
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_waterbodies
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
          intersecting_waterbodies AS (
            SELECT 
              w.id3dhp,
              w.featuretypelabel,
              w.geom,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(w.geom, 5070)
              ) / 1609.34 AS distance_from_edge,
              ST_Area(ST_Transform(w.geom, 5070)) * 0.000247105 AS area_acres
            FROM {waterbodies_table} w
            JOIN search_area sa ON ST_Intersects(w.geom, sa.geom)
            JOIN aoi ON true
            WHERE w.geom IS NOT NULL
            AND ST_IsValid(w.geom)
            AND ST_Area(ST_Transform(w.geom, 5070)) * 0.000247105 >= 0.1
            ORDER BY distance_from_edge
            LIMIT 50
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', jsonb_build_object(
                'id3dhp', id3dhp,
                'featuretypelabel', featuretypelabel,
                'distance_from_edge', distance_from_edge
              )
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_waterbodies
        """)

    try:
        logger.info(f"Selecting water bodies within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} water bodies back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during water bodies clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_waterbodies: {e}")
        raise DataProcessingError(f"Failed to process water bodies: {e}")
    
def waterbodiesinfra(
    buildable_geojson: Dict[str, Any],
    search_radius_miles: float = 2.0,
    project_coordinates: List[float] = None
) -> Dict[str, Any]:
    """
    Performs water bodies infrastructure analysis within a radius from project boundary.
    
    Args:
        buildable_geojson: GeoJSON with project buildable areas
        search_radius_miles: Radius (in miles) for clipping water bodies (default: 2.0)
        project_coordinates: Optional project center coordinates [lat, lng]

    Returns:
        Dict with water bodies GeoJSON data and summary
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
        
        # Step 2: Call clipping function
        waterbodies_geojson = clip_project_waterbodies(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped water bodies successfully")
        
        # Step 3: Format and return
        return {
            "search_radius_miles": search_radius_miles,
            "total_waterbodies": len(waterbodies_geojson["features"]),
            "waterbodies": waterbodies_geojson
        }

    except (DatabaseConnectionError, DataProcessingError):
        raise
    except Exception as e:
        logger.error(f"Error in waterbodiesinfra: {e}")
        raise DataProcessingError(f"Error in waterbodiesinfra: {e}")

