from typing import Optional, List, Set
import logging
from contextlib import contextmanager
from sqlalchemy import text

from app.core.database import get_db
from app.services.storage_service import storage_service
from app.services.section_data_source_resolver import section_data_source_resolver
from fastapi import HTTPException
from pydantic import BaseModel
import json


logger = logging.getLogger(__name__)


@contextmanager
def get_db_connection():
    """
    Context manager that yields a SQLAlchemy session and ensures cleanup.
    Mirrors the pattern used in other endpoint modules.
    """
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


def query_iso_name_by_point(
    lat: float,
    lng: float,
    country_code: str = "US",
) -> Optional[str]:
    """
    Return the ISO name for a given WGS84 point by querying the
    independent_system_operators table (MultiPolygon geometry in EPSG:4326).

    The function attempts to resolve the human-readable ISO name by checking
    common name columns. If no intersecting ISO region is found, returns None.
    """
    iso_table = section_data_source_resolver.get_table_sync(
        country_code, "iso_procedure_timeline", "independent_system_operators"
    )
    sql = text(
        f"""
        SELECT
            COALESCE(
                iso_name,
                name,
                iso,
                operator,
                short_name
            ) AS iso_name
        FROM {iso_table}
        WHERE ST_Intersects(
            geometry,
            ST_SetSRID(ST_Point(:lng, :lat), 4326)
        )
        LIMIT 1
        """
    )

    try:
        with get_db_connection() as conn:
            row = conn.execute(sql, {"lat": lat, "lng": lng}).fetchone()
            return row[0] if row and row[0] else None
    except Exception as e:
        logger.error(f"Error querying ISO name: {str(e)}")
        return None


def query_iso_names_by_geometry(
    geometry_geojson: dict,
    country_code: str = "US",
) -> list[str]:
    """
    Return a list of distinct ISO names that intersect the provided
    GeoJSON geometry (assumed WGS84, EPSG:4326).
    """
    if not geometry_geojson:
        return []

    # Normalize input GeoJSON to a pure Geometry (or GeometryCollection)
    normalized_geometry: dict
    try:
        geom_type = geometry_geojson.get("type")
        if geom_type == "Feature":
            normalized_geometry = geometry_geojson.get("geometry")
        elif geom_type == "FeatureCollection":
            features = geometry_geojson.get("features", [])
            geometries = [f.get("geometry") for f in features if f.get("geometry")]
            normalized_geometry = {
                "type": "GeometryCollection",
                "geometries": geometries
            }
        else:
            # Assume already a Geometry object
            normalized_geometry = geometry_geojson
    except Exception as e:
        logger.error(f"Invalid GeoJSON provided: {str(e)}")
        return []

    try:
        iso_table = section_data_source_resolver.get_table_sync(
            country_code, "iso_procedure_timeline", "independent_system_operators"
        )
        with get_db_connection() as conn:
            sql = text(
                f"""
                SELECT DISTINCT 
                    name AS iso_name
                FROM {iso_table}
                WHERE ST_Intersects(
                    geometry,
                    ST_SetSRID(
                        ST_GeomFromGeoJSON(:geom_json),
                        4326
                    )
                )
                AND name IS NOT NULL AND name <> ''
                ORDER BY name
                """
            )

            rows = conn.execute(sql, {"geom_json": json.dumps(normalized_geometry)}).fetchall()
            return [r[0] for r in rows if r and r[0]]
    except Exception as e:
        logger.error(f"Error querying ISO names by geometry: {str(e)}")
        return []

def get_iso_timeline_image_url(iso_name: str, expiration_seconds: int = 3600) -> Optional[str]:
    """
    Generate a signed URL for an ISO timeline/procedure image stored in Firebase Storage.

    Looks under the folder:
      ISO_procedure_timeline/{iso_name}.{ext}
    Tries common image extensions (.png, .jpg, .jpeg) and returns the first match.
    Returns None if no image is found.
    """
    if not iso_name:
        return None

    base_path = f"ISO_procedure_timeline/{iso_name}"
    candidate_paths = [
        f"{base_path}.png",
        f"{base_path}.jpg",
        f"{base_path}.jpeg",
    ]

    for path in candidate_paths:
        try:
            url = storage_service.get_signed_url(path, expiration_seconds=expiration_seconds)
            if url:
                return url
        except Exception as e:
            # Continue trying other extensions if this one fails or doesn't exist
            logger.debug(f"No image at {path}: {str(e)}")

    return None



class ISOTimelineRequest(BaseModel):
    geometry: dict  # GeoJSON geometry


class ISOTimelineResponse(BaseModel):
    summary: Optional[str] = None
    items: list[dict]  # [{ iso_name, image_url }]


async def get_iso_procedure_timeline(request: ISOTimelineRequest) -> ISOTimelineResponse:
    """
    Given a GeoJSON geometry:
      1) Query Postgres (independent_system_operators) to get all ISO names intersecting the geometry.
      2) For each ISO name, fetch a signed URL for ISO's procedure/timeline image from Firebase Storage:
         ISO_procedure_timeline/{iso_name}.{png|jpg|jpeg}
    """
    if not request.geometry:
        raise HTTPException(status_code=400, detail="geometry (GeoJSON) is required")

    # 1) All ISO names intersecting provided geometry
    iso_names = query_iso_names_by_geometry(request.geometry)

    # 2) For each ISO, resolve image URL
    items: list[dict] = []
    for name in iso_names:
        url = get_iso_timeline_image_url(name, expiration_seconds=360000)
        items.append({
            "iso_name": name,
            "image_url": url
        })

    summary_text = (
        "Independent System Operators (ISOs) follow structured interconnection procedures to evaluate and approve "
        "new or modified generation resources for connection to the transmission system. While terminology, timelines, "
        "and cost requirements vary by ISO, the overall process follows a consistent, staged framework.\n\n"
        "In general, the interconnection lifecycle includes:\n\n"
        "1) Pre-application and screening, where developers assess grid conditions and potential constraints.\n\n"
        "2) Interconnection request submission, during which project details, site control, and deposits are provided "
        "and a queue position is established.\n\n"
        "3) System studies, conducted by the ISO and transmission owners to evaluate reliability impacts and identify "
        "required network upgrades.\n\n"
        "4) Agreement execution, defining technical requirements, cost responsibilities, and construction obligations.\n\n"
        "5) Construction, testing, and commercial operation, culminating in approval for market participation.\n\n"
        "The accompanying flowchart illustrates how these stages are implemented for the selected ISO, highlighting the "
        "sequence of steps, key decision points, and indicative timelines specific to that market."
    )

    return ISOTimelineResponse(summary=summary_text, items=items)
