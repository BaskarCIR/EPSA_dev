# The report and export workers import backend/app/api at runtime, so changes here must
# rebuild epsa-report-worker and epsa-export-worker as well as epsa-backend-api. The
# paths-filter in .github/workflows/deploy.yml only matched the API image before, which
# left the workers running stale datacenter query code after a deploy.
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
    from app.core.database import SessionLocal
    
    db = None
    last_error = None
    
    for attempt in range(max_retries):
        db = None
        try:
            # Create session directly instead of using generator
            db = SessionLocal()
            try:
                yield db
                # Success - commit and return
                db.commit()
                return
            except (OperationalError, DatabaseError, DisconnectionError, psycopg2.OperationalError) as e:
                # Connection error during query - retry
                last_error = e
                logger.warning(f"Database error during query (attempt {attempt + 1}/{max_retries}): {str(e)}")
                
                if db:
                    try:
                        db.rollback()
                        db.close()
                    except:
                        pass
                    db = None
                
                if attempt == max_retries - 1:
                    raise DatabaseConnectionError(f"Database connection failed after {max_retries} attempts: {str(last_error)}")
                
                time.sleep(retry_delay * (attempt + 1))
                continue
            except Exception as e:
                # Non-retryable error
                if db:
                    try:
                        db.rollback()
                        db.close()
                    except:
                        pass
                    db = None
                raise
                
        except (OperationalError, DatabaseError, DisconnectionError, psycopg2.OperationalError) as e:
            # Connection error during setup
            last_error = e
            logger.warning(f"Database connection attempt {attempt + 1}/{max_retries} failed: {str(e)}")
            
            if db:
                try:
                    db.close()
                except:
                    pass
                db = None
            
            if attempt == max_retries - 1:
                raise DatabaseConnectionError(f"Database connection failed after {max_retries} attempts: {str(last_error)}")
            
            time.sleep(retry_delay * (attempt + 1))
            
        except Exception as e:
            # Other errors - don't retry
            if db:
                try:
                    db.close()
                except:
                    pass
                db = None
            raise
        finally:
            # Always close on exit
            if db:
                try:
                    db.close()
                except:
                    pass
                db = None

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

def clip_project_datacenters(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Clip datacenters within specified radius, ordered by distance from project boundary.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles
        center_lat: Optional center latitude
        center_lng: Optional center longitude

    Returns:
        GeoJSON FeatureCollection with datacenters ordered by distance_from_edge
    """
    buffer_m = miles * 1609.34  # miles → meters
    datacenters_table = section_data_source_resolver.get_table_sync(
        "US",
        "existing_datacenters",
        "datacenters",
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
          intersecting_datacenters AS (
            SELECT 
              d.unique_id AS id,
              d.name,
              d.companyname AS companyname,
              TRIM(
                CONCAT_WS(', ',
                  NULLIF(TRIM(d.address), ''),
                  NULLIF(TRIM(d.city), ''),
                  NULLIF(TRIM(d.statename), '')
                )
              ) AS address,
              d.capacitytype AS type,
              COALESCE(d.map_image_firebase_url, NULL) AS map_image_firebase_url,
              d.geom,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(d.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {datacenters_table} d
            JOIN search_area sa ON ST_Intersects(d.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(d.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_datacenters) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_datacenters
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
          intersecting_datacenters AS (
            SELECT 
              d.unique_id AS id,
              d.name,
              d.companyname AS companyname,
              TRIM(
                CONCAT_WS(', ',
                  NULLIF(TRIM(d.address), ''),
                  NULLIF(TRIM(d.city), ''),
                  NULLIF(TRIM(d.statename), ''),
                  NULLIF(TRIM(d.zip), '')
                )
              ) AS address,
              d.capacitytype AS type,
              COALESCE(d.map_image_firebase_url, NULL) AS map_image_firebase_url,
              d.geom,
              ST_Distance(
                ST_Transform(ST_Boundary(aoi.geom), 5070),
                ST_Transform(d.geom, 5070)
              ) / 1609.34 AS distance_from_edge
            FROM {datacenters_table} d
            JOIN search_area sa ON ST_Intersects(d.geom, sa.geom)
            JOIN aoi ON true
            WHERE ST_IsValid(d.geom)
          )
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', to_jsonb(intersecting_datacenters) - 'geom'
            ) ORDER BY distance_from_edge
          ), '[]'::jsonb)
        ) AS geojson
        FROM intersecting_datacenters
        """)

    try:
        logger.info(f"Selecting datacenters within {miles}-mile radius, ordered by distance")
        with get_db_connection_with_retry() as conn:
            params = {"wkb": boundary_wkb_hex, "buffer_m": buffer_m}
            if center_lat is not None and center_lng is not None:
                params.update({
                    "center_lat": center_lat,
                    "center_lng": center_lng
                })
            
            result = conn.execute(sql, params).scalar()
            geojson = result or {"type": "FeatureCollection", "features": []}

            logger.info(f"Got {len(geojson['features'])} datacenters back from DB")
            return geojson
    except DatabaseConnectionError:
        logger.error("Database connection failed during datacenter clipping")
        raise
    except Exception as e:
        error_msg = str(e)
        logger.error(f"Error in clip_project_datacenters: {error_msg}", exc_info=True)
        # Provide more specific error message
        if 'column' in error_msg.lower() and 'does not exist' in error_msg.lower():
            raise DataProcessingError(f"Database column error - please ensure 'map_image_firebase_url' column exists in us_datacenters table: {error_msg}")
        raise DataProcessingError(f"Failed to process datacenters: {error_msg}")
    
def datacenterinfra(
    buildable_geojson: Dict[str, Any],
    search_radius_miles: float = 10.0,
    project_coordinates: List[float] = None
) -> Dict[str, Any]:
    """
    Performs datacenter infrastructure analysis within a radius from project boundary.
    
    Args:
        buildable_geojson: GeoJSON with project buildable areas
        search_radius_miles: Radius (in miles) for clipping datacenters (default: 10.0)
        project_coordinates: Optional [lat, lng] for project center

    Returns:
        Dict with datacenter GeoJSON data and summary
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
        datacenters_geojson = clip_project_datacenters(boundary_wkb_hex, search_radius_miles, center_lat, center_lng)
        logger.info("Clipped datacenters successfully")
        
        # Step 3: Format and return
        return {
            "search_radius_miles": search_radius_miles,
            "total_datacenters": len(datacenters_geojson["features"]),
            "datacenters": datacenters_geojson
        }

    except (DatabaseConnectionError, DataProcessingError):
        raise
    except Exception as e:
        logger.error(f"Error in datacenterinfra: {e}")
        raise DataProcessingError(f"Error in datacenterinfra: {e}")

def get_state_datacenter_count(state_name: str) -> Dict[str, Any]:
    """
    Get the total count of datacenters in a given state.
    
    Args:
        state_name: Full state name (e.g., "Tennessee", "California", "Alabama")
    
    Returns:
        Dict with total_datacenters count and state_name
    """
    try:
        datacenters_table = section_data_source_resolver.get_table_sync(
            "US",
            "existing_datacenters",
            "datacenters",
        )
        sql = text(f"""
            SELECT COUNT(*) as total_datacenters
            FROM {datacenters_table}
            WHERE UPPER(TRIM(statename)) = UPPER(TRIM(:state_name))
            AND ST_IsValid(geom)
        """)
        
        logger.info(f"Querying datacenter count for state: {state_name}")
        with get_db_connection_with_retry() as conn:
            result = conn.execute(sql, {"state_name": state_name}).fetchone()
            total_count = result[0] if result else 0
            
            logger.info(f"Found {total_count} datacenters in state {state_name}")
            return {
                "state_name": state_name,
                "total_datacenters": total_count
            }
    except DatabaseConnectionError:
        logger.error("Database connection failed during state datacenter count query")
        raise
    except Exception as e:
        logger.error(f"Error in get_state_datacenter_count: {e}")
        raise DataProcessingError(f"Failed to get state datacenter count: {e}")

