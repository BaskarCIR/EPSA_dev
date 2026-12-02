from fastapi import HTTPException
from pydantic import BaseModel
from typing import Dict, Any, Optional, List
from sqlalchemy import text
from app.core.database import get_db
from app.services.section_data_source_resolver import section_data_source_resolver
import logging
import json
import re

logger = logging.getLogger(__name__)


class PermittingRequest(BaseModel):
    project_id: str
    latitude: float
    longitude: float
    county: Optional[str] = None
    state_code: Optional[str] = None
    geojson: Optional[Dict[str, Any]] = None
    project_type: Optional[str] = None
    # Hybrid projects: every technology (primary first). Permits of any of them apply.
    project_types: Optional[List[str]] = None


def _row_to_dict(row) -> Dict[str, Any]:
    """Convert a SQLAlchemy row to a plain dict."""
    return {
        "record_id": row[0],
        "jurisdiction_level": row[1],
        "state_code": row[2],
        "permit_approval": row[3],
        "regulatory_authority": row[4],
        "description": row[5],
        "when_required": row[6],
        "estimated_cost": row[7],
        "timeline": row[8],
        "comments": row[9],
        "remarks": row[10],
    }


def _permit_test_row_to_dict(row) -> Dict[str, Any]:
    """Convert permit_test query row to a plain dict."""
    return {
        "record_id": None,
        "jurisdiction_level": row[0],
        "state_code": None,
        "permit_approval": row[1],
        "regulatory_authority": row[2],
        "description": row[3],
        "when_required": row[4],
        "estimated_cost": row[5],
        "timeline": row[6],
        "comments": None,
        "remarks": None,
        "bucket_type": row[7],
        "county_name": row[8],
        "ahj_name": row[9],
    }


def _normalize_key(value: Optional[str]) -> str:
    return (value or "").strip().lower()


def _permit_key(permit: Dict[str, Any]) -> tuple[str, str]:
    return (
        _normalize_key(permit.get("bucket_type")),
        _normalize_key(permit.get("permit_approval")),
    )


def _county_variants(county: Optional[str]) -> Dict[str, str]:
    raw = (county or "").strip()
    no_suffix = re.sub(r"\s+county$", "", raw, flags=re.IGNORECASE).strip()
    with_suffix = f"{no_suffix} County".strip() if no_suffix else ""
    return {
        "raw": raw,
        "no_suffix": no_suffix,
        "with_suffix": with_suffix,
    }


def _normalize_bucket_type(project_type: Optional[str]) -> Optional[str]:
    raw = (project_type or "").strip().lower()
    if not raw:
        return None
    aliases = {
        "data center": "datacentre",
        "datacenter": "datacentre",
        "data-centre": "datacentre",
        "data centre": "datacentre",
        "datacentre": "datacentre",
        "solar": "solar",
        "bess": "bess",
    }
    return aliases.get(raw, raw)


def _build_geometry_collection_geojson(geojson: Optional[Dict[str, Any]]) -> Optional[str]:
    """Build a GeometryCollection JSON string from a FeatureCollection-like input."""
    if not geojson:
        return None

    if geojson.get("type") == "FeatureCollection":
        geometries: List[Dict[str, Any]] = []
        for feature in geojson.get("features", []):
            geom = feature.get("geometry") if isinstance(feature, dict) else None
            if isinstance(geom, dict):
                geometries.append(geom)

        if not geometries:
            return None

        return json.dumps({"type": "GeometryCollection", "geometries": geometries})

    if geojson.get("type") in {"Polygon", "MultiPolygon", "GeometryCollection", "Point", "MultiPoint", "LineString", "MultiLineString"}:
        return json.dumps(geojson)

    return None


def _permitting_table(logical_key: str) -> str:
    return section_data_source_resolver.get_table_sync("US", "permitting", logical_key)


def _resolve_state_name_from_code(db, state_code: Optional[str]) -> Optional[str]:
    """Resolve full state name using state code from state_boundary."""
    if not state_code:
        return None

    state_boundary_table = _permitting_table("state_boundary")
    sql = text(f"""
        SELECT name
        FROM {state_boundary_table}
        WHERE UPPER(state_code) = UPPER(:state_code)
        LIMIT 1
    """)
    row = db.execute(sql, {"state_code": state_code}).fetchone()
    return row[0] if row and row[0] else None


async def get_permitting_data(request: PermittingRequest) -> Dict[str, Any]:
    """
    Fetch permitting data for a project location.
    Returns federal + state permits and county/AHJ permits from permit_test.
    """
    db = None
    try:
        logger.info(
            f"Fetching permitting data for project {request.project_id} "
            f"at ({request.latitude}, {request.longitude}), "
            f"county={request.county}, state={request.state_code}, "
            f"project_type={request.project_type}"
        )

        db = next(get_db())
        permitting_table = _permitting_table("permitting")
        permit_test_table = _permitting_table("permit_test")

        columns = """
            record_id, jurisdiction_level, state_code,
            permit_approval, regulatory_authority, description,
            when_required, estimated_cost, timeline, comments, remarks
        """

        federal_sql = text(f"""
            SELECT {columns}
            FROM {permitting_table}
            WHERE jurisdiction_level = 'Federal'
            ORDER BY record_id
        """)
        federal_rows = db.execute(federal_sql).fetchall()
        federal_permits: List[Dict[str, Any]] = [_row_to_dict(r) for r in federal_rows]

        state_permits: List[Dict[str, Any]] = []
        if request.state_code:
            state_sql = text(f"""
                SELECT {columns}
                FROM {permitting_table}
                WHERE jurisdiction_level = 'State'
                  AND UPPER(state_code) = UPPER(:state_code)
                ORDER BY record_id
            """)
            state_rows = db.execute(state_sql, {"state_code": request.state_code}).fetchall()
            state_permits = [_row_to_dict(r) for r in state_rows]

        # County/AHJ permitting from permit_test
        county_permits: List[Dict[str, Any]] = []
        ahj_permits: List[Dict[str, Any]] = []
        intersects_ahj_geometry = False

        state_name = _resolve_state_name_from_code(db, request.state_code)
        aoi_geojson = _build_geometry_collection_geojson(request.geojson)
        bucket_type = _normalize_bucket_type(request.project_type)
        bucket_types = sorted({
            b for b in (_normalize_bucket_type(t) for t in (request.project_types or [request.project_type])) if b
        })
        logger.info(
            "Permitting locality inputs: state_name=%s, has_geojson=%s, bucket_type=%s",
            state_name,
            bool(aoi_geojson),
            bucket_type,
        )

        # AHJ permits apply when project location/AOI is within AHJ boundary.
        if aoi_geojson:
            ahj_sql = text(f"""
                WITH aoi AS (
                    SELECT ST_SetSRID(ST_GeomFromGeoJSON(CAST(:aoi_geojson AS text)), 4326) AS geom
                ),
                project_point AS (
                    SELECT ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326) AS geom
                )
                SELECT
                    p.jurisdiction_level,
                    p.permit_approval,
                    p.regulatory_authority,
                    p.description,
                    p.when_required,
                    p.estimated_cost,
                    p.timeline,
                    p.bucket_type,
                    p.county_name,
                    p.name
                FROM {permit_test_table} p
                JOIN aoi ON true
                JOIN project_point ON true
                WHERE LOWER(TRIM(p.jurisdiction_level)) = 'ahj'
                  AND (:bucket_type IS NULL OR LOWER(TRIM(COALESCE(p.bucket_type, ''))) = ANY(:bucket_types))
                  AND (
                    ST_Contains(p.geom, project_point.geom)
                    OR ST_Within(aoi.geom, p.geom)
                  )
                ORDER BY p.bucket_type, p.permit_approval
            """)
            ahj_rows = db.execute(
                ahj_sql,
                {
                    "aoi_geojson": aoi_geojson,
                    "longitude": request.longitude,
                    "latitude": request.latitude,
                    "bucket_type": bucket_type,
                    "bucket_types": bucket_types,
                },
            ).fetchall()
            ahj_permits = [_permit_test_row_to_dict(r) for r in ahj_rows]
            intersects_ahj_geometry = len(ahj_permits) > 0
            logger.info("AHJ permits by boundary containment: %s", len(ahj_permits))

        # Fallback: use project center point containment check when AOI data is unavailable.
        if not ahj_permits:
            ahj_point_sql = text(f"""
                SELECT
                    p.jurisdiction_level,
                    p.permit_approval,
                    p.regulatory_authority,
                    p.description,
                    p.when_required,
                    p.estimated_cost,
                    p.timeline,
                    p.bucket_type,
                    p.county_name,
                    p.name
                FROM {permit_test_table} p
                WHERE LOWER(TRIM(p.jurisdiction_level)) = 'ahj'
                  AND (:bucket_type IS NULL OR LOWER(TRIM(COALESCE(p.bucket_type, ''))) = ANY(:bucket_types))
                  AND ST_Contains(
                      p.geom,
                      ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326)
                  )
                ORDER BY p.bucket_type, p.permit_approval
            """)
            ahj_rows = db.execute(
                ahj_point_sql,
                {
                    "longitude": request.longitude,
                    "latitude": request.latitude,
                    "bucket_type": bucket_type,
                    "bucket_types": bucket_types,
                },
            ).fetchall()
            ahj_permits = [_permit_test_row_to_dict(r) for r in ahj_rows]
            intersects_ahj_geometry = len(ahj_permits) > 0
            logger.info("AHJ permits by point fallback: %s", len(ahj_permits))

        if request.county:
            county_values = _county_variants(request.county)
            county_sql = text(f"""
                WITH aoi AS (
                    SELECT
                        CASE
                            WHEN :aoi_geojson IS NOT NULL
                            THEN ST_SetSRID(ST_GeomFromGeoJSON(CAST(:aoi_geojson AS text)), 4326)
                            ELSE NULL
                        END AS geom
                )
                SELECT DISTINCT
                    p.jurisdiction_level,
                    p.permit_approval,
                    p.regulatory_authority,
                    p.description,
                    p.when_required,
                    p.estimated_cost,
                    p.timeline,
                    p.bucket_type,
                    p.county_name,
                    p.name
                FROM {permit_test_table} p
                LEFT JOIN aoi ON true
                WHERE LOWER(TRIM(p.jurisdiction_level)) = 'county'
                  AND (:bucket_type IS NULL OR LOWER(TRIM(COALESCE(p.bucket_type, ''))) = ANY(:bucket_types))
                  AND (:state_name IS NULL OR LOWER(TRIM(COALESCE(p.state_name, ''))) = LOWER(TRIM(:state_name)))
                  AND (
                    LOWER(TRIM(COALESCE(p.county_name, ''))) = LOWER(:county_raw)
                    OR LOWER(TRIM(COALESCE(p.county_name, ''))) = LOWER(:county_no_suffix)
                    OR LOWER(TRIM(COALESCE(p.county_name, ''))) = LOWER(:county_with_suffix)
                    OR (
                      aoi.geom IS NOT NULL
                      AND ST_Intersects(p.geom, aoi.geom)
                    )
                    OR ST_Intersects(
                        p.geom,
                        ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326)
                    )
                  )
                ORDER BY p.bucket_type, p.permit_approval
            """)
            county_rows = db.execute(
                county_sql,
                {
                    "county_raw": county_values["raw"],
                    "county_no_suffix": county_values["no_suffix"],
                    "county_with_suffix": county_values["with_suffix"],
                    "state_name": state_name,
                    "aoi_geojson": aoi_geojson,
                    "longitude": request.longitude,
                    "latitude": request.latitude,
                    "bucket_type": bucket_type,
                    "bucket_types": bucket_types,
                },
            ).fetchall()
            county_permits = [_permit_test_row_to_dict(r) for r in county_rows]
            logger.info("County permits raw matches: %s", len(county_permits))

        # If both AHJ and county have same bucket_type + permit_approval, keep AHJ and remove county duplicate.
        if intersects_ahj_geometry and county_permits:
            ahj_keys = {_permit_key(p) for p in ahj_permits}
            county_permits = [p for p in county_permits if _permit_key(p) not in ahj_keys]

        logger.info(
            f"Permitting query complete: {len(federal_permits)} federal, "
            f"{len(state_permits)} state, {len(county_permits)} county, "
            f"{len(ahj_permits)} ahj permits for {request.state_code}"
        )

        return {
            "project_id": request.project_id,
            "latitude": request.latitude,
            "longitude": request.longitude,
            "county": request.county,
            "state_code": request.state_code,
            "project_type": request.project_type,
            "federal_permits": federal_permits,
            "state_permits": state_permits,
            "county_permits": county_permits,
            "ahj_permits": ahj_permits,
            "intersects_ahj_geometry": intersects_ahj_geometry,
            "total_federal": len(federal_permits),
            "total_state": len(state_permits),
            "total_county": len(county_permits),
            "total_ahj": len(ahj_permits),
        }

    except Exception as e:
        logger.error(f"Error fetching permitting data: {str(e)}")
        raise
    finally:
        if db:
            db.close()


async def analyze_permitting(request: PermittingRequest):
    """Endpoint to fetch permitting data for a given project location."""
    try:
        result = await get_permitting_data(request)
        return result
    except Exception as e:
        logger.error(f"Permitting analysis failed: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Permitting analysis failed: {str(e)}")
