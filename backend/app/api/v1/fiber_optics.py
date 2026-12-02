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

def clip_project_fiber_optics(boundary_wkb_hex: str) -> Dict[str, Any]:
    """
    Get fiber optics data that intersects with AOI boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary

    Returns:
        GeoJSON FeatureCollection with fiber optics data that intersects AOI
    """
    fiber_table = section_data_source_resolver.get_table_sync(
        "US",
        "fiber_optics",
        "fiber",
    )

    sql = text(f"""
    WITH 
      aoi AS (
        SELECT ST_SetSRID(
                 ST_GeomFromWKB(decode(:wkb, 'hex')),
                 4326
               ) AS geom
      ),
      -- The table has one row per FCC broadband location, tagged with its H3 hexagon. As the manual
      -- DDRs read the FCC map, only the hexagons that intersect the site and the services in them
      -- are reported (no location counts).
      intersecting_fiber AS (
        SELECT DISTINCT
          f.provider_id,
          f.brand_name,
          f.technology,
          f.max_advertised_download_speed,
          f.max_advertised_upload_speed,
          f.low_latency,
          f.business_residential_code,
          f.state,
          f.geom,
          0.0 AS distance_from_edge
        FROM {fiber_table} f
        JOIN aoi ON ST_Intersects(f.geom, aoi.geom)
        WHERE f.geom IS NOT NULL
        AND ST_IsValid(f.geom)
        LIMIT 500
      )
    SELECT jsonb_build_object(
      'type', 'FeatureCollection',
      'features', COALESCE(jsonb_agg(
        jsonb_build_object(
          'type', 'Feature',
          'geometry', ST_AsGeoJSON(geom)::jsonb,
          'properties', jsonb_build_object(
            'provider_id', provider_id,
            'brand_name', brand_name,
            'technology', technology,
            'max_advertised_download_speed', max_advertised_download_speed,
            'max_advertised_upload_speed', max_advertised_upload_speed,
            'low_latency', low_latency,
            'business_residential_code', business_residential_code,
            'state', state,
            'distance_from_edge', distance_from_edge
          )
        )
      ), '[]'::jsonb)
    ) AS geojson
    FROM intersecting_fiber
    """)

    try:
        with get_db_connection_with_retry() as db:
            result = db.execute(
                sql,
                {
                    "wkb": boundary_wkb_hex,
                },
            )
            row = result.fetchone()
            if row and row[0]:
                geojson = row[0]
                logger.info(f"Found {len(geojson.get('features', []))} fiber optics locations")
                return geojson
            else:
                logger.info("No fiber optics locations found")
                return {"type": "FeatureCollection", "features": []}
    except DatabaseConnectionError:
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_fiber_optics: {e}")
        raise DataProcessingError(f"Failed to process fiber optics: {e}")
    
def fiberopticsinfra(
    buildable_geojson: Dict[str, Any],
    search_radius_miles: float = 0.0,
    project_coordinates: List[float] = None
) -> Dict[str, Any]:
    """
    Performs fiber optics infrastructure analysis for data that intersects with AOI boundary.
    
    Args:
        buildable_geojson: GeoJSON with project buildable areas
        search_radius_miles: Not used (kept for API compatibility)
        project_coordinates: Not used (kept for API compatibility)

    Returns:
        Dict with fiber optics GeoJSON data and summary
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
        
        # Step 2: Call clipping function - intersect directly with AOI boundary
        fiber_geojson = clip_project_fiber_optics(boundary_wkb_hex)
        logger.info("Clipped fiber optics successfully")
        
        features = fiber_geojson.get("features", [])
        hexagons = len({json.dumps(f.get("geometry"), sort_keys=True) for f in features})
        return {
            # Kept under its old name for existing readers: now the number of service hexagons
            # intersecting the site, not a count of FCC location records.
            "total_fiber_locations": hexagons,
            "total_hexagons": hexagons,
            "search_radius_miles": 0.0,  # No buffer used
            "fiber_optics": fiber_geojson
        }
    except DatabaseConnectionError:
        raise
    except Exception as e:
        logger.error(f"Error in fiberopticsinfra: {e}")
        raise DataProcessingError(f"Error in fiberopticsinfra: {e}")

