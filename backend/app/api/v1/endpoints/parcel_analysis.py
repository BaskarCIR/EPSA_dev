from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import List, Optional, Union, Dict, Any
import logging
import os
import json
from app.core.config import settings
from app.services.fb_db_service import DatabaseService
from concurrent.futures import ThreadPoolExecutor, as_completed, TimeoutError
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.dependencies import get_current_user
from app.services.storage_access import require_project_access
from app.services.reportall_usage_service import log_parcel_usage
from app.services.section_data_source_resolver import section_data_source_resolver
from app.services.flood_zone_policy import excluded_flood_zone_sql
import time
from app.utils.cover_format import format_cover_data

# Set up logging with a consistent format
logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

router = APIRouter()

# Performance tuning environment variables
APPROX_BUILDABLE_SIMPLIFY_TOL_M = float(os.getenv("APPROX_BUILDABLE_SIMPLIFY_TOL_M", "10"))
APPROX_BUILDABLE_MAX_WORKERS = int(os.getenv("APPROX_BUILDABLE_MAX_WORKERS", str(min(32, (os.cpu_count() or 4) * 2))))
APPROX_BUILDABLE_PER_PARCEL_TIMEOUT_SEC = float(os.getenv("APPROX_BUILDABLE_PER_PARCEL_TIMEOUT_SEC", "4.0"))

class ParcelAnalysisRequest(BaseModel):
    geojson: Dict[str, Any]
    project_id: str


@router.post("/parcel-analysis")
async def analyze_parcels_for_aoi_endpoint(
    request: ParcelAnalysisRequest,
    current_user = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """HTTP entry point: the full-report stream calls analyze_parcels_for_aoi directly, already authorized."""
    await require_project_access(current_user, request.project_id)
    return await analyze_parcels_for_aoi(request, current_user=current_user, db=db)


async def analyze_parcels_for_aoi(
    request: ParcelAnalysisRequest,
    current_user = Depends(get_current_user),
    db: Session = Depends(get_db),
    # Allow explicit user_context for internal calls (bypasses Depends)
    user_context: Optional[dict] = None
):
    """
    Optimized parcel analysis with direct geojson input:
    
    1. Extract manually added parcels (source: "parcel") from provided geojson - NO API calls needed
    2. Process polygon/AOI features with centroid lookup - API calls for these only
    3. Combine results for comprehensive parcel analysis
    
    Cost-effective approach: Only makes API calls for drawn/uploaded boundaries,
    uses provided data for manually selected parcels.
    """
    try:
        geojson = request.geojson
        project_id = request.project_id
        
        if not geojson:
            return {"total_parcels": 0, "analysis_summary": "No geojson data provided.", "parcels": []}
        
        # Extract features from provided geojson
        aoi_features = []
        if isinstance(geojson, dict):
            if geojson.get('type') == 'FeatureCollection':
                aoi_features = geojson.get('features', [])
            elif geojson.get('type') == 'Feature':
                aoi_features = [geojson]
            elif geojson.get('type') in ['Polygon', 'MultiPolygon']:
                # Convert geometry to feature
                aoi_features = [{'type': 'Feature', 'geometry': geojson, 'properties': {}}]
        elif isinstance(geojson, list):
            aoi_features = geojson
        
        if not aoi_features:
            return {
                "total_parcels": 0,
                "analysis_summary": "No valid features found in the provided geojson. Please provide valid geojson data to analyze parcel data.",
                "parcels": []
            }
        
        client_key = os.getenv('REPORTALL_CLIENT_KEY')
        if not client_key:
            return {
                "total_parcels": 0,
                "analysis_summary": "ReportAll USA API key is not configured.",
                "parcels": [],
                "error": "missing_api_key"
            }
        
        # Import settings for limits
        from app.core.config import settings
        max_polygons = settings.REPORTALL_MAX_POLYGONS_PER_PROJECT
        limits_enabled = settings.REPORTALL_ENABLE_LIMITS
        fallback_enabled = settings.REPORTALL_ENABLE_FALLBACK_SEARCH
        
        # Fetch AOI total acres from Firebase constraintMap if available (for consistency across sections)
        aoi_total_acres: Optional[float] = None
        try:
            project = await DatabaseService.get_document('projects', project_id)
            if project and isinstance(project, dict):
                areas = (project.get('constraintMap') or {}).get('areasAcres') or {}
                boundary_val = areas.get('boundary')
                if isinstance(boundary_val, (int, float)):
                    aoi_total_acres = float(boundary_val)
        except Exception as e:
            logger.warning(f"Failed to load AOI total acres from Firebase for project {project_id}: {e}")

        # Process features - fetch full details from ReportAll API for all parcels
        manually_added_parcels = []
        polygon_features = []
        api_fetched_manual_parcels = 0  # Track parcels fetched via API (not pre-fetched)
        
        # Import json at function level to avoid scoping issues
        import json
        
        for feature in aoi_features:
            if isinstance(feature.get("geometry"), str):
                try:
                    feature["geometry"] = json.loads(feature["geometry"])
                except json.JSONDecodeError:
                    continue
            
            # Skip exclusion features
            feature_type = feature.get("properties", {}).get("epsaFeatureType")
            if feature_type == "exclusion":
                continue
            
            feature_source = feature.get("properties", {}).get("source", "")
            
            # For manually added parcels
            if feature_source == "parcel":
                try:
                    properties = feature.get("properties", {})
                    robust_id = properties.get("robust_id")
                    geometry = feature.get("geometry")
                    has_full_data = properties.get("hasFullData", False)
                    
                    parcel_data = None
                    
                    # Check if full data was already fetched and stored when parcel was added
                    # If hasFullData is True, use the stored data to save ReportAll API credits
                    if has_full_data:
                        parcel_data = extract_parcel_from_properties(properties)
                        print(f"✅ Using pre-fetched full parcel data (no API call): {parcel_data.get('apn_pin', 'Unknown')} - {parcel_data.get('owner', 'Unknown')}")
                    else:
                        # Data wasn't pre-fetched, need to fetch from ReportAll API
                        # Try to fetch full parcel details using robust_id first
                        if robust_id:
                            parcel_data = fetch_parcel_by_robust_id(client_key, robust_id)
                            if parcel_data:
                                api_fetched_manual_parcels += 1
                                print(f"✅ Fetched full parcel details from ReportAll API using robust_id: {parcel_data.get('apn_pin', 'Unknown')} - {parcel_data.get('owner', 'Unknown')}")
                        
                        # Fallback: use geometry centroid to lookup parcel
                        if not parcel_data and geometry:
                            try:
                                from shapely.geometry import shape
                                geom = shape(geometry)
                                centroid = geom.centroid
                                parcel_data = fetch_parcel_at_location(client_key, centroid.x, centroid.y)
                                if parcel_data:
                                    api_fetched_manual_parcels += 1
                                    print(f"✅ Fetched full parcel details from ReportAll API using centroid: {parcel_data.get('apn_pin', 'Unknown')} - {parcel_data.get('owner', 'Unknown')}")
                            except Exception as centroid_error:
                                print(f"Error calculating centroid for parcel lookup: {centroid_error}")
                        
                        # Last fallback: use tile data if API calls fail
                        if not parcel_data:
                            parcel_data = extract_parcel_from_properties(properties)
                            print(f"⚠️ Using tile data (ReportAll API unavailable): {parcel_data.get('apn_pin', 'Unknown')} - {parcel_data.get('owner', 'Unknown')}")
                    
                    # Add geometry WKT if available
                    if geometry and "geometry_wkt" not in parcel_data:
                        try:
                            from shapely.geometry import shape
                            from shapely.wkt import dumps as wkt_dumps
                            geom = shape(geometry)
                            parcel_data["geometry_wkt"] = wkt_dumps(geom)
                        except Exception as geom_error:
                            print(f"Error converting geometry to WKT: {geom_error}")
                    
                    manually_added_parcels.append(parcel_data)
                except Exception as e:
                    print(f"Error processing parcel feature: {e}")
                    continue
            
            # Collect polygon features for API-based analysis
            else:
                geometry = feature.get("geometry", {})
                if geometry.get("type") in ["Polygon", "MultiPolygon"]:
                    polygon_features.append(feature)
        
        # Apply polygon limit
        if limits_enabled and len(polygon_features) > max_polygons:
            polygon_features = polygon_features[:max_polygons]
        
        # Get max parcels per polygon from config
        max_parcels_per_polygon = settings.REPORTALL_MAX_PARCELS_PER_POLYGON
        
        # Process polygon features with API calls
        # Use polygon spatial query to find ALL parcels within each drawn polygon
        api_parcels = []
        api_parcels_before_overlap_filter = 0
        api_calls_made = 0
        
        for i, feature in enumerate(polygon_features):
            try:
                feature_name = feature.get("properties", {}).get("name", f"Polygon {i+1}")
                geometry = feature.get("geometry", {})
                
                # Convert geometry to WKT for ReportAll API
                from shapely.geometry import shape
                from shapely.wkt import dumps as wkt_dumps
                
                try:
                    geom_shape = shape(geometry)
                    polygon_wkt = wkt_dumps(geom_shape)
                    
                    # Use polygon spatial query to find ALL intersecting parcels (up to limit)
                    polygon_parcels = fetch_parcels_in_polygon(client_key, polygon_wkt, max_parcels_per_polygon)
                    api_calls_made += 1  # Count as one API call regardless of results
                    
                    if polygon_parcels:
                        api_parcels.extend(polygon_parcels)
                        print(f"✅ Found {len(polygon_parcels)} parcels in polygon {i+1}")
                    else:
                        # Fallback to centroid lookup if polygon query returns nothing
                        centroid = calculate_polygon_centroid(geometry)
                        if centroid:
                            lng, lat = centroid
                            parcel_data = fetch_parcel_at_location(client_key, lng, lat)
                            api_calls_made += 1
                            if parcel_data:
                                api_parcels.append(parcel_data)
                            elif fallback_enabled:
                                nearby_parcel, additional_calls = try_nearby_parcel_locations_with_tracking(client_key, lng, lat)
                                api_calls_made += additional_calls
                                if nearby_parcel:
                                    api_parcels.append(nearby_parcel)
                                    
                except Exception as geom_error:
                    print(f"Error converting geometry to WKT for polygon {i+1}: {geom_error}")
                    # Fallback to centroid lookup
                    centroid = calculate_polygon_centroid(geometry)
                    if centroid:
                        lng, lat = centroid
                        parcel_data = fetch_parcel_at_location(client_key, lng, lat)
                        api_calls_made += 1
                        if parcel_data:
                            api_parcels.append(parcel_data)
                
            except Exception as e:
                print(f"Error processing polygon {i+1}: {e}")
                continue

        # Keep only polygon-sourced parcels with >=25% of their area inside the AOI (PostGIS)
        if api_parcels and polygon_features and db is not None:
            api_parcels_before_overlap_filter = len(api_parcels)
            api_parcels = _filter_parcels_by_overlap_postgis(
                db,
                api_parcels,
                polygon_features,
                settings.PARCEL_MIN_OVERLAP_RATIO,
            )
            logger.info(
                "Parcel overlap filter: %s -> %s parcels (>=%.0f%% of parcel area in AOI)",
                api_parcels_before_overlap_filter,
                len(api_parcels),
                settings.PARCEL_MIN_OVERLAP_RATIO * 100,
            )
        
        # Log ReportAll parcel usage (only for API-fetched parcels)
        # Credits reflect parcels returned by ReportAll before overlap filtering
        polygon_api_credits = api_parcels_before_overlap_filter or len(api_parcels)
        # This includes: polygon query results + manually added parcels that needed API fetch
        total_api_credits = polygon_api_credits + api_fetched_manual_parcels
        if total_api_credits > 0 and db is not None:
            try:
                # Use user_context if provided (internal call), otherwise use current_user (HTTP request)
                if user_context:
                    user_id = user_context.get('userId')
                    user_email = user_context.get('email')
                    organization_id = user_context.get('organizationId')
                else:
                    user_id = getattr(current_user, 'userId', None) if current_user else None
                    user_email = getattr(current_user, 'email', None) if current_user else None
                    organization_id = getattr(current_user, 'organizationId', None) if current_user else None
                
                log_parcel_usage(
                    db=db,
                    user_id=user_id,
                    user_email=user_email,
                    organization_id=organization_id,
                    endpoint_path='/parcel-analysis',
                    parcels_returned=total_api_credits,
                    request_params={
                        "project_id": project_id, 
                        "polygon_parcels": len(api_parcels),
                        "polygon_parcels_before_overlap_filter": polygon_api_credits,
                        "manual_parcels_fetched": api_fetched_manual_parcels,
                        "polygon_count": len(polygon_features)
                    }
                )
                logger.info(f"Logged parcel usage: {total_api_credits} credits ({len(api_parcels)} from polygons, {api_fetched_manual_parcels} from manual parcels) for project {project_id}")
            except Exception as log_error:
                logger.warning(f"Failed to log parcel usage: {log_error}")
        
        # Combine manually added parcels with API-fetched parcels, then de-duplicate.
        # The same physical parcel can appear twice (e.g. manually added AND inside a
        # drawn AOI, the same parcel returned for overlapping polygons, or ReportAll
        # returning a record more than once). De-duping prevents double-counted
        # parcels, acreage, and duplicate screenshots/report rows.
        all_parcels = _dedupe_parcels(manually_added_parcels + api_parcels)
        total_parcels = len(all_parcels)
        
        if total_parcels == 0:
            return {
                "total_parcels": 0,
                "analysis_summary": "No parcels found. This could indicate the areas are in water, undeveloped land, or outside the ReportAll coverage area.",
                "parcels": []
            }
        
        # Calculate comprehensive statistics
        total_acres = 0
        for p in all_parcels:
            acres_value = p.get('acres', 0)
            if isinstance(acres_value, (int, float)):
                total_acres += acres_value
            elif isinstance(acres_value, str) and acres_value.replace('.', '').replace('-', '').isdigit():
                total_acres += float(acres_value)
        
        unique_owners = len(set(p.get('owner', '') for p in all_parcels if p.get('owner', '') != '-'))
        
        # Calculate average market value if available
        valid_market_values = []
        for parcel in all_parcels:
            market_value = parcel.get('total_market_value', '-')
            if market_value and market_value != '-':
                try:
                    # Handle both string and numeric values
                    if isinstance(market_value, str):
                        # Remove any currency symbols and commas
                        clean_value = market_value.replace('$', '').replace(',', '').strip()
                        if clean_value and clean_value.replace('.', '').isdigit():
                            valid_market_values.append(float(clean_value))
                    elif isinstance(market_value, (int, float)):
                        valid_market_values.append(float(market_value))
                except (ValueError, TypeError):
                    pass  # Skip invalid values
        
        average_market_value = sum(valid_market_values) / len(valid_market_values) if valid_market_values else 0
        
        # Generate comprehensive analysis summary
        analysis_summary = (
            "This section provides comprehensive land and ownership information for parcels within the project area. "
            "The analysis includes property details, ownership records, land values, and environmental characteristics "
            "essential for project development planning. Each parcel is analyzed individually with detailed property "
            "information sourced from public records and geographic information systems. "
            f"This analysis covers {total_parcels} parcel{'s' if total_parcels != 1 else ''} totaling approximately "
            f"{(aoi_total_acres if aoi_total_acres is not None else total_acres):.2f} acres within the project area. "
            f"The parcels involve {unique_owners} unique owner{'s' if unique_owners != 1 else ''}"
        )
        
        # Add market value information if available
        if average_market_value > 0:
            analysis_summary += f" with an average total market value of ${average_market_value:,.0f}"
        
        analysis_summary += (
            ". This comprehensive land ownership analysis provides essential information for project development "
            "including property boundaries, ownership details, market valuations, and land characteristics crucial "
            "for acquisition planning and due diligence processes. Using strict filtering to minimize edge cases "
            "and ensure accurate parcel identification."
        )
        
        return {
            "total_parcels": total_parcels,
            "analysis_summary": analysis_summary.strip(),
            "parcels": all_parcels,
            "aoi_total_acres": aoi_total_acres,
            "api_calls_used": api_calls_made,
            "api_calls_saved": len(manually_added_parcels),
            "polygons_processed": len(polygon_features),
            "stored_parcels_used": len(manually_added_parcels)
        }
        
    except Exception as e:
        print(f"Error in parcel analysis: {e}")
        return {
            "total_parcels": 0,
            "analysis_summary": f"Error analyzing parcels: {str(e)}",
            "parcels": [],
            "error": "analysis_error"
        }


def _parcel_identity_keys(p: dict) -> list:
    """Return a list of identity keys that can match the same physical parcel.

    Two parcels are considered duplicates if they share ANY of these keys:
    - robust_id (globally unique ReportAll id)
    - (apn_pin, county) (county-qualified parcel id, consistent across sources)
    - geometry_wkt (identical geometry => same parcel)
    Parcels with no usable identifier produce no keys and are never de-duped.
    """
    keys = []
    rid = p.get("robust_id")
    if rid and str(rid).strip() not in ("", "-"):
        keys.append(("rid", str(rid).strip()))
    apn = p.get("apn_pin")
    if apn and str(apn).strip() not in ("", "-"):
        county = str(p.get("county", "") or "").strip().lower()
        keys.append(("apn", str(apn).strip().lower(), county))
    wkt = p.get("geometry_wkt")
    if wkt and isinstance(wkt, str) and wkt.strip():
        keys.append(("wkt", wkt.strip()))
    return keys


def _dedupe_parcels(parcels: List[dict]) -> List[dict]:
    """Remove duplicate parcels while preserving order (first occurrence wins)."""
    seen = set()
    out: List[dict] = []
    duplicates = 0
    for p in parcels:
        if not isinstance(p, dict):
            continue
        keys = _parcel_identity_keys(p)
        if keys and any(k in seen for k in keys):
            duplicates += 1
            continue
        for k in keys:
            seen.add(k)
        out.append(p)
    if duplicates:
        logger.info(f"Parcel de-dupe removed {duplicates} duplicate parcel(s)")
    return out


def extract_parcel_from_properties(properties: dict) -> dict:
    """Extract parcel data from AOI feature properties (for manually added parcels)"""
    try:
        # Helper function to safely get and format address
        def get_owner_address():
            address_parts = [
                properties.get('mail_address1', ''),
                properties.get('mail_address2', ''), 
                properties.get('mail_address3', '')
            ]
            return ', '.join(filter(None, address_parts)) or '-'
        
        # Helper function to format elevation
        def get_elevation():
            elevation = properties.get('elevation')
            if elevation and str(elevation).replace('.', '').replace('-', '').isdigit():
                return f"{float(elevation):.2f} ft"
            return '-'
        
        return {
            "apn_pin": properties.get('parcel_id', '-'),
            "acres": properties.get('acreage_calc', '-'),
            "adjacent_acres_same_owner": properties.get('acreage_adjacent_with_sameowner', '-'),
            "elevation": get_elevation(),
            "flood_zones": properties.get('fld_zone', '-'),
            "flood_zone_subtypes": properties.get('zone_subty', '-'),
            "owner": properties.get('owner', '-'),
            "owner_address": get_owner_address(),
            "location": properties.get('address', '-'),
            "county": properties.get('county_name', '-'),
            "municipality": properties.get('muni_name', '-'),
            "county_link": properties.get('county_link', '-'),
            # Handle multiple possible field names for market values
            "total_market_value": properties.get('mkt_val_tot', properties.get('total_market_value', '-')),
            "land_market_value": properties.get('mkt_val_land', properties.get('land_market_value', '-')),
            "improvements_market_value": properties.get('mkt_val_bldg', properties.get('improvements_market_value', '-')),
            "sale_price": properties.get('sale_price', '-'),
            "last_updated": properties.get('last_updated', '-'),
            "land_cover": format_cover_data(properties.get('land_cover', '-'), unit="acres"),
            "crop_cover": format_cover_data(properties.get('crop_cover', '-'), unit="acres")
        }
    except Exception as e:
        print(f"Error extracting parcel from properties: {e}")
        print(f"Available properties: {list(properties.keys())}")
        return None




def _filter_parcels_by_overlap_postgis(
    db: Session,
    parcels: List[dict],
    polygon_features: List[dict],
    min_overlap_ratio: float,
) -> List[dict]:
    """
    Keep parcels whose geometry overlaps the AOI by at least min_overlap_ratio
    of the parcel's own area. MultiPolygon geometries are decomposed with ST_Dump
    and qualified when any part meets the threshold. Areas are computed in EPSG:5070.
    """
    if not parcels or not polygon_features or min_overlap_ratio <= 0:
        return parcels

    aoi_features = [
        {"type": "Feature", "geometry": f["geometry"], "properties": {}}
        for f in polygon_features
        if f.get("geometry", {}).get("type") in ("Polygon", "MultiPolygon")
    ]
    if not aoi_features:
        return parcels

    indexed_wkt = [
        {"idx": i, "wkt": p["geometry_wkt"]}
        for i, p in enumerate(parcels)
        if p.get("geometry_wkt")
    ]
    if not indexed_wkt:
        logger.warning("Overlap filter: no parcel geometries available; dropping all polygon parcels")
        return []

    query = text("""
        WITH feats AS (
            SELECT ST_SetSRID(ST_GeomFromGeoJSON(feat->'geometry'), 4326) AS geom
            FROM json_array_elements(CAST(:aoi_geojson AS json)->'features') AS feat
        ),
        aoi AS (
            SELECT ST_MakeValid(ST_Union(geom)) AS geom
            FROM feats
            WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
        ),
        parcel_input AS (
            SELECT
                (item->>'idx')::int AS idx,
                ST_MakeValid(ST_SetSRID(ST_GeomFromText(item->>'wkt'), 4326)) AS geom
            FROM json_array_elements(CAST(:parcels_json AS json)) AS item
            WHERE item->>'wkt' IS NOT NULL AND item->>'wkt' != ''
        ),
        parcel_parts AS (
            SELECT idx, (ST_Dump(pi.geom)).geom AS part_geom
            FROM parcel_input pi
            WHERE pi.geom IS NOT NULL AND NOT ST_IsEmpty(pi.geom)
        ),
        scored AS (
            SELECT
                pp.idx,
                ST_Area(ST_Transform(pp.part_geom, 5070)) AS part_area_m2,
                ST_Area(ST_Transform(ST_Intersection(pp.part_geom, a.geom), 5070)) AS overlap_m2
            FROM parcel_parts pp
            CROSS JOIN aoi a
            WHERE ST_Intersects(pp.part_geom, a.geom)
        ),
        qualified AS (
            SELECT idx
            FROM scored
            WHERE part_area_m2 > 0
            GROUP BY idx
            HAVING MAX(overlap_m2 / part_area_m2) >= :min_ratio
        )
        SELECT idx FROM qualified ORDER BY idx
    """)

    try:
        result = db.execute(
            query,
            {
                "aoi_geojson": json.dumps({"type": "FeatureCollection", "features": aoi_features}),
                "parcels_json": json.dumps(indexed_wkt),
                "min_ratio": min_overlap_ratio,
            },
        )
        qualified_indices = {row[0] for row in result.fetchall()}
        return [p for i, p in enumerate(parcels) if i in qualified_indices]
    except Exception as e:
        logger.warning("PostGIS parcel overlap filter failed; returning unfiltered results: %s", e)
        return parcels


def calculate_polygon_centroid(geometry: dict) -> tuple:
    """
    Calculate centroid of a polygon or multipolygon geometry.
    Returns (longitude, latitude) or None if invalid.
    """
    try:
        if geometry.get("type") == "Polygon":
            coordinates = geometry.get("coordinates", [])
            if coordinates and len(coordinates) > 0:
                # Get exterior ring (first coordinate array)
                exterior_ring = coordinates[0]
                if len(exterior_ring) > 0:
                    # Simple centroid calculation
                    lngs = [coord[0] for coord in exterior_ring]
                    lats = [coord[1] for coord in exterior_ring]
                    centroid_lng = sum(lngs) / len(lngs)
                    centroid_lat = sum(lats) / len(lats)
                    return (centroid_lng, centroid_lat)
        
        elif geometry.get("type") == "MultiPolygon":
            coordinates = geometry.get("coordinates", [])
            if coordinates and len(coordinates) > 0:
                # Use first polygon for simplicity
                first_polygon = coordinates[0]
                if first_polygon and len(first_polygon) > 0:
                    exterior_ring = first_polygon[0]
                    if len(exterior_ring) > 0:
                        lngs = [coord[0] for coord in exterior_ring]
                        lats = [coord[1] for coord in exterior_ring]
                        centroid_lng = sum(lngs) / len(lngs)
                        centroid_lat = sum(lats) / len(lats)
                        return (centroid_lng, centroid_lat)
        
        return None
        
    except Exception as e:
        print(f"Error calculating centroid: {e}")
        return None


def fetch_parcel_at_location(client_key: str, lng: float, lat: float) -> dict:
    """Fetch parcel data at a specific coordinate using ReportAll USA Standard API"""
    try:
        # ReportAll USA Standard API parcels endpoint for point queries
        api_url = "https://reportallusa.com/api/parcels"
        
        # Create point in WKT format
        point_wkt = f"POINT({lng} {lat})"
        
        # Standard API parameters for point spatial intersection
        params = {
            "client": client_key,
            "v": "9",  # Current API version
            "spatial_intersect": point_wkt,
            "si_srid": "4326",  # WGS84 coordinate system
            "rpp": "1",  # Only need one result for point query
            "return_geom": "true"  # Include geometry in response
        }
        
        # Use requests for HTTP call
        import requests
        
        try:
            response = requests.get(api_url, params=params, timeout=30)
            
            if response.status_code == 200:
                data = response.json()
                
                if data.get('status') == 'OK' and data.get('results') and len(data['results']) > 0:
                    # Get the first parcel found at this location
                    parcel_record = data['results'][0]
                    
                    # Convert to our standard format
                    parcel_data = {
                        "apn_pin": parcel_record.get('parcel_id', '-'),
                        "acres": parcel_record.get('acreage_calc', '-'),
                        "adjacent_acres_same_owner": parcel_record.get('acreage_adjacent_with_sameowner', '-'),
                        "elevation": f"{float(parcel_record.get('elevation', 0)):.2f} ft" if parcel_record.get('elevation') else '-',
                        "flood_zones": parcel_record.get('fld_zone', '-'),
                        "flood_zone_subtypes": parcel_record.get('zone_subty', '-'),
                        "owner": parcel_record.get('owner', '-'),
                        "owner_address": ', '.join(filter(None, [
                            parcel_record.get('mail_address1', ''),
                            parcel_record.get('mail_address2', ''),
                            parcel_record.get('mail_address3', '')
                        ])) or '-',
                        "location": parcel_record.get('address', '-'),
                        "county": parcel_record.get('county_name', '-'),
                        "municipality": parcel_record.get('muni_name', '-'),
                        "county_link": parcel_record.get('county_link', '-'),
                        "total_market_value": parcel_record.get('mkt_val_tot', '-'),
                        "land_market_value": parcel_record.get('mkt_val_land', '-'),
                        "improvements_market_value": parcel_record.get('mkt_val_bldg', '-'),
                        "sale_price": parcel_record.get('sale_price', '-'),
                        "last_updated": parcel_record.get('last_updated', '-'),
                        "land_cover": format_cover_data(parcel_record.get('land_cover', '-'), unit="acres"),
                        "crop_cover": format_cover_data(parcel_record.get('crop_cover', '-'), unit="acres")
                    }
                    
                    # Add geometry if available
                    if parcel_record.get('geom_as_wkt'):
                        parcel_data["geometry_wkt"] = parcel_record.get('geom_as_wkt')
                    
                    return parcel_data
                else:
                    return None
            else:
                print(f"ReportAll API error: {response.status_code} - {response.text}")
                return None
                
        except requests.RequestException as e:
            print(f"Network error querying ReportAll API: {e}")
            return None
        except Exception as e:
            print(f"Error parsing ReportAll API response: {e}")
            return None
            
    except Exception as e:
        print(f"Error in fetch_parcel_at_location: {e}")
        return None


def fetch_parcel_by_robust_id(client_key: str, robust_id: str) -> dict:
    """Fetch full parcel data using robust_id from ReportAll USA Standard API"""
    try:
        api_url = "https://reportallusa.com/api/parcels"
        
        params = {
            "client": client_key,
            "v": "9",
            "robust_id": robust_id,
            "return_geom": "true",
            "rpp": "1"
        }
        
        import requests
        
        try:
            response = requests.get(api_url, params=params, timeout=30)
            
            if response.status_code == 200:
                data = response.json()
                
                if data.get('status') == 'OK' and data.get('results') and len(data['results']) > 0:
                    parcel_record = data['results'][0]
                    
                    parcel_data = {
                        "apn_pin": parcel_record.get('parcel_id', '-'),
                        "acres": parcel_record.get('acreage_calc', '-'),
                        "adjacent_acres_same_owner": parcel_record.get('acreage_adjacent_with_sameowner', '-'),
                        "elevation": f"{float(parcel_record.get('elevation', 0)):.2f} ft" if parcel_record.get('elevation') else '-',
                        "flood_zones": parcel_record.get('fld_zone', '-'),
                        "flood_zone_subtypes": parcel_record.get('zone_subty', '-'),
                        "owner": parcel_record.get('owner', '-'),
                        "owner_address": ', '.join(filter(None, [
                            parcel_record.get('mail_address1', ''),
                            parcel_record.get('mail_address2', ''),
                            parcel_record.get('mail_address3', '')
                        ])) or '-',
                        "location": parcel_record.get('address', '-'),
                        "county": parcel_record.get('county_name', '-'),
                        "municipality": parcel_record.get('muni_name', '-'),
                        "county_link": parcel_record.get('county_link', '-'),
                        "total_market_value": parcel_record.get('mkt_val_tot', '-'),
                        "land_market_value": parcel_record.get('mkt_val_land', '-'),
                        "improvements_market_value": parcel_record.get('mkt_val_bldg', '-'),
                        "sale_price": parcel_record.get('sale_price', '-'),
                        "last_updated": parcel_record.get('last_updated', '-'),
                        "land_cover": format_cover_data(parcel_record.get('land_cover', '-'), unit="acres"),
                        "crop_cover": format_cover_data(parcel_record.get('crop_cover', '-'), unit="acres")
                    }
                    
                    if parcel_record.get('geom_as_wkt'):
                        parcel_data["geometry_wkt"] = parcel_record.get('geom_as_wkt')
                    
                    return parcel_data
                else:
                    print(f"ReportAll API: No parcel found for robust_id={robust_id}")
                    return None
            else:
                print(f"ReportAll API error for robust_id lookup: {response.status_code} - {response.text}")
                return None
                
        except requests.RequestException as e:
            print(f"Network error querying ReportAll API by robust_id: {e}")
            return None
        except Exception as e:
            print(f"Error parsing ReportAll API response for robust_id: {e}")
            return None
            
    except Exception as e:
        print(f"Error in fetch_parcel_by_robust_id: {e}")
        return None


def fetch_parcels_in_polygon(client_key: str, polygon_wkt: str, max_results: int = 10) -> List[dict]:
    """
    Fetch all parcels that intersect with a polygon geometry using ReportAll USA Standard API.
    This is a backup method for cases where tile data isn't available (e.g., tiles not loaded yet).
    
    Args:
        client_key: ReportAll API client key
        polygon_wkt: WKT representation of the polygon geometry
        max_results: Maximum number of parcels to return (default: 10)
    
    Returns:
        List of parcel data dictionaries
    """
    try:
        api_url = "https://reportallusa.com/api/parcels"
        
        params = {
            "client": client_key,
            "v": "9",
            "spatial_intersect": polygon_wkt,
            "si_srid": "4326",
            "rpp": str(max_results),
            "return_geom": "true"
        }
        
        import requests
        
        try:
            response = requests.get(api_url, params=params, timeout=30)
            
            if response.status_code == 200:
                data = response.json()
                
                if data.get('status') == 'OK' and data.get('results'):
                    parcels = []
                    for parcel_record in data['results']:
                        parcel_data = {
                            "apn_pin": parcel_record.get('parcel_id', '-'),
                            "acres": parcel_record.get('acreage_calc', '-'),
                            "adjacent_acres_same_owner": parcel_record.get('acreage_adjacent_with_sameowner', '-'),
                            "elevation": f"{float(parcel_record.get('elevation', 0)):.2f} ft" if parcel_record.get('elevation') else '-',
                            "flood_zones": parcel_record.get('fld_zone', '-'),
                            "flood_zone_subtypes": parcel_record.get('zone_subty', '-'),
                            "owner": parcel_record.get('owner', '-'),
                            "owner_address": ', '.join(filter(None, [
                                parcel_record.get('mail_address1', ''),
                                parcel_record.get('mail_address2', ''),
                                parcel_record.get('mail_address3', '')
                            ])) or '-',
                            "location": parcel_record.get('address', '-'),
                            "county": parcel_record.get('county_name', '-'),
                            "municipality": parcel_record.get('muni_name', '-'),
                            "county_link": parcel_record.get('county_link', '-'),
                            "total_market_value": parcel_record.get('mkt_val_tot', '-'),
                            "land_market_value": parcel_record.get('mkt_val_land', '-'),
                            "improvements_market_value": parcel_record.get('mkt_val_bldg', '-'),
                            "sale_price": parcel_record.get('sale_price', '-'),
                            "last_updated": parcel_record.get('last_updated', '-'),
                            "land_cover": format_cover_data(parcel_record.get('land_cover', '-'), unit="acres"),
                            "crop_cover": format_cover_data(parcel_record.get('crop_cover', '-'), unit="acres"),
                            "robust_id": parcel_record.get('robust_id', '-')
                        }
                        
                        if parcel_record.get('geom_as_wkt'):
                            parcel_data["geometry_wkt"] = parcel_record.get('geom_as_wkt')
                        
                        parcels.append(parcel_data)
                    
                    print(f"✅ Fetched {len(parcels)} parcels from ReportAll API using polygon spatial query")
                    return parcels
                else:
                    print(f"ReportAll API: No parcels found within polygon")
                    return []
            else:
                print(f"ReportAll API error for polygon query: {response.status_code} - {response.text}")
                return []
                
        except requests.RequestException as e:
            print(f"Network error querying ReportAll API for polygon: {e}")
            return []
        except Exception as e:
            print(f"Error parsing ReportAll API response for polygon: {e}")
            return []
            
    except Exception as e:
        print(f"Error in fetch_parcels_in_polygon: {e}")
        return []


def try_nearby_parcel_locations_with_tracking(client_key: str, center_lng: float, center_lat: float) -> tuple:
    """
    Try to find a parcel at ONE nearby location when centroid fails.
    Returns: (parcel_data, api_calls_made)
    """
    try:
        # Try just one nearby point - East by 100 meters (0.001 degrees)
        test_lng = center_lng + 0.001
        test_lat = center_lat
        
        parcel_data = fetch_parcel_at_location(client_key, test_lng, test_lat)
        
        if parcel_data:
            return parcel_data, 1
        else:
            return None, 1
        
    except Exception as e:
        print(f"Error searching nearby location: {e}")
        return None, 0


# ============================================================================
# BULK PARCEL BUILDABLE AREA ANALYSIS - OPTIMIZED FOR SPEED
# ============================================================================

class BulkParcelAnalyzeRequest(BaseModel):
    """Request model for fast bulk parcel buildable area analysis"""
    parcel_objectids: List[int] = Field(..., min_items=1, max_items=1500, description="List of parcel objectids (1-1500)")
    polygon: Optional[Dict[str, Any]] = Field(None, description="Optional GeoJSON polygon for filtering")
    options: Dict[str, Any] = Field(default_factory=dict, description="Analysis options (excludeWetlands, excludeFloodlands, etc.)")
    # Pre-fetched hosting capacity data from search results (avoids re-fetching with different criteria)
    hosting_capacity_data: Optional[Dict[str, Dict[str, Any]]] = Field(None, description="Pre-fetched hosting capacity data keyed by parcel objectid")


class BulkParcelAnalyzeResponse(BaseModel):
    """Response model matching frontend expectations"""
    parcels: List[Dict[str, Any]]
    total_parcels: int
    total_acres: float
    total_buildable_acres: float
    average_buildable_percentage: float
    skipped_count: Optional[int] = 0
    processing_time_sec: Optional[float] = None


@router.post("/bulk-parcel-analyze", response_model=BulkParcelAnalyzeResponse)
async def bulk_parcel_analyze(request: BulkParcelAnalyzeRequest, current_user=Depends(get_current_user)):
    """
    Fast, approximate bulk buildable area analysis for many parcels.
    
    This endpoint prioritizes throughput over precision using:
    - Simplified geometries (ST_SimplifyPreserveTopology)
    - Parallel processing with ThreadPoolExecutor
    - Optimized PostGIS queries with bbox pre-filtering
    - Approximate area calculations
    
    Performance target: 500-1000 parcels in 5-8 seconds.
    
    Approximations:
    - Geometry simplification (configurable tolerance)
    - Coarse constraint intersection (bbox filtering)
    - Batch constraint fetching
    
    Args:
        request: BulkParcelAnalyzeRequest with parcel_objectids, optional polygon, and options
        
    Returns:
        BulkParcelAnalyzeResponse with buildable area metrics per parcel
    """
    start_time = time.time()
    
    try:
        # Validate input
        if not request.parcel_objectids:
            raise HTTPException(status_code=400, detail="No parcel objectids provided")
        
        if len(request.parcel_objectids) > 1500:
            raise HTTPException(status_code=400, detail="Maximum 1500 parcels allowed per request")
        
        logger.info(f"Starting bulk analysis for {len(request.parcel_objectids)} parcels")
        
        # Extract options
        opts = request.options or {}
        exclude_wetlands = bool(opts.get("excludeWetlands", True))
        exclude_floodlands = bool(opts.get("excludeFloodlands", True))
        exclude_buildings = bool(opts.get("excludeBuildings", True))
        exclude_roads = bool(opts.get("excludeRoads", True))
        exclude_transmission = bool(opts.get("excludeTransmission", False))
        exclude_tree_canopy = bool(opts.get("excludeTreeCanopy", False))
        
        # Hosting capacity lookup is optional - only fetch if explicitly requested
        include_hosting_capacity = bool(opts.get("includeHostingCapacity", False))
        
        # Setbacks in feet (convert to meters for PostGIS)
        wetland_setback_m = float(opts.get("wetlandSetbackFt", 50)) * 0.3048
        floodland_setback_m = float(opts.get("floodlandSetbackFt", 50)) * 0.3048
        building_setback_m = float(opts.get("buildingSetbackFt", 100)) * 0.3048
        road_setback_m = float(opts.get("roadSetbackFt", 25)) * 0.3048
        transmission_setback_m = float(opts.get("transmissionSetbackFt", 100)) * 0.3048
        tree_canopy_setback_m = float(opts.get("treeCanopySetbackFt", 10)) * 0.3048
        
        # Slope exclusion
        slope_cfg = opts.get("slopeExclusion") or {}
        slope_enabled = bool(slope_cfg.get("enabled", False))
        slope_threshold = float(slope_cfg.get("thresholdPercent", 15) or 15)
        
        # Fetch all parcels in one query
        db = next(get_db())
        try:
            fetch_start = time.time()
            # If pre-fetched hosting capacity data is provided, skip the expensive KNN fetch
            use_prefetched_hc = request.hosting_capacity_data is not None and len(request.hosting_capacity_data) > 0
            skip_hc_fetch = use_prefetched_hc  # Don't re-fetch if we have pre-fetched data
            
            parcels_data = _fetch_parcels_batch(db, request.parcel_objectids, include_hosting_capacity and not skip_hc_fetch)
            fetch_time = time.time() - fetch_start
            logger.info(f"Fetched {len(parcels_data)} parcels in {fetch_time:.2f}s (hosting_capacity={'prefetched' if use_prefetched_hc else ('enabled' if include_hosting_capacity else 'disabled')})")
            
            # Apply pre-fetched hosting capacity data if provided (from search results)
            # This ensures we use the same values that passed the original filter criteria
            if use_prefetched_hc and parcels_data:
                hc_applied = 0
                for parcel in parcels_data:
                    parcel_id = str(parcel['id'])
                    if parcel_id in request.hosting_capacity_data:
                        hc_info = request.hosting_capacity_data[parcel_id]
                        parcel['hosting_capacity_kw'] = hc_info.get('hosting_capacity_kw')
                        parcel['dist_owner_name'] = hc_info.get('dist_owner_name')
                        if hc_info.get('hosting_capacity_kw') is not None:
                            hc_applied += 1
                logger.info(f"Applied pre-fetched hosting capacity data to {hc_applied}/{len(parcels_data)} parcels")
            
            # Debug: Log hosting capacity data if enabled
            if (include_hosting_capacity or use_prefetched_hc) and parcels_data:
                hc_count = sum(1 for p in parcels_data if p.get('hosting_capacity_kw') is not None)
                logger.info(f"Hosting capacity data found for {hc_count}/{len(parcels_data)} parcels")
            
            if not parcels_data:
                raise HTTPException(status_code=400, detail="No parcels found with provided objectids")
            
            # Process parcels in parallel
            process_start = time.time()
            results = []
            skipped = 0
            
            with ThreadPoolExecutor(max_workers=APPROX_BUILDABLE_MAX_WORKERS) as executor:
                # Submit all parcel processing tasks
                future_to_parcel = {
                    executor.submit(
                        _process_single_parcel_fast,
                        parcel,
                        exclude_wetlands,
                        exclude_floodlands,
                        exclude_buildings,
                        exclude_roads,
                        exclude_transmission,
                        exclude_tree_canopy,
                        wetland_setback_m,
                        floodland_setback_m,
                        building_setback_m,
                        road_setback_m,
                        transmission_setback_m,
                        tree_canopy_setback_m,
                        slope_enabled,
                        slope_threshold,
                        APPROX_BUILDABLE_SIMPLIFY_TOL_M
                    ): parcel for parcel in parcels_data
                }
                
                # Collect results as they complete (increased timeout for infrastructure & concerns)
                for future in as_completed(future_to_parcel, timeout=300):  # 5 minutes total
                    try:
                        result = future.result(timeout=30)  # 30 seconds per parcel (infrastructure + concerns)
                        if result:
                            results.append(result)
                            logger.info(f"✓ Processed parcel {result.get('id')} - {result.get('buildable_percentage')}% buildable")
                        else:
                            skipped += 1
                    except TimeoutError:
                        parcel = future_to_parcel[future]
                        logger.warning(f"⏱ Timeout processing parcel {parcel.get('id', 'unknown')}")
                        skipped += 1
                    except Exception as e:
                        parcel = future_to_parcel[future]
                        logger.error(f"❌ Error processing parcel {parcel.get('id', 'unknown')}: {e}")
                        skipped += 1
            
            process_time = time.time() - process_start
            logger.info(f"Processed {len(results)} parcels in {process_time:.2f}s ({len(results)/process_time:.1f} parcels/sec)")
            
            # Calculate summary statistics
            total_parcels = len(results)
            total_acres = sum(p.get("acres", 0) for p in results)
            total_buildable_acres = sum(p.get("buildable_acres", 0) for p in results)
            average_buildable_percentage = (
                sum(p.get("buildable_percentage", 0) for p in results) / total_parcels
                if total_parcels > 0 else 0
            )
            
            total_time = time.time() - start_time
            logger.info(f"Bulk analysis complete: {total_parcels} parcels, {total_buildable_acres:.1f} buildable acres, {total_time:.2f}s total")
            
            return BulkParcelAnalyzeResponse(
                parcels=results,
                total_parcels=total_parcels,
                total_acres=round(total_acres, 2),
                total_buildable_acres=round(total_buildable_acres, 2),
                average_buildable_percentage=round(average_buildable_percentage, 2),
                skipped_count=skipped,
                processing_time_sec=round(total_time, 2)
            )
            
        finally:
            db.close()
            
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Bulk parcel analysis failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


def _fetch_parcels_batch(
    db,
    objectids: List[int],
    include_hosting_capacity: bool = False,
    parcels_table: Optional[str] = None,
    country_code: str = "US",
) -> List[Dict[str, Any]]:
    """Fetch all parcels in a single optimized query, optionally including hosting capacity from distribution lines"""
    try:
        if not parcels_table:
            parcels_table = section_data_source_resolver.get_table_sync(
                country_code, "land_ownership_details", "parcels"
            )
        else:
            from app.services.section_data_source_resolver import assert_safe_qualified_table
            parcels_table = assert_safe_qualified_table(parcels_table)
        safe_parcels = parcels_table
        # Create placeholders for IN clause
        placeholders = ','.join([f':oid_{i}' for i in range(len(objectids))])
        params = {f'oid_{i}': oid for i, oid in enumerate(objectids)}
        
        # Query parcels - include centroid only if we need hosting capacity
        if include_hosting_capacity:
            query = text(f"""
                SELECT 
                    objectid,
                    owner_name,
                    acres,
                    parcel_id,
                    state,
                    county,
                    ST_AsGeoJSON(geom) as geometry_json,
                    ST_XMin(ST_Envelope(geom)) as xmin,
                    ST_YMin(ST_Envelope(geom)) as ymin,
                    ST_XMax(ST_Envelope(geom)) as xmax,
                    ST_YMax(ST_Envelope(geom)) as ymax,
                    ST_X(ST_Centroid(geom)) as centroid_x,
                    ST_Y(ST_Centroid(geom)) as centroid_y
                FROM {safe_parcels}
                WHERE objectid IN ({placeholders})
            """)
        else:
            query = text(f"""
                SELECT 
                    objectid,
                    owner_name,
                    acres,
                    parcel_id,
                    state,
                    county,
                    ST_AsGeoJSON(geom) as geometry_json,
                    ST_XMin(ST_Envelope(geom)) as xmin,
                    ST_YMin(ST_Envelope(geom)) as ymin,
                    ST_XMax(ST_Envelope(geom)) as xmax,
                    ST_YMax(ST_Envelope(geom)) as ymax
                FROM {safe_parcels}
                WHERE objectid IN ({placeholders})
            """)
        
        result = db.execute(query, params)
        
        parcels = []
        centroid_map = {}  # Map objectid -> (centroid_x, centroid_y) - only used if hosting capacity enabled
        
        for row in result:
            parcel_id = str(row.objectid)
            parcels.append({
                'id': parcel_id,
                'owner_name': row.owner_name or 'Unknown',
                'acres': float(row.acres or 0),
                'parcel_id': row.parcel_id,
                'state': row.state,
                'county': row.county,
                'geometry': json.loads(row.geometry_json) if row.geometry_json else None,
                'bbox': [row.xmin, row.ymin, row.xmax, row.ymax] if all([row.xmin, row.ymin, row.xmax, row.ymax]) else None,
                'hosting_capacity_kw': None,
                'dist_owner_name': None
            })
            # Only collect centroids if hosting capacity is enabled
            if include_hosting_capacity and hasattr(row, 'centroid_x') and row.centroid_x and row.centroid_y:
                centroid_map[parcel_id] = (row.centroid_x, row.centroid_y)
        
        # Batch query for hosting capacity - ONLY if enabled
        if include_hosting_capacity and centroid_map:
            try:
                logger.info(f"Fetching hosting capacity for {len(centroid_map)} parcels...")
                hc_start = time.time()
                hosting_data = _fetch_hosting_capacity_batch(db, centroid_map)
                logger.info(f"Hosting capacity fetch completed in {time.time() - hc_start:.2f}s")
                for parcel in parcels:
                    hc_info = hosting_data.get(parcel['id'])
                    if hc_info:
                        parcel['hosting_capacity_kw'] = hc_info.get('hosting_capacity_kw')
                        parcel['dist_owner_name'] = hc_info.get('dist_owner_name')
            except Exception as e:
                logger.warning(f"Could not fetch hosting capacity data: {e}")
                # Continue without hosting capacity data
        
        return parcels
        
    except Exception as e:
        logger.error(f"Error fetching parcels batch: {e}")
        raise


def _fetch_hosting_capacity_batch(
    db,
    centroid_map: Dict[str, tuple],
    country_code: str = "US",
) -> Dict[str, Dict[str, Any]]:
    """
    Fetch hosting capacity for multiple parcels using their centroids.
    Uses KNN operator for fast nearest neighbor lookup.
    Searches within ~3 miles (0.05 degrees) to find nearest distribution line.
    Returns dict mapping parcel_id -> {hosting_capacity_kw, dist_owner_name}
    """
    try:
        results = {}
        distribution_table = section_data_source_resolver.get_table_sync(
            country_code, "electrical", "distribution_lines_leadgen"
        )
        
        # Process in smaller batches for efficiency
        parcel_ids = list(centroid_map.keys())
        batch_size = 100
        
        # Set a short timeout for this query
        db.execute(text("SET LOCAL statement_timeout = '10000'"))  # 10 seconds
        
        for i in range(0, len(parcel_ids), batch_size):
            batch_ids = parcel_ids[i:i + batch_size]
            
            # Build a single efficient query using LATERAL with KNN
            # Search within ~3 miles (0.05 degrees) to find nearest distribution line
            values_parts = []
            params = {}
            
            for j, pid in enumerate(batch_ids):
                cx, cy = centroid_map[pid]
                param_key = f"p{j}"
                values_parts.append(f"('{pid}', :{param_key}_x, :{param_key}_y)")
                params[f"{param_key}_x"] = cx
                params[f"{param_key}_y"] = cy
            
            if values_parts:
                query = text(f"""
                    WITH parcel_points AS (
                        SELECT * FROM (VALUES {','.join(values_parts)}) AS t(parcel_id, cx, cy)
                    )
                    SELECT 
                        pp.parcel_id,
                        dl."Hosting_capacity_Kw" as hosting_capacity_kw,
                        dl.owner_name as dist_owner_name
                    FROM parcel_points pp
                    LEFT JOIN LATERAL (
                        SELECT d."Hosting_capacity_Kw", d.owner_name
                        FROM {distribution_table} d
                        WHERE d.geom && ST_Expand(ST_SetSRID(ST_MakePoint(pp.cx, pp.cy), 4326), 0.05)
                        ORDER BY d.geom <-> ST_SetSRID(ST_MakePoint(pp.cx, pp.cy), 4326)
                        LIMIT 1
                    ) dl ON true
                """)
                
                batch_result = db.execute(query, params)
                
                for row in batch_result:
                    # Always include the result, even if hosting_capacity is null
                    # This ensures we get owner_name when available
                    results[row.parcel_id] = {
                        'hosting_capacity_kw': float(row.hosting_capacity_kw) if row.hosting_capacity_kw is not None else None,
                        'dist_owner_name': row.dist_owner_name
                    }
        
        logger.info(f"Hosting capacity batch results: {len(results)}/{len(centroid_map)} parcels have distribution line data")
        return results
        
    except Exception as e:
        logger.warning(f"Error fetching hosting capacity batch: {e}")
        return {}


def _process_single_parcel_fast(
    parcel: Dict[str, Any],
    exclude_wetlands: bool,
    exclude_floodlands: bool,
    exclude_buildings: bool,
    exclude_roads: bool,
    exclude_transmission: bool,
    exclude_tree_canopy: bool,
    wetland_setback_m: float,
    floodland_setback_m: float,
    building_setback_m: float,
    road_setback_m: float,
    transmission_setback_m: float,
    tree_canopy_setback_m: float,
    slope_enabled: bool,
    slope_threshold: float,
    simplify_tolerance_m: float
) -> Optional[Dict[str, Any]]:
    """
    Process a single parcel with constraint analysis, infrastructure distances, and concerns.
    Uses a separate DB connection per thread for parallel processing.
    """
    db = None
    try:
        parcel_id = parcel['id']
        geometry = parcel.get('geometry')
        bbox = parcel.get('bbox')
        
        if not geometry or not bbox:
            logger.warning(f"Parcel {parcel_id} missing geometry or bbox")
            return None
        
        # Get a database connection for this thread
        db = next(get_db())
        
        logger.info(f"[{parcel_id}] Starting constraint calculation")
        # Calculate constraint areas using optimized SQL with geometry union (like processed_aoi.py)
        constraint_areas, buildable_acres = _calculate_constraints_fast(
            db,
            geometry,
            bbox,
            exclude_wetlands,
            exclude_floodlands,
            exclude_buildings,
            exclude_roads,
            exclude_transmission,
            exclude_tree_canopy,
            slope_enabled,
            slope_threshold,
            wetland_setback_m,
            floodland_setback_m,
            building_setback_m,
            road_setback_m,
            transmission_setback_m,
            tree_canopy_setback_m,
            simplify_tolerance_m
        )
        
        # Buildable area now calculated correctly with geometry union (handles overlaps)
        total_acres = parcel['acres']
        total_constraint_acres = sum(constraint_areas.values())
        buildable_percentage = (buildable_acres / total_acres * 100) if total_acres > 0 else 0
        
        # Calculate total exclusions (for display - may have overlaps, but buildable is accurate)
        total_exclusions = total_acres - buildable_acres
        
        # Log constraint details for debugging
        logger.info(f"[{parcel_id}] Constraints calculated - Individual totals: {total_constraint_acres:.2f} acres | "
                   f"Wetlands: {constraint_areas.get('wetlands', 0):.2f}, "
                   f"Floods: {constraint_areas.get('floodlands', 0):.2f}, "
                   f"Buildings: {constraint_areas.get('buildings', 0):.2f}, "
                   f"Roads: {constraint_areas.get('roads', 0):.2f}, "
                   f"Transmission: {constraint_areas.get('transmission', 0):.2f}, "
                   f"Tree: {constraint_areas.get('tree_canopy', 0):.2f}, "
                   f"Slope: {constraint_areas.get('slope', 0):.2f} | "
                   f"True exclusions (unioned): {total_exclusions:.2f} acres | "
                   f"Buildable: {buildable_acres:.2f} acres ({buildable_percentage:.1f}%)")
        
        logger.info(f"[{parcel_id}] Starting infrastructure calculation")
        # Calculate infrastructure distances
        infrastructure = _calculate_infrastructure_distances(db, geometry)
        logger.info(f"[{parcel_id}] Infrastructure done")
        
        logger.info(f"[{parcel_id}] Starting concerns calculation")
        # Calculate concerns (now with geography indexes)
        concerns = _calculate_concerns(db, geometry)
        logger.info(f"[{parcel_id}] Concerns done")
        
        # Calculate tentative solar capacity using same logic as /geoprocessing/pv-system-design API
        solar_capacity = _calculate_solar_capacity_from_buildable_acres(buildable_acres)
        
        # Build result matching frontend expectations
        result = {
            'id': parcel_id,
            'owner_name': parcel['owner_name'],
            'acres': round(total_acres, 2),
            'buildable_acres': round(buildable_acres, 2),
            'buildable_percentage': round(buildable_percentage, 1),
            'solar_capacity': solar_capacity,
            'exclusions_acres': round(total_exclusions, 2),  # True exclusions (geometry-based, handles overlaps)
            'geometry': geometry,
            'properties': {
                'owner_name': parcel['owner_name'],
                'acres': total_acres,
                'parcel_id': parcel.get('parcel_id'),
                'state': parcel.get('state'),
                'county': parcel.get('county'),
                'hosting_capacity_kw': parcel.get('hosting_capacity_kw'),
                'dist_owner_name': parcel.get('dist_owner_name')
            },
            'areas_acres': {
                'federalWetlands': round(constraint_areas.get('wetlands', 0), 2),
                'floodlands': round(constraint_areas.get('floodlands', 0), 2),
                'buildings': round(constraint_areas.get('buildings', 0), 2),
                'roads': round(constraint_areas.get('roads', 0), 2),
                'transmission': round(constraint_areas.get('transmission', 0), 2),
                'treeCanopy': round(constraint_areas.get('tree_canopy', 0), 2),
                'slope': round(constraint_areas.get('slope', 0), 2)
            },
            'nearest_infrastructure': infrastructure,
            'concerns': concerns
        }
        
        return result
        
    except Exception as e:
        logger.error(f"Error processing parcel {parcel.get('id', 'unknown')}: {e}")
        return None
    finally:
        if db:
            try:
                db.close()
            except:
                pass


def _calculate_infrastructure_distances(
    db,
    geometry: Dict[str, Any],
    country_code: str = "US",
) -> Dict[str, Optional[float]]:
    """
    Calculate distances to nearest infrastructure (substations, transmission, distribution).
    Returns distances in miles.
    """
    try:
        geom_json = json.dumps(geometry)
        substations_table = section_data_source_resolver.get_table_sync(
            country_code, "electrical", "substations"
        )
        transmission_table = section_data_source_resolver.get_table_sync(
            country_code, "electrical", "transmission_lines"
        )
        distribution_table = section_data_source_resolver.get_table_sync(
            country_code, "electrical", "distribution_lines_leadgen"
        )
        
        # Set statement timeout to prevent hanging queries
        db.execute(text("SET LOCAL statement_timeout = '5000'"))  # 5 second timeout
        
        # Single query to get centroid and infrastructure distances
        # Uses KNN operator (<->) with spatial index for fast nearest neighbor lookup
        query = text(f"""
            WITH parcel_centroid AS (
                SELECT ST_Centroid(ST_SetSRID(ST_GeomFromGeoJSON(:geom_json), 4326)) AS geom
            )
            SELECT 
                (
                    SELECT ST_Distance(pc.geom::geography, ss.geom::geography) * 0.000621371
                    FROM {substations_table} ss
                    WHERE ss.geom IS NOT NULL
                    ORDER BY ss.geom <-> pc.geom
                    LIMIT 1
                ) AS nearest_substation_miles,
                (
                    SELECT ST_Distance(pc.geom::geography, tl.geom::geography) * 0.000621371
                    FROM {transmission_table} tl
                    WHERE tl.geom IS NOT NULL
                    ORDER BY tl.geom <-> pc.geom
                    LIMIT 1
                ) AS nearest_transmission_miles,
                (
                    SELECT ST_Distance(pc.geom::geography, dl.geom::geography) * 0.000621371
                    FROM {distribution_table} dl
                    WHERE dl.geom IS NOT NULL
                      AND dl.geom && ST_Expand(pc.geom, 0.1)  -- ~6 mile bbox filter for index
                    ORDER BY dl.geom <-> pc.geom
                    LIMIT 1
                ) AS nearest_distribution_miles
            FROM parcel_centroid pc
        """)
        
        result = db.execute(query, {'geom_json': geom_json}).first()
        
        if result:
            return {
                'nearest_substation_miles': round(result.nearest_substation_miles, 2) if result.nearest_substation_miles is not None else None,
                'nearest_transmission_miles': round(result.nearest_transmission_miles, 2) if result.nearest_transmission_miles is not None else None,
                'nearest_distribution_miles': round(result.nearest_distribution_miles, 2) if result.nearest_distribution_miles is not None else None
            }
        else:
            return {
                'nearest_substation_miles': None,
                'nearest_transmission_miles': None,
                'nearest_distribution_miles': None
            }
            
    except Exception as e:
        logger.warning(f"Error calculating infrastructure distances: {e}")
        # Rollback transaction if it failed (so next query can run)
        try:
            db.rollback()
        except:
            pass
        return {
            'nearest_substation_miles': None,
            'nearest_transmission_miles': None,
            'nearest_distribution_miles': None
        }


def _calculate_concerns(
    db,
    geometry: Dict[str, Any],
    country_code: str = "US",
) -> Dict[str, Any]:
    """
    Calculate environmental/regulatory risk levels for renewable energy project development.
    
    Risk levels based on industry-standard buffers for solar/wind permitting:
    - Critical: Constraint intersects parcel (fatal flaw, requires redesign or exclusion)
    - High: Within 0.25 miles (detailed studies required - biological/cultural/legal review)
    - Moderate: 0.25 - 0.5 miles (standard assessments recommended)
    - Low: 0.5 - 1 mile (due diligence review, minimal risk)
    - None: Beyond 1 mile (no action needed)
    
    Returns:
        Dictionary with risk level and distance (in miles) for each concern type:
        - te_species: T&E Species / Critical Habitat (ESA compliance)
        - archaeological: Historic/Cultural Sites (Section 106 compliance)
        - conservation: Conservation Easements (land use restrictions)
    """
    # Distance thresholds in meters (based on renewable energy permitting standards)
    THRESHOLD_HIGH_M = 402.336      # 0.25 miles - requires detailed study
    THRESHOLD_MODERATE_M = 804.672  # 0.5 miles - standard assessment
    THRESHOLD_LOW_M = 1609.344      # 1 mile - due diligence only
    MAX_SEARCH_M = 1609.344         # 1 mile search radius (beyond = no concern)
    # Buffer in degrees for bbox pre-filter (~0.015 degrees ≈ 1 mile at mid-latitudes)
    BBOX_BUFFER_DEG = 0.02          # Slightly larger than 1 mile to ensure coverage
    
    def classify_risk(distance_m: Optional[float], intersects: bool = False) -> Dict[str, Any]:
        """
        Classify risk level based on distance and intersection status.
        Returns dict with 'level' and 'distance_miles' for UI display.
        """
        if intersects or (distance_m is not None and distance_m <= 0):
            return {'level': 'Critical', 'distance_miles': 0.0}
        if distance_m is None:
            return {'level': 'None', 'distance_miles': None}
        
        distance_miles = round(distance_m / 1609.344, 2)  # Convert to miles
        
        if distance_m <= THRESHOLD_HIGH_M:
            return {'level': 'High', 'distance_miles': distance_miles}
        elif distance_m <= THRESHOLD_MODERATE_M:
            return {'level': 'Moderate', 'distance_miles': distance_miles}
        elif distance_m <= THRESHOLD_LOW_M:
            return {'level': 'Low', 'distance_miles': distance_miles}
        else:
            return {'level': 'None', 'distance_miles': None}
    
    try:
        geom_json = json.dumps(geometry)
        critical_habitat_table = section_data_source_resolver.get_table_sync(
            country_code, "environmental_due_diligence", "critical_habitat"
        )
        nrhp_table = section_data_source_resolver.get_table_sync(
            country_code, "environmental_due_diligence", "nrhp"
        )
        nced_table = section_data_source_resolver.get_table_sync(
            country_code, "environmental_due_diligence", "nced"
        )
        
        # Set statement timeout to prevent hanging queries
        db.execute(text("SET LOCAL statement_timeout = '10000'"))  # 10 second timeout
        
        # OPTIMIZED query using:
        # 1. Full parcel boundary for accurate edge-to-edge distance calculations
        # 2. ST_Expand with bbox (&&) operator for spatial index usage
        # 3. Geometry-based intersection check (faster than geography)
        # 4. Only convert to geography for final distance calculation
        query = text(f"""
            WITH parcel AS (
                SELECT ST_SetSRID(ST_GeomFromGeoJSON(:geom_json), 4326) AS geom
            ),
            parcel_bbox AS (
                SELECT ST_Expand(geom, :bbox_buffer) AS expanded_bbox FROM parcel
            )
            SELECT 
                -- T&E Species (Critical Habitat) - optimized with bbox pre-filter
                (
                    SELECT EXISTS(
                        SELECT 1 FROM parcel p, parcel_bbox pb, {critical_habitat_table} ch
                        WHERE ch.geom IS NOT NULL 
                          AND ch.geom && pb.expanded_bbox
                          AND ST_Intersects(p.geom, ch.geom)
                    )
                ) AS te_intersects,
                (
                    SELECT ST_Distance(p.geom::geography, ch.geom::geography)
                    FROM parcel p, parcel_bbox pb, {critical_habitat_table} ch
                    WHERE ch.geom IS NOT NULL
                      AND ch.geom && pb.expanded_bbox
                    ORDER BY p.geom <-> ch.geom
                    LIMIT 1
                ) AS te_distance_m,
                
                -- Archaeological (NRHP) - optimized with bbox pre-filter
                (
                    SELECT EXISTS(
                        SELECT 1 FROM parcel p, parcel_bbox pb, {nrhp_table} nrh
                        WHERE nrh.geometry IS NOT NULL 
                          AND nrh.geometry && pb.expanded_bbox
                          AND ST_Intersects(p.geom, nrh.geometry)
                    )
                ) AS arch_intersects,
                (
                    SELECT ST_Distance(p.geom::geography, nrh.geometry::geography)
                    FROM parcel p, parcel_bbox pb, {nrhp_table} nrh
                    WHERE nrh.geometry IS NOT NULL
                      AND nrh.geometry && pb.expanded_bbox
                    ORDER BY p.geom <-> nrh.geometry
                    LIMIT 1
                ) AS arch_distance_m,
                
                -- Conservation Easements (NCED) - optimized with bbox pre-filter
                (
                    SELECT EXISTS(
                        SELECT 1 FROM parcel p, parcel_bbox pb, {nced_table} nced
                        WHERE nced.geometry IS NOT NULL 
                          AND nced.geometry && pb.expanded_bbox
                          AND ST_Intersects(p.geom, nced.geometry)
                    )
                ) AS cons_intersects,
                (
                    SELECT ST_Distance(p.geom::geography, nced.geometry::geography)
                    FROM parcel p, parcel_bbox pb, {nced_table} nced
                    WHERE nced.geometry IS NOT NULL
                      AND nced.geometry && pb.expanded_bbox
                    ORDER BY p.geom <-> nced.geometry
                    LIMIT 1
                ) AS cons_distance_m
            FROM parcel p
        """)
        
        result = db.execute(query, {
            'geom_json': geom_json, 
            'bbox_buffer': BBOX_BUFFER_DEG
        }).first()
        
        if result:
            # Apply distance threshold - if beyond 1 mile, treat as None
            te_dist = result.te_distance_m
            if te_dist is not None and te_dist > MAX_SEARCH_M:
                te_dist = None
            
            arch_dist = result.arch_distance_m
            if arch_dist is not None and arch_dist > MAX_SEARCH_M:
                arch_dist = None
                
            cons_dist = result.cons_distance_m
            if cons_dist is not None and cons_dist > MAX_SEARCH_M:
                cons_dist = None
            
            te_risk = classify_risk(te_dist, result.te_intersects)
            arch_risk = classify_risk(arch_dist, result.arch_intersects)
            cons_risk = classify_risk(cons_dist, result.cons_intersects)
            
            return {
                'te_species': te_risk['level'],
                'te_species_distance': te_risk['distance_miles'],
                'archaeological': arch_risk['level'],
                'archaeological_distance': arch_risk['distance_miles'],
                'conservation': cons_risk['level'],
                'conservation_distance': cons_risk['distance_miles']
            }
        else:
            return {
                'te_species': 'None',
                'te_species_distance': None,
                'archaeological': 'None',
                'archaeological_distance': None,
                'conservation': 'None',
                'conservation_distance': None
            }
            
    except Exception as e:
        logger.warning(f"Error calculating concerns: {e}")
        try:
            db.rollback()
        except:
            pass
        return {
            'te_species': 'None',
            'te_species_distance': None,
            'archaeological': 'None',
            'archaeological_distance': None,
            'conservation': 'None',
            'conservation_distance': None
        }


def _calculate_solar_capacity_from_buildable_acres(buildable_acres: float, dc_ac_ratio: float = 1.4) -> Dict[str, float]:
    """
    Calculate solar capacity from buildable acres using the same logic as /geoprocessing/pv-system-design API.
    
    This function uses the exact same calculation as the pv-system-design endpoint:
    - DC capacity: buildable_acres / 3.5 (3.5 acres per MWp) - matches line 2547
    - AC capacity: DC / dc_ac_ratio - matches line 2549 (target AC calculation)
    
    Note: The API uses dc_ac_ratio as a TARGET ratio (default 1.4), then calculates an ACHIEVED ratio
    after selecting inverters. For parcel analysis, we use the target ratio directly since we don't
    perform inverter selection. The achieved ratio in the API is: actual_dc / final_ac (line 2636).
    
    Args:
        buildable_acres: Buildable area in acres
        dc_ac_ratio: Target DC/AC ratio (default 1.4, matches pv-system-design API default)
        
    Returns:
        Dictionary with mw_dc, mw_ac, and dc_ac_ratio (target ratio used)
    """
    if buildable_acres <= 0:
        return {
            'mw_dc': 0.0,
            'mw_ac': 0.0,
            'dc_ac_ratio': dc_ac_ratio
        }
    
    # Same calculation as pv-system-design API (lines 2547-2549 in geoprocessing.py)
    # 1. Calculate DC capacity (3.5 acres per MWp) - matches API line 2547
    dc_capacity_mw = buildable_acres / 3.5
    # 2. Calculate target AC capacity using DC/AC ratio - matches API line 2549
    # Note: API uses this as target_ac_capacity_mw, then adjusts based on inverter selection
    # For parcel analysis, we use this directly as the AC capacity estimate
    ac_capacity_mw = dc_capacity_mw / dc_ac_ratio
    
    return {
        'mw_dc': round(dc_capacity_mw, 2),
        'mw_ac': round(ac_capacity_mw, 2),
        'dc_ac_ratio': round(dc_ac_ratio, 2)  # This is the target ratio, not the achieved ratio
    }


def _calculate_constraints_fast(
    db,
    geometry: Dict[str, Any],
    bbox: List[float],
    exclude_wetlands: bool,
    exclude_floodlands: bool,
    exclude_buildings: bool,
    exclude_roads: bool,
    exclude_transmission: bool,
    exclude_tree_canopy: bool,
    slope_enabled: bool,
    slope_threshold: float,
    wetland_setback_m: float,
    floodland_setback_m: float,
    building_setback_m: float,
    road_setback_m: float,
    transmission_setback_m: float,
    tree_canopy_setback_m: float,
    simplify_tolerance_m: float,
    country_code: str = "US",
) -> Dict[str, float]:
    """
    Calculate constraint areas using optimized PostGIS queries.
    Uses simplified geometries and bbox pre-filtering for speed.
    """
    constraint_areas = {}
    geom_json = json.dumps(geometry)
    xmin, ymin, xmax, ymax = bbox
    wetland_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "wetland"
    )
    floodland_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "floodland"
    )
    buildings_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "buildings"
    )
    roads_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "roads"
    )
    transmission_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "transmission_lines"
    )
    tree_canopy_table = section_data_source_resolver.get_table_sync(
        country_code, "constraint_map_analysis", "usa_tree_canopy"
    )
    slope_table = section_data_source_resolver.get_table_sync(
        country_code, "topography", "slope_percentage"
    )
    
    # Log input parameters for debugging
    logger.info(f"Constraint calculation params - Wetlands: {exclude_wetlands} ({wetland_setback_m}m), "
               f"Floods: {exclude_floodlands} ({floodland_setback_m}m), "
               f"Buildings: {exclude_buildings} ({building_setback_m}m), "
               f"Roads: {exclude_roads} ({road_setback_m}m), "
               f"Transmission: {exclude_transmission} ({transmission_setback_m}m), "
               f"Tree: {exclude_tree_canopy} ({tree_canopy_setback_m}m), "
               f"Slope: {slope_enabled} (>={slope_threshold}%)")
    
    # Diagnostic query disabled for performance (was causing freezes)
    # SRIDs confirmed: slope=5070, wetland=4326, floodland=4326, buildings/roads/transmission=4326, tree_canopy=4326
    logger.info(f"Processing constraints with correct SRIDs: slope=5070, wetland=4326, floodland=4326, others=4326")
    
    try:
        # Set statement timeout to prevent hanging queries (30 seconds)
        db.execute(text("SET LOCAL statement_timeout = '30000'"))
        
        # Single optimized query for all constraints with proper geometry union (like processed_aoi.py)
        query = text(f"""
            WITH parcel AS (
                SELECT 
                    ST_SimplifyPreserveTopology(
                        ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(:geom_json), 4326), 5070),
                        :simplify_tol
                    ) AS geom_5070,
                    ST_MakeEnvelope(:xmin, :ymin, :xmax, :ymax, 4326) AS bbox_4326,
                    ST_MakeEnvelope(:xmin, :ymin, :xmax, :ymax, 4326) AS bbox_4326_floodland,
                    ST_Transform(ST_MakeEnvelope(:xmin, :ymin, :xmax, :ymax, 4326), 5070) AS bbox_5070
            ),
            -- Collect all constraint geometries (buffered and clipped to parcel)
            wetlands_geoms AS (
                SELECT ST_Intersection(
                    p.geom_5070,
                    ST_Buffer(ST_Transform(w.wkb_geometry, 5070), :wetland_setback)
                ) AS geom
                FROM parcel p, {wetland_table} w
                WHERE :exclude_wetlands AND ST_Intersects(w.wkb_geometry, p.bbox_4326)
            ),
            floodlands_geoms AS (
                SELECT ST_Intersection(
                    p.geom_5070,
                    ST_Buffer(
                        ST_SimplifyPreserveTopology(ST_Transform(f.geom, 5070), :simplify_tol),
                        :floodland_setback
                    )
                ) AS geom
                FROM parcel p, {floodland_table} f
                WHERE :exclude_floodlands 
                    AND f.geom && p.bbox_4326_floodland
                    AND {excluded_flood_zone_sql('f.fld_zone')}
                    AND ST_Intersects(f.geom, p.bbox_4326_floodland)
            ),
            buildings_geoms AS (
                SELECT ST_Intersection(
                    p.geom_5070,
                    ST_Buffer(
                        ST_SimplifyPreserveTopology(ST_Transform(b.geom, 5070), :simplify_tol),
                        :building_setback
                    )
                ) AS geom
                FROM parcel p, {buildings_table} b
                WHERE :exclude_buildings 
                    AND b.geom && p.bbox_4326
                    AND ST_Intersects(b.geom, p.bbox_4326)
            ),
            roads_geoms AS (
                SELECT ST_Intersection(
                    p.geom_5070,
                    ST_Buffer(
                        ST_SimplifyPreserveTopology(ST_Transform(r.geom, 5070), :simplify_tol),
                        :road_setback
                    )
                ) AS geom
                FROM parcel p, {roads_table} r
                WHERE :exclude_roads 
                    AND r.geom && p.bbox_4326
                    AND ST_Intersects(r.geom, p.bbox_4326)
            ),
            transmission_geoms AS (
                SELECT ST_Intersection(
                    p.geom_5070,
                    ST_Buffer(
                        ST_SimplifyPreserveTopology(ST_Transform(t.geom, 5070), :simplify_tol),
                        :transmission_setback
                    )
                ) AS geom
                FROM parcel p, {transmission_table} t
                WHERE :exclude_transmission 
                    AND t.geom && p.bbox_4326
                    AND ST_Intersects(t.geom, p.bbox_4326)
            ),
            -- Fast tree canopy calculation from raster (pixel counting, no polygonization)
            -- Optimized with bbox pre-filter for spatial index usage
            tree_canopy_pixels AS (
                SELECT 
                    CASE WHEN :exclude_tree_canopy THEN
                        (SELECT COALESCE(SUM((pvc).count), 0)
                         FROM (
                             SELECT ST_ValueCount(ST_Clip(rast, geom_4326, TRUE), 1) AS pvc
                             FROM parcel p,
                                  (SELECT ST_Transform(p.geom_5070, 4326) AS geom_4326 FROM parcel p) AS parcel_4326,
                                  {tree_canopy_table} t
                             WHERE t.rast && p.bbox_4326  -- Fast bbox filter using spatial index
                               AND ST_Intersects(t.rast, p.bbox_4326)  -- Precise bbox check
                         ) AS pixel_counts
                         WHERE (pvc).value >= 10 AND (pvc).value < 255)
                    ELSE 0
                    END AS pixel_count
                FROM parcel p
            ),
            tree_canopy_area_calc AS (
                SELECT (pixel_count * 900 * 0.000247105) AS acres
                FROM tree_canopy_pixels
            ),
            -- Fast slope calculation from raster (pixel counting, no polygonization)
            -- Slope raster is in SRID 5070
            -- Count pixels >= threshold (e.g., >= 15% slope)
            slope_pixels AS (
                SELECT 
                    CASE WHEN :slope_enabled THEN
                        (SELECT COALESCE(SUM((pvc).count), 0)
                         FROM (
                             SELECT ST_ValueCount(ST_Clip(rast, p.geom_5070, TRUE), 1) AS pvc
                             FROM parcel p, {slope_table} s
                             WHERE s.rast && p.bbox_5070  -- Fast bbox filter using spatial index
                               AND ST_Intersects(s.rast, p.bbox_5070)  -- Precise bbox check
                         ) AS pixel_counts
                         WHERE (pvc).value >= :slope_threshold AND (pvc).value < 255)
                    ELSE 0
                    END AS pixel_count
                FROM parcel p
            ),
            slope_area_calc AS (
                SELECT (pixel_count * 900 * 0.000247105) AS acres
                FROM slope_pixels
            ),
            -- Union all constraint geometries (removes overlaps like processed_aoi.py)
            all_constraints AS (
                SELECT geom FROM wetlands_geoms
                UNION ALL
                SELECT geom FROM floodlands_geoms
                UNION ALL
                SELECT geom FROM buildings_geoms
                UNION ALL
                SELECT geom FROM roads_geoms
                UNION ALL
                SELECT geom FROM transmission_geoms
            ),
            constraints_union AS (
                SELECT ST_Union(geom) AS geom
                FROM all_constraints
            ),
            -- Calculate individual constraint areas for display
            wetlands_area AS (
                SELECT COALESCE(SUM(ST_Area(geom)) * 0.000247105, 0) AS acres
                FROM wetlands_geoms
            ),
            floodlands_area AS (
                SELECT COALESCE(SUM(ST_Area(geom)) * 0.000247105, 0) AS acres
                FROM floodlands_geoms
            ),
            buildings_area AS (
                SELECT COALESCE(SUM(ST_Area(geom)) * 0.000247105, 0) AS acres
                FROM buildings_geoms
            ),
            roads_area AS (
                SELECT COALESCE(SUM(ST_Area(geom)) * 0.000247105, 0) AS acres
                FROM roads_geoms
            ),
            transmission_area AS (
                SELECT COALESCE(SUM(ST_Area(geom)) * 0.000247105, 0) AS acres
                FROM transmission_geoms
            ),
            -- Calculate buildable area from geometry-based constraints
            buildable_geom AS (
                SELECT COALESCE(
                    ST_Difference(p.geom_5070, COALESCE(c.geom, ST_GeomFromText('POLYGON EMPTY', 5070))),
                    p.geom_5070
                ) AS geom
                FROM parcel p
                LEFT JOIN constraints_union c ON true
            ),
            geom_buildable AS (
                SELECT COALESCE(ST_Area(geom) * 0.000247105, 0) AS acres
                FROM buildable_geom
            ),
            -- Final buildable area subtracts tree canopy and slope (raster-based, not in geometry union)
            buildable_area AS (
                SELECT GREATEST(0, gb.acres - tc.acres - sc.acres) AS acres
                FROM geom_buildable gb, tree_canopy_area_calc tc, slope_area_calc sc
            )
            SELECT 
                (SELECT acres FROM wetlands_area) AS wetlands,
                (SELECT acres FROM floodlands_area) AS floodlands,
                (SELECT acres FROM buildings_area) AS buildings,
                (SELECT acres FROM roads_area) AS roads,
                (SELECT acres FROM transmission_area) AS transmission,
                (SELECT acres FROM tree_canopy_area_calc) AS tree_canopy,
                (SELECT acres FROM slope_area_calc) AS slope,
                (SELECT acres FROM buildable_area) AS buildable_acres
        """)
        
        result = db.execute(query, {
            'geom_json': geom_json,
            'xmin': xmin,
            'ymin': ymin,
            'xmax': xmax,
            'ymax': ymax,
            'simplify_tol': simplify_tolerance_m,
            'exclude_wetlands': exclude_wetlands,
            'exclude_floodlands': exclude_floodlands,
            'exclude_buildings': exclude_buildings,
            'exclude_roads': exclude_roads,
            'exclude_transmission': exclude_transmission,
            'exclude_tree_canopy': exclude_tree_canopy,
            'slope_enabled': slope_enabled,
            'slope_threshold': slope_threshold,
            'wetland_setback': wetland_setback_m,
            'floodland_setback': floodland_setback_m,
            'building_setback': building_setback_m,
            'road_setback': road_setback_m,
            'transmission_setback': transmission_setback_m,
            'tree_canopy_setback': tree_canopy_setback_m
        }).first()
        
        if result:
            constraint_areas['wetlands'] = float(result.wetlands or 0)
            constraint_areas['floodlands'] = float(result.floodlands or 0)
            constraint_areas['buildings'] = float(result.buildings or 0)
            constraint_areas['roads'] = float(result.roads or 0)
            constraint_areas['transmission'] = float(result.transmission or 0)
            constraint_areas['tree_canopy'] = float(result.tree_canopy or 0)
            constraint_areas['slope'] = float(result.slope or 0)
            buildable_acres = float(result.buildable_acres or 0)
            
            logger.info(f"Constraint query result: wetlands={result.wetlands}, floodlands={result.floodlands}, "
                       f"buildings={result.buildings}, roads={result.roads}, transmission={result.transmission}, "
                       f"tree_canopy={result.tree_canopy}, slope={result.slope}, buildable={buildable_acres}")
        else:
            logger.warning("Constraint calculation query returned no results")
            buildable_acres = 0.0
        
        return constraint_areas, buildable_acres
        
    except Exception as e:
        logger.error(f"Error calculating constraints: {e}", exc_info=True)
        try:
            db.rollback()
        except:
            pass
        return {}, 0.0
