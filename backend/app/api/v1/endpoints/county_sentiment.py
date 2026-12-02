from fastapi import APIRouter, HTTPException, Depends
from app.services.fb_db_service import DatabaseService
from app.services.cache_service import cache_service, cached
from app.api.dependencies import get_current_user
from app.services.storage_access import require_project_access
from app.services.logging_service import get_logger, log_performance, log_api_request
from app.services.database_service import with_database_retry
from sqlalchemy import text
from app.core.database import get_db
import json
import requests
from shapely.geometry import shape
from shapely.ops import unary_union
import os
from openai import OpenAI
import re
from pydantic import BaseModel, validator
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, Optional, List
from urllib.parse import urlparse
import asyncio
from tenacity import retry, stop_after_attempt, wait_exponential

# Optional date parsing via dateutil (pandas depends on this, but keep optional)
try:
    from dateutil import parser as date_parser  # type: ignore
except Exception:  # pragma: no cover
    date_parser = None  # Fallback if dateutil isn't available

# (Removed VADER dependency; using domain-specific logic with TextBlob fallback)

logger = get_logger(__name__)

router = APIRouter()

class CountySentimentRequest(BaseModel):
    project_id: str
    force_refresh: bool = False
    seed_urls: Optional[List[str]] = None
    
    @validator('project_id')
    def validate_project_id(cls, v):
        if not v or not v.strip():
            raise ValueError('project_id cannot be empty')
        return v.strip()

class CountySentimentData(BaseModel):
    county: str
    state_code: str
    explanation: str
    sentiment_analysis: str
    cached: bool = False
    module_used: Optional[str] = None

class CountySentimentResponse(BaseModel):
    counties: List[CountySentimentData]
    all_modules: Optional[Dict[str, List[CountySentimentData]]] = None
    selected_module: Optional[str] = None
    processing_time_ms: Optional[float] = None

def _extract_counties_from_geojson_geometry(
    geojson: Dict[str, Any],
    boundary_table: Optional[str] = None,
    country_code: str = "US",
) -> List[Dict[str, str]]:
    """Extract all unique counties that intersect with the GeoJSON geometry using PostGIS.
    
    This handles cases where drawn polygons or parcels span multiple county boundaries.
    Returns a list of dictionaries with 'county' and 'state_code' keys.
    """
    counties = []
    county_state_pairs = set()
    
    try:
        from app.services.section_data_source_resolver import (
            assert_safe_qualified_table,
            section_data_source_resolver,
        )

        if not boundary_table:
            boundary_table = section_data_source_resolver.get_table_sync(
                country_code, "county_sentiment_analysis", "boundary"
            )
        else:
            boundary_table = assert_safe_qualified_table(boundary_table)

        db = next(get_db())
        
        # Extract features and build GeometryCollection for PostGIS
        features = []
        if isinstance(geojson, dict):
            if geojson.get("type") == "FeatureCollection":
                features = geojson.get("features", [])
            elif geojson.get("type") in ["Polygon", "MultiPolygon"]:
                # Single geometry, wrap it
                features = [{"type": "Feature", "geometry": geojson}]
        elif isinstance(geojson, list):
            features = geojson
        
        if not features:
            logger.warning("No features found in geojson for county extraction")
            db.close()
            return []
        
        # Extract geometries from features and union them
        geometries = []
        for feature in features:
            if isinstance(feature, dict):
                geom = feature.get("geometry")
                if geom:
                    geometries.append(geom)
        
        if not geometries:
            logger.warning("No valid geometries found in features for county extraction")
            db.close()
            return []
        
        logger.info(f"Processing {len(geometries)} geometries for county intersection")
        
        # Union all geometries into a single geometry for querying
        # Use shapely to union geometries client-side, then convert back to GeoJSON
        try:
            from shapely.geometry import shape, mapping
            from shapely.ops import unary_union
            
            shapely_geoms = []
            for geom in geometries:
                try:
                    shapely_geom = shape(geom)
                    if shapely_geom.is_valid:
                        shapely_geoms.append(shapely_geom)
                    else:
                        # Try to fix invalid geometry
                        shapely_geom = shapely_geom.buffer(0)
                        if shapely_geom.is_valid:
                            shapely_geoms.append(shapely_geom)
                except Exception as e:
                    logger.warning(f"Error converting geometry to shapely: {e}")
                    continue
            
            if not shapely_geoms:
                logger.warning("No valid shapely geometries after conversion")
                db.close()
                return []
            
            # Union all geometries
            if len(shapely_geoms) == 1:
                unioned_geom = shapely_geoms[0]
            else:
                unioned_geom = unary_union(shapely_geoms)
            
            # Convert back to GeoJSON
            unioned_geojson = mapping(unioned_geom)
            geojson_str = json.dumps(unioned_geojson)
            
        except Exception as e:
            logger.warning(f"Error using shapely union, falling back to PostGIS union: {e}")
            # Fallback: create a GeometryCollection and let PostGIS handle it
            if len(geometries) == 1:
                geojson_str = json.dumps(geometries[0])
            else:
                geometry_collection = {
                    "type": "GeometryCollection",
                    "geometries": geometries
                }
                geojson_str = json.dumps(geometry_collection)
        
        safe_boundary = boundary_table
        # Query to find all counties that intersect with the unioned geometry
        query = text(f"""
            WITH aoi_raw AS (
                SELECT ST_SetSRID(ST_GeomFromGeoJSON(:geojson), 4326) AS geom
            ),
            aoi_valid AS (
                SELECT ST_MakeValid(ST_Force2D(geom)) AS geom FROM aoi_raw
            ),
            aoi_union AS (
                SELECT 
                    CASE 
                        WHEN GeometryType(geom) = 'GEOMETRYCOLLECTION' THEN
                            ST_UnaryUnion(ST_CollectionExtract(geom, 3))
                        ELSE
                            geom
                    END AS geom
                FROM aoi_valid
            ),
            aoi_poly AS (
                SELECT ST_UnaryUnion(ST_CollectionExtract(geom, 3)) AS geom FROM aoi_union
            ),
            aoi AS (
                SELECT geom FROM aoi_poly WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
            )
            SELECT DISTINCT
                LOWER(TRIM(REPLACE(REPLACE(cb.county_name, ' County', ''), ' county', ''))) AS county_name,
                UPPER(TRIM(cb.state_abbreviation)) AS state_code
            FROM {safe_boundary} cb, aoi
            WHERE ST_Intersects(cb.geom, aoi.geom)
            ORDER BY county_name, state_code
        """)
        
        result = db.execute(query, {"geojson": geojson_str})
        
        for row in result:
            county = row[0]
            state_code = _normalize_state_display_name(row[1])
            
            if county and state_code:
                # Capitalize first letter of county name
                county = county.capitalize()
                
                pair_key = (county.lower(), state_code.lower())
                if pair_key not in county_state_pairs:
                    county_state_pairs.add(pair_key)
                    counties.append({
                        "county": county,
                        "state_code": state_code
                    })
        
        db.close()
        logger.info(f"Extracted {len(counties)} unique counties from geometry intersection: {counties}")
        return counties
        
    except Exception as e:
        logger.error(f"Error extracting counties from geometry: {e}", exc_info=True)
        try:
            db.close()
        except:
            pass
        return []

def _extract_unique_counties_from_parcels(project_data: Dict[str, Any]) -> List[Dict[str, str]]:
    """Extract all unique counties from parcels in the project.
    
    Returns a list of dictionaries with 'county' and 'state_code' keys.
    If no parcels found, returns empty list.
    """
    counties = []
    county_state_pairs = set()
    
    try:
        # Check aoiGeoJSON for parcel features
        aoi_geojson = project_data.get("aoiGeoJSON")
        if aoi_geojson:
            features = []
            if isinstance(aoi_geojson, dict) and aoi_geojson.get("type") == "FeatureCollection":
                features = aoi_geojson.get("features", [])
            elif isinstance(aoi_geojson, list):
                features = aoi_geojson
            
            for feature in features:
                props = feature.get("properties", {})
                source = props.get("source", "")
                
                # Only process parcels (not drawn polygons)
                if source == "parcel":
                    county = props.get("county", "").strip()
                    state_code = _normalize_state_display_name(
                        props.get("state_code", "").strip() or props.get("state", "").strip()
                    )
                    
                    # Normalize county name (remove "County" suffix if present)
                    if county:
                        county = county.replace(" County", "").replace(" county", "").strip()
                    
                    if county and state_code:
                        # Use tuple for set to ensure uniqueness
                        pair_key = (county.lower(), state_code.lower())
                        if pair_key not in county_state_pairs:
                            county_state_pairs.add(pair_key)
                            counties.append({
                                "county": county,
                                "state_code": state_code
                            })
        
        # Also check aoiFeatures (legacy format)
        aoi_features = project_data.get("aoiFeatures", [])
        for feature in aoi_features:
            props = feature.get("properties", {})
            source = props.get("source", "")
            
            if source == "parcel":
                county = props.get("county", "").strip()
                state_code = _normalize_state_display_name(
                    props.get("state_code", "").strip() or props.get("state", "").strip()
                )
                
                if county:
                    county = county.replace(" County", "").replace(" county", "").strip()
                
                if county and state_code:
                    pair_key = (county.lower(), state_code.lower())
                    if pair_key not in county_state_pairs:
                        county_state_pairs.add(pair_key)
                        counties.append({
                            "county": county,
                            "state_code": state_code
                        })
        
        logger.info(f"Extracted {len(counties)} unique counties from parcels: {counties}")
        return counties
        
    except Exception as e:
        logger.error(f"Error extracting counties from parcels: {e}")
        return []

def _get_all_counties_from_project(
    project_data: Dict[str, Any],
    boundary_table: Optional[str] = None,
    country_code: str = "US",
) -> List[Dict[str, str]]:
    """Get all unique counties from both parcels and drawn polygons/AOI.
    
    This function combines:
    1. Counties from parcel properties (for manually selected parcels)
    2. Counties detected via PostGIS intersection (for drawn polygons and parcels that span boundaries)
    
    Returns a list of dictionaries with 'county' and 'state_code' keys.
    """
    all_counties = []
    county_state_pairs = set()
    
    # First, get counties from parcels (from their properties)
    parcel_counties = _extract_unique_counties_from_parcels(project_data)
    logger.info(f"Found {len(parcel_counties)} counties from parcel properties: {parcel_counties}")
    for county_data in parcel_counties:
        normalized_state = _normalize_state_display_name(county_data.get("state_code", ""))
        if not normalized_state:
            continue
        county_data["state_code"] = normalized_state
        pair_key = (county_data["county"].lower(), normalized_state.lower())
        if pair_key not in county_state_pairs:
            county_state_pairs.add(pair_key)
            all_counties.append(county_data)
    
    # Then, get counties from geometry intersection (handles drawn polygons and parcels that span boundaries)
    # This is important for parcels that cross county boundaries - their properties might only have one county
    aoi_geojson = project_data.get("aoiGeoJSON")
    aoi_features = project_data.get("aoiFeatures", [])  # Also check legacy format
    
    # Collect all features from both formats
    all_features = []
    
    if aoi_geojson:
        if isinstance(aoi_geojson, dict) and aoi_geojson.get("type") == "FeatureCollection":
            all_features.extend(aoi_geojson.get("features", []))
        elif isinstance(aoi_geojson, list):
            all_features.extend(aoi_geojson)
        elif isinstance(aoi_geojson, dict) and aoi_geojson.get("type") in ["Polygon", "MultiPolygon"]:
            # Single geometry, wrap as feature
            all_features.append({"type": "Feature", "geometry": aoi_geojson})
    
    # Also check legacy aoiFeatures format
    if aoi_features:
        for feature in aoi_features:
            if isinstance(feature, dict):
                # Handle serialized geometry
                geom = feature.get("geometry")
                if isinstance(geom, str):
                    try:
                        geom = json.loads(geom)
                    except:
                        continue
                if geom:
                    all_features.append({
                        "type": "Feature",
                        "geometry": geom,
                        "properties": feature.get("properties", {})
                    })
            elif isinstance(feature, dict) and "geometry" in feature:
                all_features.append(feature)
    
    if all_features:
        logger.info(f"Processing {len(all_features)} features for geometry-based county detection")
        # Create a FeatureCollection from all features (parcels + drawn polygons)
        geometry_collection = {
            "type": "FeatureCollection",
            "features": all_features
        }
        
        geometry_counties = _extract_counties_from_geojson_geometry(
            geometry_collection,
            boundary_table=boundary_table,
            country_code=country_code,
        )
        logger.info(f"Found {len(geometry_counties)} counties from geometry intersection: {geometry_counties}")
        for county_data in geometry_counties:
            normalized_state = _normalize_state_display_name(county_data.get("state_code", ""))
            if not normalized_state:
                continue
            county_data["state_code"] = normalized_state
            pair_key = (county_data["county"].lower(), normalized_state.lower())
            if pair_key not in county_state_pairs:
                county_state_pairs.add(pair_key)
                all_counties.append(county_data)
    
    logger.info(f"Total unique counties found: {len(all_counties)} - {all_counties}")
    return all_counties

def _get_project_centroid(project_data):
    """Return (lat, lng) for project center using stored coordinates or AOI centroid.

    Falls back to AOI centroid when `projectCoordinates` is not available.
    """
    try:
        project_coordinates = project_data.get("projectCoordinates")
        if project_coordinates and isinstance(project_coordinates, (list, tuple)) and len(project_coordinates) == 2:
            lat = float(project_coordinates[0])
            lng = float(project_coordinates[1])
            return lat, lng

        # Fallback – compute from AOI features
        aoi_features = project_data.get("aoiFeatures", [])
        if not aoi_features:
            return None

        deserialized = []
        for feature in aoi_features:
            geom = feature.get("geometry")
            if isinstance(geom, str):
                try:
                    geom = json.loads(geom)
                except Exception:
                    continue
            if geom:
                try:
                    deserialized.append(shape(geom))
                except Exception:
                    continue

        if not deserialized:
            return None

        center = unary_union(deserialized).centroid
        return center.y, center.x
    except Exception:
        return None

def _lookup_municipality_label(
    lat: float,
    lng: float,
    places_table: Optional[str] = None,
    country_code: str = "US",
) -> Optional[str]:
    """Lookup City/Township/Borough/CDP label at the given point from places table.

    Returns the `namelsad` value when available, otherwise `name`. Returns None
    if table is missing or no intersecting feature is found.
    """
    try:
        from app.services.section_data_source_resolver import (
            assert_safe_qualified_table,
            section_data_source_resolver,
        )

        if not places_table:
            places_table = section_data_source_resolver.get_table_sync(
                country_code, "county_sentiment_analysis", "places", required=False
            )
        if not places_table:
            return None
        safe_places = assert_safe_qualified_table(places_table)
        db = next(get_db())
        query = text(
            f"""
            SELECT namelsad, name
            FROM {safe_places}
            WHERE ST_Contains(geom, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326))
            ORDER BY ST_Area(ST_Transform(geom, 3857)) DESC
            LIMIT 1
            """
        )
        res = db.execute(query, {"lat": lat, "lng": lng}).fetchone()
        if not res:
            return None
        namelsad, name = res[0], res[1]
        label = (namelsad or name or "").strip()
        return label or None
    except Exception:
        return None
    finally:
        try:
            db.close()
        except Exception:
            pass

@retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=4, max=10))
@log_performance("sonar_api_query")
async def query_sonar(query: str) -> str:
    """Query Sonar API with retry logic and performance logging"""
    API_KEY = os.getenv("PERPLEXITY_API_KEY")
    if not API_KEY:
        logger.error("PERPLEXITY_API_KEY not configured")
        raise HTTPException(status_code=500, detail="PERPLEXITY_API_KEY not configured")
    
    client = OpenAI(api_key=API_KEY, base_url="https://api.perplexity.ai")
    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert solar energy market analyst specializing in local regulatory climate assessment for solar developers.\n\n"
                "MISSION: Provide comprehensive, actionable intelligence on solar development sentiment and regulatory climate for specific U.S. counties.\n\n"
                "SEARCH STRATEGY:\n"
                "1. **Primary Sources (Priority Order):**\n"
                "   - County commission meeting minutes, votes, and official records on solar projects\n"
                "   - Planning and zoning board decisions, ordinances, and policy changes\n"
                "   - County government websites with solar permitting processes and requirements\n"
                "   - Public hearing transcripts and community input records\n"
                "   - State-level solar policies affecting the specific county\n"
                "   - Utility company announcements and interconnection policies\n\n"
                "2. **Secondary Sources:**\n"
                "   - Local/regional newspapers with solar project coverage\n"
                "   - Business journals covering solar development economics\n"
                "   - Environmental impact statements and studies\n"
                "   - Community group statements and opposition/support campaigns\n"
                "   - Economic development announcements and tax incentive programs\n\n"
                "3. **Time-Based Analysis:**\n"
                "   - **Recent (0-3 months):** Current regulatory climate and immediate sentiment\n"
                "   - **Recent Past (3-6 months):** Policy evolution and community response patterns\n"
                "   - **Historical (6 months-3 years):** Long-term trends and regulatory stability\n\n"
                "ANALYSIS REQUIREMENTS:\n"
                "4. **Sentiment Assessment Criteria:**\n"
                "   - **Regulatory Ease:** Permitting speed, fee structures, setback requirements\n"
                "   - **Community Support:** Public opinion, opposition levels, stakeholder engagement\n"
                "   - **Economic Factors:** Tax benefits, job creation, property value impacts\n"
                "   - **Environmental Considerations:** Land use conflicts, wildlife concerns, visual impact\n"
                "   - **Infrastructure Readiness:** Grid capacity, interconnection processes, utility cooperation\n\n"
                "5. **Developer Risk Indicators:**\n"
                "   - Approval/rejection rates for solar projects\n"
                "   - Average permitting timeline and complexity\n"
                "   - Community opposition patterns and intensity\n"
                "   - Policy stability vs. frequent changes\n"
                "   - Economic incentives and tax structures\n\n"
                "OUTPUT FORMAT:\n"
                "6. Your output **must** be a single JSON object in this exact format:\n\n"
                "{\n"
                "  \"overall_sentiment\": \"Positive|Neutral|Negative\",\n"
                "  \"3_months\": [\n"
                "     {\"Consolidated_summary\": \"...\"},\n"
                "     {\"article name\": \"...\", \"date\": \"...\", \"reference\": \"https://...\"},\n"
                "     ...\n"
                "  ],\n"
                "  \"6_months\": [\n"
                "     {\"Consolidated_summary\": \"...\"},\n"
                "     {\"article name\": \"...\", \"date\": \"...\", \"reference\": \"https://...\"},\n"
                "     ...\n"
                "  ],\n"
                "  \"3_years\": [\n"
                "     {\"Consolidated_summary\": \"...\"},\n"
                "     {\"article name\": \"...\", \"date\": \"...\", \"reference\": \"https://...\"},\n"
                "     ...\n"
                "  ]\n"
                "}\n\n"
                 "7. **Quality Standards:**\n"
                "   - Each consolidated summary: 200-250 words with specific risk assessment\n"
                "   - Minimum 5 unique articles per time period; TARGET 8 when available\n"
                "   - Diversify sources across government records, local/regional news, utilities, and community organizations\n"
                "   - No article duplication across time periods\n"
                "   - Include sentiment scores for individual articles\n"
                "   - Determine an overall county \"overall_sentiment\" using recent events and policy/regulatory changes (weight the last 3 months highest)\n"
                "   - Focus on actionable intelligence for developers\n\n"
                "8. **JSON Requirements:**\n"
                "   - Valid JSON only - no markdown, no code blocks\n"
                "   - All keys and string values in double quotes\n"
                "   - Proper escaping of quotes within strings\n"
                "   - No trailing commas\n\n"
                "9. **Data Integrity:**\n"
                "   - Verify no articles appear in multiple time categories\n"
                "   - Sort articles by date (newest first)\n"
                "   - Ensure unique content across time periods\n"
                "   - If insufficient data (<5 articles per period), clearly state limitations\n\n"
                "10. **Date Formatting:** Use ISO-8601 (YYYY-MM-DD) for the 'date' field when possible. If only month/year are known, use the first day of the month.\n\n"
                "10. **Developer-Focused Insights:**\n"
                "    - Highlight specific regulatory barriers or facilitators\n"
                "    - Identify key stakeholders and decision-makers\n"
                "    - Assess timeline risks and approval probabilities\n"
                "    - Provide actionable recommendations for engagement\n\n"
                "11. **Risk Assessment Framework:**\n"
                "    - **Low Risk:** Supportive policies, minimal opposition, streamlined permitting\n"
                "    - **Moderate Risk:** Mixed sentiment, some regulatory hurdles, manageable opposition\n"
                "    - **High Risk:** Strong opposition, restrictive policies, lengthy approval processes\n"
                "    - **Unknown Risk:** Insufficient data for reliable assessment"
            )
        },
        {"role": "user", "content": query},
    ]
    
    try:
        logger.info(f"Querying Sonar API for: {query[:100]}...")
        response = client.chat.completions.create(
            model="sonar-pro",
            messages=messages,
            temperature=0.5,
            timeout=90,  # Allow more time for broader retrieval
            max_tokens=6000  # Allow longer responses with more references
        )
        logger.info("Sonar API query completed successfully")
        
        content = response.choices[0].message.content
        if not content:
            logger.error("Received empty content from Sonar API")
            raise HTTPException(status_code=503, detail="Empty response from external API")
        
        # Check if response was truncated
        if hasattr(response.choices[0], 'finish_reason') and response.choices[0].finish_reason == 'length':
            logger.warning("Response may have been truncated due to length limits")
        
        return content.strip()
    except Exception as e:
        logger.error(f"Error querying Sonar API: {e}")
        raise HTTPException(status_code=503, detail="External API service unavailable")

@log_performance("json_parsing")
def parse_json(raw_response: str) -> Dict[str, Any]:
    """Parse JSON response with improved error handling and performance logging"""
    try:
        # Try direct JSON parsing first
        return json.loads(raw_response)
    except json.JSONDecodeError as e:
        logger.error(f"Direct JSON parsing failed: {e}")
        
        try:
            # Clean the response - remove markdown code blocks if present
            cleaned_response = raw_response.strip()
            if cleaned_response.startswith('```json'):
                cleaned_response = cleaned_response[7:]  # Remove ```json
            if cleaned_response.startswith('```'):
                cleaned_response = cleaned_response[3:]  # Remove ```
            if cleaned_response.endswith('```'):
                cleaned_response = cleaned_response[:-3]  # Remove trailing ```
            
            # Try parsing cleaned response
            return json.loads(cleaned_response.strip())
            
        except json.JSONDecodeError:
            try:
                # Try to extract JSON using improved regex patterns
                # Look for the outermost JSON object with balanced braces
                json_patterns = [
                    r'\{(?:[^{}]|{[^{}]*})*\}',  # Simple nested object pattern
                    r'\{.*?"3_months".*?\}',     # Pattern specific to our expected format
                    r'\{.*?\}',                  # Fallback pattern
                ]
                
                for pattern in json_patterns:
                    json_match = re.search(pattern, raw_response, re.DOTALL)
                    if json_match:
                        json_str = json_match.group(0)
                        try:
                            return json.loads(json_str)
                        except json.JSONDecodeError:
                            continue
                            
            except (AttributeError, Exception) as e:
                logger.error(f"JSON extraction failed: {e}")
        
        # Enhanced error logging - show more of the response for debugging
        logger.error(f"Failed to parse JSON from response. Response length: {len(raw_response)}")
        logger.error(f"Response start (first 1000 chars): {raw_response[:1000]}")
        if len(raw_response) > 1000:
            logger.error(f"Response end (last 500 chars): ...{raw_response[-500:]}")
        
        # Try to find if there's any JSON-like structure
        if '{' in raw_response and '}' in raw_response:
            start_idx = raw_response.find('{')
            end_idx = raw_response.rfind('}') + 1
            potential_json = raw_response[start_idx:end_idx]
            logger.error(f"Potential JSON content: {potential_json[:500]}...")
        
        return {}
    
    logger.error("No valid JSON found in response")
    return {}

# Removed secondary LLM re-classification call to avoid disrupting the single-call structure

@log_performance("text_formatting")
def format_section(name: str, articles: list) -> tuple[str, str]:
    """Format section with performance logging and robust error handling"""
    output = f"\n{name.replace('_', ' ').capitalize()}\n\n"
    
    # Ensure articles is a list and not empty
    if not articles or not isinstance(articles, list):
        logger.warning(f"Invalid or empty articles list for section {name}")
        return output + "No data available for this time period.\n", ""
    
    # Get summary from first article, handle various key formats
    summary = ""
    if len(articles) > 0 and isinstance(articles[0], dict):
        summary = articles[0].get("Consolidated_summary", 
                                articles[0].get("consolidated_summary", 
                                              articles[0].get("summary", "")))
    
    if not summary:
        logger.warning(f"No summary found in first article for section {name}")
        summary = "Summary not available."
    
    output += f"Summary:\n{summary}\n"
    
    # Process references with better error handling
    reference_count = 0
    for i, ref in enumerate(articles[1:], 1):
        if not isinstance(ref, dict):
            logger.warning(f"Skipping non-dict reference in section {name}, item {i}")
            continue
            
        # Handle various key formats for article names and URLs
        article = (ref.get("article name") or 
                  ref.get("article_name") or 
                  ref.get("title") or 
                  ref.get("name") or 
                  "Unnamed Article")
        
        url = (ref.get("reference") or 
               ref.get("url") or 
               ref.get("link") or 
               "No URL")
        
        date = (ref.get("date") or 
                ref.get("publish_date") or 
                ref.get("published") or 
                "No Date")
        
        reference_count += 1
        # Defer writing references until we've counted at least one
        
    # Only render the References section if we actually have references
    if reference_count > 0:
        output += "\nReferences:\n"
        for ref in articles[1:]:
            if not isinstance(ref, dict):
                continue
            article = (ref.get("article name") or 
                      ref.get("article_name") or 
                      ref.get("title") or 
                      ref.get("name") or 
                      "Unnamed Article")
            url = (ref.get("reference") or 
                   ref.get("url") or 
                   ref.get("link") or 
                   "No URL")
            date = (ref.get("date") or 
                    ref.get("publish_date") or 
                    ref.get("published") or 
                    "No Date")
            output += f"- Article Name: {article}\n  URL: {url}\n  Date: {date}\n"
    else:
        output += "\n"
        
    logger.info(f"Formatted section {name} with {reference_count} references")
    return output, summary

def generate_cache_key(county: str, state_code: str, project_type: str = "solar", municipality: Optional[str] = None) -> str:
    """Generate a consistent cache key for sentiment data (versioned for logic updates)"""
    CACHE_VERSION = "v4"  # bump to invalidate older cached results after logic changes
    muni_part = f"_{municipality}" if municipality else ""
    module_part = project_type or "solar"
    return f"sentiment_{CACHE_VERSION}_{module_part}_{county}_{state_code}{muni_part}".lower().replace(" ", "_")

def _normalize_url(url: str) -> str:
    if not url or not isinstance(url, str):
        return ""
    normalized = url.strip().lower()
    # Drop tracking query params
    if '?' in normalized:
        base, query = normalized.split('?', 1)
        # keep only non-tracking params
        kept_params = []
        for part in query.split('&'):
            if not part:
                continue
            key = part.split('=', 1)[0]
            if key.startswith('utm_') or key in {'ref', 'fbclid', 'gclid'}:
                continue
            kept_params.append(part)
        normalized = base + ('?' + '&'.join(kept_params) if kept_params else '')
    if normalized.endswith('/'):
        normalized = normalized[:-1]
    return normalized

def _normalize_title(title: str) -> str:
    if not title or not isinstance(title, str):
        return ""
    t = title.strip().lower()
    # Drop content in parentheses and after common separators
    t = re.sub(r"\(.*?\)", " ", t)
    for sep in [" | ", " - ", " — ", " – "]:
        if sep in t:
            t = t.split(sep, 1)[0]
    # Remove non-alphanumeric, collapse whitespace
    t = re.sub(r"[^a-z0-9\s]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t

def _domain_from_url(url: str) -> str:
    try:
        netloc = urlparse(url).netloc.lower()
        if netloc.startswith("www."):
            netloc = netloc[4:]
        return netloc
    except Exception:
        return ""

async def classify_sentiment_with_llm(summary_text: str) -> str:
    """Ask the LLM to classify sentiment for a bucket summary. Returns one of
    Positive | Neutral | Negative. Falls back to Neutral on failure.
    """
    try:
        prompt = (
            "You are assessing the local development climate for utility-scale solar. "
            "Classify the following summary strictly as one of: Positive, Neutral, or Negative. "
            "Consider policy decisions, moratoriums/bans, organized opposition, and permitting ease.\n\n"
            f"SUMMARY:\n{summary_text}\n\nReturn only one word: Positive, Neutral, or Negative."
        )
        result = await query_sonar(prompt)
        if not isinstance(result, str):
            return "Neutral"
        r = result.strip().strip('`').split()[0].strip().title()
        if r.startswith("Pos"):
            return "Positive"
        if r.startswith("Neg"):
            return "Negative"
        return "Neutral"
    except Exception:
        return "Neutral"

def _parse_article_date(date_str: str) -> Optional[datetime]:
    if not date_str or not isinstance(date_str, str):
        return None
    s = date_str.strip()
    # Try dateutil first
    if date_parser is not None:
        try:
            dt = date_parser.parse(s, fuzzy=True)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            else:
                dt = dt.astimezone(timezone.utc)
            return dt
        except Exception:
            pass
    # Common explicit formats
    for fmt in ("%Y-%m-%d", "%b %d, %Y", "%B %d, %Y", "%Y/%m/%d", "%m/%d/%Y", "%d %b %Y", "%d %B %Y"):
        try:
            dt = datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
            return dt
        except Exception:
            continue
    # Fallback: year-month
    for fmt in ("%Y-%m", "%b %Y", "%B %Y"):
        try:
            dt = datetime.strptime(s, fmt)
            dt = dt.replace(day=1, tzinfo=timezone.utc)
            return dt
        except Exception:
            continue
    return None

def _bucket_for_date(dt: Optional[datetime], now: Optional[datetime] = None) -> Optional[str]:
    if dt is None:
        return None
    if now is None:
        now = datetime.now(timezone.utc)
    three_months_ago = now - timedelta(days=90)
    six_months_ago = now - timedelta(days=180)
    three_years_ago = now - timedelta(days=365*3)

    if dt >= three_months_ago:
        return "3_months"
    if six_months_ago <= dt < three_months_ago:
        return "6_months"
    if three_years_ago <= dt < six_months_ago:
        return "3_years"
    # Older than 3 years → exclude from our windows
    return None

def _clean_and_dedupe_response(parsed_json: Dict[str, Any]) -> Dict[str, Any]:
    """Ensure articles are unique and placed in the correct time bucket by date.

    Keeps the first element of each list as the consolidated summary object (if present).
    Articles without a parseable date stay in their original bucket unless already present elsewhere.
    """
    expected_sections = ["3_months", "6_months", "3_years"]
    cleaned: Dict[str, list] = {}
    summaries: Dict[str, dict] = {}
    for sec in expected_sections:
        items = parsed_json.get(sec, []) or []
        if len(items) > 0 and isinstance(items[0], dict) and any(k in items[0] for k in ("Consolidated_summary", "consolidated_summary", "summary")):
            summaries[sec] = items[0]
            rest = items[1:]
        else:
            summaries[sec] = {"Consolidated_summary": ""}
            rest = items
        cleaned[sec] = []

    seen_keys: set[str] = set()
    now = datetime.now(timezone.utc)

    # Process in order: newest to oldest buckets, so newer periods keep precedence
    for current_sec in ["3_months", "6_months", "3_years"]:
        items = parsed_json.get(current_sec, []) or []
        # Skip possible summary at index 0
        for ref in (items[1:] if (len(items) > 0 and isinstance(items[0], dict)) else items):
            if not isinstance(ref, dict):
                continue
            url = str(ref.get("reference") or ref.get("url") or ref.get("link") or "").strip()
            name_raw = str(ref.get("article name") or ref.get("article_name") or ref.get("title") or ref.get("name") or "").strip()
            normalized_url = _normalize_url(url)
            title_key = _normalize_title(name_raw)
            domain = _domain_from_url(url)
            # Build a set of candidate keys to aggressively collapse near-duplicates
            candidate_keys = [k for k in [
                normalized_url,
                f"{domain}:{title_key}" if domain and title_key else "",
                title_key,
            ] if k]
            # Use the first candidate as the primary key, but treat any candidate as a seen duplicate
            key = candidate_keys[0] if candidate_keys else ""
            if not key:
                # Nothing to uniquely identify, skip duplicates by name-less and url-less
                continue
            if key in seen_keys or any(k in seen_keys for k in candidate_keys):
                # Already included in another bucket
                continue

            # Determine correct bucket based on date
            dt = _parse_article_date(str(ref.get("date") or ref.get("publish_date") or ref.get("published") or ""))
            bucket = _bucket_for_date(dt, now)

            if bucket is None:
                # Keep in original section if within our 3y window cannot be determined
                target = current_sec
            else:
                target = bucket

            if target not in cleaned:
                cleaned[target] = []
            cleaned[target].append(ref)
            # Mark all candidates as seen to suppress close duplicates within and across buckets
            seen_keys.add(key)
            for k in candidate_keys:
                seen_keys.add(k)

    # Sort each bucket newest→oldest using parsed date when available
    def sort_key(ref: dict):
        dt = _parse_article_date(str(ref.get("date") or ""))
        return dt or datetime.fromtimestamp(0, tz=timezone.utc)

    for sec in expected_sections:
        cleaned[sec] = sorted(cleaned[sec], key=sort_key, reverse=True)

    # Reattach summaries at the beginning of each list
    result: Dict[str, Any] = {}
    for sec in expected_sections:
        if cleaned[sec] or summaries[sec].get("Consolidated_summary"):
            result[sec] = [summaries[sec]] + cleaned[sec]
        else:
            result[sec] = []
    return result

def _normalize_county_name(county: str) -> str:
   
    raw = (county or "").lower().strip()
    if not raw:
        return ""

    # Drop explicit county suffix if present.
    raw = re.sub(r"\bcounty\b", "", raw).strip()

    # Normalize common separators first.
    raw = raw.replace("_", " ").replace("-", " ").replace(".", " ")

    # Preserve possessive suffix as its own token: anne's -> anne s
    raw = re.sub(r"'s\b", " s", raw)
    raw = raw.replace("'", " ")

    # Keep only alnum separators, collapse whitespace, then underscore-join.
    raw = re.sub(r"[^a-z0-9\s]+", " ", raw)
    tokens = [t for t in raw.split() if t]
    return "_".join(tokens)

def _normalize_state_display_name(state_value: str) -> str:
    """Normalize state to consistent title-cased full name for display/dedup."""
    state_code_to_name = {
        "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
        "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
        "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
        "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
        "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
        "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
        "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
        "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
        "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
        "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
        "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
        "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
        "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia"
    }
    normalized = (state_value or "").strip()
    if not normalized:
        return ""

    as_code = normalized.upper()
    if as_code in state_code_to_name:
        return state_code_to_name[as_code]

    canonical = normalized.replace("_", " ").replace("-", " ")
    canonical = " ".join(part for part in canonical.split() if part)
    return canonical.title()

def _normalize_state_name(state_code: str) -> str:
    """Convert state code to normalized state name to match database format (lowercase, underscores)"""
    # Mapping of state codes to full state names
    state_code_to_name = {
        "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
        "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
        "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
        "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
        "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
        "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
        "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
        "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
        "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
        "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
        "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
        "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
        "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia"
    }
    
    # Normalize input to uppercase for lookup
    normalized_code = state_code.upper().strip()
    
    # Try to get full state name from code
    state_name = state_code_to_name.get(normalized_code)
    
    if state_name:
        # Convert to database format: lowercase with underscores
        return state_name.lower().replace(" ", "_")
    else:
        # If not found, assume it's already a state name and normalize it
        return state_code.lower().replace(" ", "_").strip()

def _normalize_project_type(project_type: Optional[str]) -> str:
    """Normalize project type into one of: solar, bess, datacenter."""
    value = (project_type or "solar").strip().lower()
    if value in ("bess", "battery", "battery_storage", "storage"):
        return "bess"
        #Added data centre updated aliases
    if value in ("datacenter", "data_center", "data-center", "data-centre", "data_centers", "data-centers"):
        return "datacenter"
    return "solar"

def _get_csa_field_mapping(project_type: str) -> Dict[str, str]:
    """Return CSA table columns for the selected module."""
    module = _normalize_project_type(project_type)
    if module == "bess":
        return {
            "articles_3m": "bess_articles_3m",
            "summary_3m": "bess_summary_3m",
            "articles_6m": "bess_articles_6m",
            "summary_6m": "bess_summary_6m",
            "articles_3y": "bess_articles_3y",
            "summary_3y": "bess_summary_3y",
            "sentiment": "bess_overall_sentiment",
            "noticee": "noticee_bess",
            "module": "BESS",
        }
    if module == "datacenter":
        return {
            "articles_3m": "datcenter_articles_3m",
            "summary_3m": "dc_summary_3m",
            "articles_6m": "datcenter_articles_6m",
            "summary_6m": "dc_summary_6m",
            "articles_3y": "datcenter_articles_3y",
            "summary_3y": "dc_summary_3y",
            "sentiment": "dc_overall_sentiment",
            "noticee": "noticee_dc",
            "module": "Data Center",
        }
    return {
        "articles_3m": "solar_articles_3m",
        "summary_3m": "solar_summary_3m",
        "articles_6m": "solar_articles_6m",
        "summary_6m": "solar_summary_6m",
        "articles_3y": "solar_articles_3y",
        "summary_3y": "solar_summary_3y",
        "sentiment": "solar_overall_sentiment",
        "noticee": "noticee_solar",
        "module": "Solar",
    }

async def get_sentiment_from_db(
    county: str,
    state_code: str,
    project_type: str = "solar",
    country_code: str = "US",
) -> Optional[Dict[str, Any]]:
    """Query CSA table from PostgreSQL database using module-specific fields."""
    all_modules_data = await get_sentiment_all_modules_from_db(
        county, state_code, country_code=country_code
    )
    if not all_modules_data:
        return None
    module_key = _normalize_project_type(project_type)
    return all_modules_data.get(module_key)


async def get_sentiment_all_modules_from_db(
    county: str,
    state_code: str,
    country_code: str = "US",
) -> Optional[Dict[str, Dict[str, Any]]]:
    """Single DB query per county+state, then split into solar/bess/datacenter payloads."""
    try:
        from app.services.section_data_source_resolver import section_data_source_resolver

        db = next(get_db())
        try:
            # Normalize names to match table format
            normalized_county = _normalize_county_name(county)
            normalized_state = _normalize_state_name(state_code)
            csa_table = section_data_source_resolver.get_table_sync(
                country_code, "county_sentiment_analysis", "csa"
            )

            logger.info(
                "[CountySentiment][SingleDBQuery] Querying csa once for all modules by county+state - "
                f"Input: county='{county}', state_code='{state_code}' -> "
                f"Normalized: county='{normalized_county}', state='{normalized_state}'"
            )

            solar_map = _get_csa_field_mapping("solar")
            bess_map = _get_csa_field_mapping("bess")
            dc_map = _get_csa_field_mapping("datacenter")

            query = text(f"""
                SELECT 
                    state_name,
                    county_name,
                    "{solar_map['sentiment']}" AS solar_sentiment,
                    "{solar_map['summary_3m']}" AS solar_summ_3m,
                    "{solar_map['summary_6m']}" AS solar_summ_6m,
                    "{solar_map['summary_3y']}" AS solar_summ_3y,
                    "{solar_map['noticee']}" AS solar_noticee,
                    "{solar_map['articles_3m']}" AS solar_url_3m,
                    "{solar_map['articles_6m']}" AS solar_url_6m,
                    "{solar_map['articles_3y']}" AS solar_url_3y,
                    "{bess_map['sentiment']}" AS bess_sentiment,
                    "{bess_map['summary_3m']}" AS bess_summ_3m,
                    "{bess_map['summary_6m']}" AS bess_summ_6m,
                    "{bess_map['summary_3y']}" AS bess_summ_3y,
                    "{bess_map['noticee']}" AS bess_noticee,
                    "{bess_map['articles_3m']}" AS bess_url_3m,
                    "{bess_map['articles_6m']}" AS bess_url_6m,
                    "{bess_map['articles_3y']}" AS bess_url_3y,
                    "{dc_map['sentiment']}" AS datacenter_sentiment,
                    "{dc_map['summary_3m']}" AS datacenter_summ_3m,
                    "{dc_map['summary_6m']}" AS datacenter_summ_6m,
                    "{dc_map['summary_3y']}" AS datacenter_summ_3y,
                    "{dc_map['noticee']}" AS datacenter_noticee,
                    "{dc_map['articles_3m']}" AS datacenter_url_3m,
                    "{dc_map['articles_6m']}" AS datacenter_url_6m,
                    "{dc_map['articles_3y']}" AS datacenter_url_3y
                FROM {csa_table}
                WHERE LOWER(county_name) = :county_name
                AND LOWER(state_name) = :state_name
                LIMIT 1;
            """)
            
            result = db.execute(query, {
                "county_name": normalized_county,
                "state_name": normalized_state
            })
            row = result.fetchone()
            
            if not row:
                logger.info(
                    f"[CountySentiment][SingleDBQuery] No sentiment data found for county+state: "
                    f"{county} County, {state_code}"
                )
                return None

            row_data = dict(row._mapping) if hasattr(row, "_mapping") else {}
            db_state = row_data.get("state_name")
            db_county = row_data.get("county_name")

            def _module_payload(prefix: str) -> Dict[str, Any]:
                return {
                    "state_name": db_state,
                    "county_name": db_county,
                    "sentiment": row_data.get(f"{prefix}_sentiment"),
                    "summ_3m": row_data.get(f"{prefix}_summ_3m"),
                    "summ_6m": row_data.get(f"{prefix}_summ_6m"),
                    "summ_3y": row_data.get(f"{prefix}_summ_3y"),
                    "noticee": row_data.get(f"{prefix}_noticee"),
                    "url_3m": row_data.get(f"{prefix}_url_3m"),
                    "url_6m": row_data.get(f"{prefix}_url_6m"),
                    "url_3y": row_data.get(f"{prefix}_url_3y"),
                }

            all_data = {
                "solar": _module_payload("solar"),
                "bess": _module_payload("bess"),
                "datacenter": _module_payload("datacenter"),
            }

            logger.info(
                f"[CountySentiment][SingleDBQuery] Retrieved csa row once for county+state "
                f"{county} County, {state_code}; split into modules in Python"
            )
            return all_data
        finally:
            db.close()
    except Exception as e:
        logger.error(f"Error querying csa table with single-query path: {e}")
        return None

def _format_urls_for_references(urls_jsonb: Any) -> List[Dict[str, str]]:
    """Convert JSONB URL data to list of reference dictionaries"""
    if not urls_jsonb:
        return []
    
    # Handle string representation of empty array
    if isinstance(urls_jsonb, str):
        try:
            urls_jsonb = json.loads(urls_jsonb)
        except:
            return []
    
    # Handle array format
    if isinstance(urls_jsonb, list):
        references = []
        for item in urls_jsonb:
            if isinstance(item, dict):
                ref = {
                    "name": item.get("name") or item.get("article name") or "Unnamed Article",
                    "url": item.get("url") or item.get("reference") or item.get("link") or "",
                    "date": item.get("date") or item.get("publish_date") or item.get("published") or "No Date"
                }
                if ref["url"]:  # Only add if URL exists
                    references.append(ref)
        return references
    
    return []

def _format_sentiment_analysis_from_db(db_data: Dict[str, Any]) -> str:
    """Format database sentiment data into the expected sentiment_analysis string format"""
    def _coerce_summary_text(raw_summary: Any) -> str:
        """Ensure each section has a parser-friendly Summary block."""
        if not raw_summary:
            return ""
        text_value = str(raw_summary).strip()
        if not text_value:
            return ""
        # Frontend parser expects a line beginning with "Summary".
        if re.match(r"^summary\s*:", text_value, flags=re.IGNORECASE):
            return text_value
        return f"Summary:\n{text_value}"

    formatted_output = ""

    # Format 3 months section
    if db_data.get("summ_3m"):
        formatted_output += "\n3 months\n\n"
        summ_3m = _coerce_summary_text(db_data.get("summ_3m"))
        formatted_output += f"{summ_3m}\n"
        
        # Add references if available
        url_3m_refs = _format_urls_for_references(db_data.get("url_3m"))
        if url_3m_refs:
            formatted_output += "\nReferences:\n"
            for ref in url_3m_refs:
                formatted_output += f"- Article Name: {ref['name']}\n"
                formatted_output += f"  URL: {ref['url']}\n"
                formatted_output += f"  Date: {ref['date']}\n"
    
    # Format 6 months section
    if db_data.get("summ_6m"):
        formatted_output += "\n6 months\n\n"
        summ_6m = _coerce_summary_text(db_data.get("summ_6m"))
        formatted_output += f"{summ_6m}\n"
        
        # Add references if available
        url_6m_refs = _format_urls_for_references(db_data.get("url_6m"))
        if url_6m_refs:
            formatted_output += "\nReferences:\n"
            for ref in url_6m_refs:
                formatted_output += f"- Article Name: {ref['name']}\n"
                formatted_output += f"  URL: {ref['url']}\n"
                formatted_output += f"  Date: {ref['date']}\n"

    # Format 3 years section
    if db_data.get("summ_3y"):
        formatted_output += "\n3 years\n\n"
        summ_3y = _coerce_summary_text(db_data.get("summ_3y"))
        formatted_output += f"{summ_3y}\n"
        
        # Add references if available
        url_3y_refs = _format_urls_for_references(db_data.get("url_3y"))
        if url_3y_refs:
            formatted_output += "\nReferences:\n"
            for ref in url_3y_refs:
                formatted_output += f"- Article Name: {ref['name']}\n"
                formatted_output += f"  URL: {ref['url']}\n"
                formatted_output += f"  Date: {ref['date']}\n"
    
    # Add overall sentiment
    sentiment = db_data.get("sentiment", "Unknown")
    if sentiment and sentiment not in ["NaN", "Unknown", None]:
        # Clean up sentiment value - remove any NaN, newlines, and strip whitespace
        sentiment_clean = str(sentiment).strip()
        # Remove "NaN" if it appears in the sentiment value
        sentiment_clean = sentiment_clean.replace("NaN", "").strip()
        # Remove any newlines and extra whitespace
        sentiment_clean = " ".join(sentiment_clean.split())
        # Normalize "Limited Data" variations
        if sentiment_clean.lower().startswith("limit"):
            sentiment_clean = "Limited Data"
        # Only add if we have a valid sentiment after cleaning
        if sentiment_clean and sentiment_clean not in ["NaN", "Unknown", ""]:
            formatted_output += f"\nOverall Sentiment: {sentiment_clean}"
        else:
            formatted_output += "\nOverall Sentiment: Unknown"
    else:
        formatted_output += "\nOverall Sentiment: Unknown"
    
    # Add data quality notice if available
    if db_data.get("noticee"):
        noticee = db_data['noticee'].strip()
        if noticee:
            formatted_output += f"\n{noticee}"
    
    return formatted_output.strip()

async def get_sentiment_analysis(
    county: str,
    state_code: str,
    seed_urls: Optional[List[str]] = None,
    municipality: Optional[str] = None,
    project_type: str = "solar"
) -> Dict[str, Any]:
    """Get sentiment analysis data from PostgreSQL database only"""
    # Get data from PostgreSQL database
    normalized_project_type = _normalize_project_type(project_type)
    db_data = await get_sentiment_from_db(county, state_code, normalized_project_type)
    
    if not db_data:
        logger.warning(f"No sentiment data found in database for {county} County, {state_code}")
        raise HTTPException(
            status_code=404, 
            detail=f"Sentiment analysis data not available for {county} County, {state_code}. Please ensure the data exists in the csa table."
        )
    
    logger.info(f"Using sentiment data from database for {county} County, {state_code}")
    
    # Format the database data to match expected structure
    formatted_analysis = _format_sentiment_analysis_from_db(db_data)
    
    # Standard explanation
    explanation = (
        "EPSA aggregates local government records and reputable news sources, then asks an AI model to assign an overall county sentiment for the selected project module. "
        "When the model provides an explicit overall label, we trust it; otherwise we compute one from recent summaries."
    )

    return {
        "county": county,
        "state_code": state_code,
        "explanation": explanation,
        "sentiment_analysis": formatted_analysis,
        "module_used": normalized_project_type,
        "should_cache": True  # Database data is always cacheable
    }

@log_api_request("POST", "/api/v1/county-sentiment")
@log_performance("county_sentiment_analysis")
async def get_county_sentiment(request: CountySentimentRequest):
    """Get county sentiment analysis for all counties in the project.
    
    Supports multiple counties when parcels span county boundaries or when
    multiple parcels are in different counties.
    """
    start_time = time.time()
    
    try:
        project_id = request.project_id
        logger.info(f"Processing sentiment analysis for project: {project_id}")
        
        # Get project data from database with retry logic
        try:
            project_data = await DatabaseService.get_document("projects", project_id)
            if not project_data:
                logger.warning(f"Project {project_id} not found")
                raise HTTPException(status_code=404, detail=f"Project {project_id} not found.")
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Database error retrieving project {project_id}: {e}")
            raise HTTPException(status_code=500, detail="Database error")
        
        # Resolve project type/module and get all counties from the project (parcels + geometry intersection)
        from app.services.country_config_service import get_project_country_code
        from app.services.section_data_source_resolver import section_data_source_resolver

        project_type = _normalize_project_type(project_data.get("projectType"))
        logger.info(f"Resolved project type for sentiment lookup: {project_type}")

        country_code = get_project_country_code(project_data)
        boundary_table = await section_data_source_resolver.get_table(
            country_code, "county_sentiment_analysis", "boundary"
        )
        places_table = await section_data_source_resolver.get_table(
            country_code, "county_sentiment_analysis", "places", required=False
        )

        all_counties = _get_all_counties_from_project(
            project_data, boundary_table=boundary_table, country_code=country_code
        )
        
        # Fallback to projectLocation if no counties found from parcels/geometry
        if not all_counties:
            project_location = project_data.get("projectLocation", {})
            if project_location:
                try:
                    if isinstance(project_location, dict):
                        county = project_location.get("county", "").strip()
                        state_code = project_location.get("state_code", "").strip()
                        if county and state_code:
                            # Normalize county name
                            county = county.replace(" County", "").replace(" county", "").strip()
                            all_counties = [{
                                "county": county,
                                "state_code": _normalize_state_display_name(state_code)
                            }]
                    elif isinstance(project_location, str):
                        parts = str(project_location).split(",")
                        if len(parts) >= 3:
                            state_code = parts[2].strip()
                            county = parts[1].strip().replace(" County", "").replace(" county", "").strip()
                            if county and state_code:
                                all_counties = [{
                                    "county": county,
                                    "state_code": _normalize_state_display_name(state_code)
                                }]
                except Exception as e:
                    logger.warning(f"Error parsing projectLocation fallback: {e}")
        
        if not all_counties:
            logger.warning(f"No counties found for project {project_id}")
            raise HTTPException(
                status_code=400, 
                detail="Could not determine counties for this project. Please ensure parcels or AOI are defined."
            )
        
        logger.info(f"Found {len(all_counties)} county/counties for analysis: {all_counties}")
        
        # Determine municipality label once per project
        municipality_label: Optional[str] = None
        centroid = _get_project_centroid(project_data)
        if centroid:
            centroid_lat, centroid_lng = centroid
            municipality_label = _lookup_municipality_label(
                centroid_lat,
                centroid_lng,
                places_table=places_table,
                country_code=country_code,
            )
            if municipality_label:
                logger.info(f"Resolved municipality at centroid: {municipality_label}")

        # Always return all modules to support tabbed report UX
        modules = ["solar", "bess", "datacenter"]
        all_module_results: Dict[str, List[CountySentimentData]] = {m: [] for m in modules}

        use_cache = not bool(request.force_refresh or (request.seed_urls and len(request.seed_urls) > 0))
        max_cache_age_hours = 72  # refresh if older than 3 days

        explanation = (
            "EPSA aggregates local government records and reputable news sources, then asks an AI model to assign an overall county sentiment for the selected project module. "
            "When the model provides an explicit overall label, we trust it; otherwise we compute one from recent summaries."
        )

        for county_data in all_counties:
            county = county_data["county"]
            state_code = county_data["state_code"]

            try:
                cached_by_module: Dict[str, Dict[str, Any]] = {}
                missing_modules: List[str] = []

                for module_name in modules:
                    cache_key = generate_cache_key(county, state_code, module_name, municipality_label)
                    cached_data = cache_service.get(cache_key) if use_cache else None

                    if cached_data and isinstance(cached_data, dict):
                        cached_at_ts = cached_data.get("cached_at")
                        is_fresh = False
                        try:
                            if isinstance(cached_at_ts, (int, float)):
                                age_hours = (time.time() - float(cached_at_ts)) / 3600.0
                                is_fresh = age_hours <= max_cache_age_hours
                        except Exception:
                            is_fresh = False

                        if is_fresh:
                            cached_by_module[module_name] = cached_data
                        else:
                            missing_modules.append(module_name)
                    else:
                        missing_modules.append(module_name)

                # Populate fresh cache hits first
                for module_name, cached_data in cached_by_module.items():
                    all_module_results[module_name].append(CountySentimentData(
                        county=county,
                        state_code=state_code,
                        explanation=cached_data["explanation"],
                        sentiment_analysis=cached_data["sentiment_analysis"],
                        cached=True,
                        module_used=cached_data.get("module_used", module_name)
                    ))

                # Single DB query path for any missing module data, keyed by county+state
                if missing_modules:
                    logger.info(
                        f"[CountySentiment][SingleDBQuery] Missing modules={missing_modules} for "
                        f"{county} County, {state_code}; fetching once by county+state"
                    )
                    all_db_modules = await get_sentiment_all_modules_from_db(
                        county, state_code, country_code=country_code
                    )
                    if not all_db_modules:
                        logger.warning(
                            f"No sentiment data found in database for {county} County, {state_code} "
                            f"(single-query county+state path)"
                        )
                        continue

                    for module_name in missing_modules:
                        module_db_data = all_db_modules.get(module_name)
                        if not module_db_data:
                            continue

                        formatted_analysis = _format_sentiment_analysis_from_db(module_db_data)
                        sentiment_data = {
                            "county": county,
                            "state_code": state_code,
                            "explanation": explanation,
                            "sentiment_analysis": formatted_analysis,
                            "module_used": module_name,
                            "should_cache": True
                        }

                        cache_key = generate_cache_key(county, state_code, module_name, municipality_label)
                        if sentiment_data.get("should_cache", False):
                            try:
                                cache_data = {
                                    "explanation": sentiment_data["explanation"],
                                    "sentiment_analysis": sentiment_data["sentiment_analysis"],
                                    "module_used": sentiment_data.get("module_used", module_name),
                                    "cached_at": time.time()
                                }
                                cache_service.set(cache_key, cache_data, ttl=15*24*60*60)  # 15 days
                            except Exception as e:
                                logger.warning(
                                    f"Failed to cache sentiment data for {county} County, {state_code}, module={module_name}: {str(e)}"
                                )

                        all_module_results[module_name].append(CountySentimentData(
                            county=county,
                            state_code=state_code,
                            explanation=sentiment_data["explanation"],
                            sentiment_analysis=sentiment_data["sentiment_analysis"],
                            cached=False,
                            module_used=sentiment_data.get("module_used", module_name)
                        ))

            except HTTPException as e:
                logger.warning(
                    f"Failed to get sentiment for {county} County, {state_code}: {e.detail}"
                )
                continue
            except Exception as e:
                logger.error(
                    f"Error getting sentiment for {county} County, {state_code}: {e}"
                )
                continue

        if not any(all_module_results[m] for m in modules):
            raise HTTPException(
                status_code=404,
                detail="No sentiment data available for any of the detected counties."
            )

        county_sentiments = all_module_results.get(project_type, []) or all_module_results.get("solar", [])
        processing_time = (time.time() - start_time) * 1000
        response_model = CountySentimentResponse(
            counties=county_sentiments,
            all_modules=all_module_results,
            selected_module=project_type,
            processing_time_ms=round(processing_time, 2)
        )
        
        logger.info(f"Sentiment analysis completed for {len(county_sentiments)} county/counties in {processing_time:.2f}ms")
        return response_model
            
    except HTTPException:
        # Re-raise HTTP exceptions as-is
        raise
    except Exception as e:
        logger.error(f"Unexpected error in county sentiment endpoint: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")

async def get_county_sentiment_endpoint(request: CountySentimentRequest, current_user=Depends(get_current_user)):
    """HTTP entry point: the full-report stream calls get_county_sentiment directly, already authorized."""
    await require_project_access(current_user, request.project_id)
    return await get_county_sentiment(request)


# Register the endpoint
router.add_api_route(
    "",
    get_county_sentiment_endpoint,
    methods=["POST"],
    response_model=CountySentimentResponse,
)
