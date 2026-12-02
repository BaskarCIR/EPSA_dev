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

def clip_project_powerplants(boundary_wkb_hex: str, miles: float, center_lat: float = None, center_lng: float = None) -> Dict[str, Any]:
    """
    Power plants inside a circle around the project center, plus the wind plant
    that owns turbines inside that same circle.

    The circle is the historical search ring: geodesic miles around
    project_coordinates when present, otherwise the AOI centroid. Turbines
    inside that circle are returned separately so the map can draw their icons.
    They are not plant rows. A turbine project inside the circle also pulls in
    its wind plant (name match, otherwise the nearest wind plant), even when
    that plant point sits outside the circle.

    Args:
        boundary_wkb_hex: WKB hex string of the project boundary
        miles: Search radius in miles
        center_lat: Optional project latitude. With center_lng, this is the circle center.
        center_lng: Optional project longitude.

    Returns:
        Dict with powerplants and wind_turbines FeatureCollections
    """
    buffer_m = miles * 1609.344  # miles → meters
    # A name-matched or nearest wind plant must sit near its turbines.
    plant_match_m = 25 * 1609.344
    powerplant_table = section_data_source_resolver.get_table_sync(
        "US",
        "powerplants",
        "powerplant",
    )
    wind_turbine_table = section_data_source_resolver.get_table_sync(
        "US",
        "powerplants",
        "wind_turbines",
    )

    sql = text(f"""
    WITH
      aoi AS (
        SELECT ST_SetSRID(
                 ST_GeomFromWKB(decode(:wkb, 'hex')),
                 4326
               ) AS geom
      ),
      center AS (
        SELECT CASE
          WHEN :center_lat IS NOT NULL AND :center_lng IS NOT NULL
            THEN ST_SetSRID(ST_MakePoint(:center_lng, :center_lat), 4326)
          ELSE ST_Centroid(aoi.geom)
        END AS geom
        FROM aoi
      ),
      search_box AS (
        SELECT ST_Envelope(
                 ST_Buffer(center.geom::geography, :buffer_m)::geometry
               ) AS geom
        FROM center
      ),
      plants_in_circle AS (
        SELECT
          p.id, p.state, p.name, p.owner, p.started_year, p.retired_year,
          p.fuel, p.capacity_mw, p.geometry,
          ST_Distance(p.geometry::geography, aoi.geom::geography) / 1609.344
            AS distance_from_edge
        FROM {powerplant_table} p
        CROSS JOIN center
        CROSS JOIN aoi
        CROSS JOIN search_box
        WHERE p.geometry && search_box.geom
          AND ST_DWithin(p.geometry::geography, center.geom::geography, :buffer_m)
          AND ST_IsValid(p.geometry)
      ),
      turbine_projects AS (
        SELECT
          btrim(t.project_name) AS project_name,
          ST_Centroid(ST_Collect(t.geom)) AS geom
        FROM {wind_turbine_table} t
        CROSS JOIN center
        CROSS JOIN search_box
        WHERE t.geom && search_box.geom
          AND ST_DWithin(t.geom::geography, center.geom::geography, :buffer_m)
          AND t.project_name IS NOT NULL
          AND length(btrim(t.project_name)) >= 4
        GROUP BY btrim(t.project_name)
      ),
      wind_plants_for_turbines AS (
        SELECT DISTINCT ON (p.id)
          p.id, p.state, p.name, p.owner, p.started_year, p.retired_year,
          p.fuel, p.capacity_mw, p.geometry,
          ST_Distance(p.geometry::geography, aoi.geom::geography) / 1609.344
            AS distance_from_edge
        FROM turbine_projects tp
        CROSS JOIN aoi
        JOIN LATERAL (
          SELECT
            plant.*,
            CASE
              WHEN lower(btrim(plant.name)) = lower(tp.project_name)
                OR lower(btrim(plant.name)) LIKE lower(tp.project_name) || '%'
                OR (
                  length(btrim(plant.name)) >= 4
                  AND lower(tp.project_name) LIKE lower(btrim(plant.name)) || '%'
                )
              THEN 0
              ELSE 1
            END AS match_rank
          FROM {powerplant_table} plant
          WHERE lower(btrim(plant.fuel)) = 'wind'
            AND ST_IsValid(plant.geometry)
            AND (
              (
                (
                  lower(btrim(plant.name)) = lower(tp.project_name)
                  OR lower(btrim(plant.name)) LIKE lower(tp.project_name) || '%'
                  OR (
                    length(btrim(plant.name)) >= 4
                    AND lower(tp.project_name) LIKE lower(btrim(plant.name)) || '%'
                  )
                )
                AND ST_DWithin(
                  plant.geometry::geography, tp.geom::geography, :plant_match_m
                )
              )
              OR ST_DWithin(
                plant.geometry::geography, tp.geom::geography, :plant_match_m
              )
            )
          ORDER BY match_rank, plant.geometry::geography <-> tp.geom::geography
          LIMIT 1
        ) p ON true
        ORDER BY p.id, p.match_rank
      ),
      nearby AS (
        SELECT DISTINCT ON (id)
          id, state, name, owner, started_year, retired_year,
          fuel, capacity_mw, geometry, distance_from_edge
        FROM (
          SELECT * FROM plants_in_circle
          UNION ALL
          SELECT
            id, state, name, owner, started_year, retired_year,
            fuel, capacity_mw, geometry, distance_from_edge
          FROM wind_plants_for_turbines
        ) combined
        ORDER BY id, distance_from_edge
      ),
      turbines_in_circle AS (
        SELECT
          t.case_id,
          btrim(t.project_name) AS project_name,
          t.turbine_capacity,
          t.geom,
          ST_Distance(t.geom::geography, aoi.geom::geography) / 1609.344
            AS distance_from_edge
        FROM {wind_turbine_table} t
        CROSS JOIN center
        CROSS JOIN aoi
        CROSS JOIN search_box
        WHERE t.geom && search_box.geom
          AND ST_DWithin(t.geom::geography, center.geom::geography, :buffer_m)
          AND ST_IsValid(t.geom)
      )
    SELECT jsonb_build_object(
      'powerplants', jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geometry)::jsonb,
              'properties', to_jsonb(nearby) - 'geometry'
            ) ORDER BY distance_from_edge
          )
          FROM nearby
        ), '[]'::jsonb)
      ),
      'wind_turbines', jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(geom)::jsonb,
              'properties', jsonb_build_object(
                'case_id', case_id,
                'project_name', project_name,
                'turbine_capacity', turbine_capacity,
                'distance_from_edge', distance_from_edge
              )
            ) ORDER BY distance_from_edge
          )
          FROM turbines_in_circle
        ), '[]'::jsonb)
      )
    ) AS geojson
    """)

    try:
        logger.info(
            f"Selecting power plants within a {miles}-mile circle of the project center, "
            "and wind plants for turbines inside that circle"
        )
        with get_db_connection_with_retry() as conn:
            result = conn.execute(
                sql,
                {
                    "wkb": boundary_wkb_hex,
                    "buffer_m": buffer_m,
                    "plant_match_m": plant_match_m,
                    "center_lat": center_lat,
                    "center_lng": center_lng,
                },
            ).scalar() or {}
            powerplants = result.get("powerplants") or {"type": "FeatureCollection", "features": []}
            wind_turbines = result.get("wind_turbines") or {"type": "FeatureCollection", "features": []}

            logger.info(
                f"Got {len(powerplants.get('features') or [])} power plants and "
                f"{len(wind_turbines.get('features') or [])} wind turbines inside the circle"
            )
            return {"powerplants": powerplants, "wind_turbines": wind_turbines}
    except DatabaseConnectionError:
        logger.error("Database connection failed during power plant clipping")
        raise
    except Exception as e:
        logger.error(f"Error in clip_project_powerplants: {e}")
        raise DataProcessingError(f"Failed to process power plants: {e}")
    
def powerplantinfra(
    buildable_geojson: Dict[str, Any],
    search_radius_miles: float = 10.0,
    project_coordinates: List[float] = None
) -> Dict[str, Any]:
    """
    Performs power plant infrastructure analysis within a circle around the project center.

    Wind turbines inside that circle are returned for the map icons and are not
    plant-table rows. Each turbine project also adds its nearest wind plant so a
    farm whose turbines enter the circle is represented even when the plant
    point itself is outside.

    Args:
        buildable_geojson: GeoJSON with project buildable areas
        search_radius_miles: Radius (in miles) of the centroid circle (default: 10.0)
        project_coordinates: Optional [lat, lng] used as the circle center

    Returns:
        Dict with power plant GeoJSON data and summary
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

        # Step 2: Plants inside the centroid circle, plus wind plants for turbines in it.
        center_lat = None
        center_lng = None
        if project_coordinates and len(project_coordinates) >= 2:
            center_lat = float(project_coordinates[0])
            center_lng = float(project_coordinates[1])
        clipped = clip_project_powerplants(
            boundary_wkb_hex,
            search_radius_miles,
            center_lat,
            center_lng,
        )
        logger.info("Clipped power plants successfully")
        
        # Step 3: Format and return. Turbines stay out of the plant list.
        powerplants_geojson = clipped["powerplants"]
        return {
            "search_radius_miles": search_radius_miles,
            "total_powerplants": len(powerplants_geojson["features"]),
            "powerplants": powerplants_geojson,
            "wind_turbines": clipped["wind_turbines"],
        }

    except (DatabaseConnectionError, DataProcessingError):
        raise
    except Exception as e:
        logger.error(f"Error in powerplantinfra: {e}")
        raise DataProcessingError(f"Error in powerplantinfra: {e}")