from typing import Dict, Any, Optional, List, Set
JSONType = Any
import os
import logging
import re
import requests
from app.services.geoserver_service import geoserver_service
from fastapi import HTTPException
from pydantic import BaseModel, field_validator
import geojson
from shapely.geometry import shape
from shapely.ops import unary_union
from app.api.v1.processed_aoi import reproject_geoms, calc_acreage

logger = logging.getLogger(__name__)

class ZoningDetailsRequest(BaseModel):
    geojson: Dict
    county_name: Optional[str] = None

    @field_validator('geojson')
    def validate_geojson(cls, v):
        try:
            # Parse the GeoJSON
            geojson_obj = geojson.loads(geojson.dumps(v))
            
            # Handle both direct geometry and FeatureCollection cases
            if isinstance(geojson_obj, (geojson.Feature, geojson.FeatureCollection)):
                if isinstance(geojson_obj, geojson.FeatureCollection):
                    if not geojson_obj.features:
                        raise ValueError("FeatureCollection is empty")
                    # Validate all features have valid geometry
                    for feature in geojson_obj.features:
                        geometry = feature.geometry
                        if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                            raise ValueError("All geometries must be Polygon or MultiPolygon")
                else:
                    geometry = geojson_obj.geometry
                    if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                        raise ValueError("Geometry must be a Polygon or MultiPolygon")
            else:
                # Direct geometry input
                geometry = geojson_obj
                if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                    raise ValueError("Geometry must be a Polygon or MultiPolygon")
                
            return v
        except Exception as e:
            raise ValueError(f"Invalid GeoJSON: {str(e)}")

class ZoningDetailsResponse(BaseModel):
    zoning_details: Dict[str, Any]
    analysis_summary: str
    center_point: Dict[str, float]
    ahj_info: Dict[str, Any]  # Authority Having Jurisdiction information

def query_ahj_layer(center_lat: float, center_lon: float) -> Dict[str, Any]:
    """
    Query the AHJ layer (us_places) via WMS GetFeatureInfo to find intersecting AHJ.
    
    Args:
        center_lat: Latitude of the center point
        center_lon: Longitude of the center point
        
    Returns:
        Dict containing AHJ information from the layer
    """
    try:
        # Internal GeoServer on Docker network (server-side; no public JWT hop).
        # Create a small bounding box around the point for the query
        buffer = 0.001  # Small buffer in degrees
        bbox = f"{center_lon - buffer},{center_lat - buffer},{center_lon + buffer},{center_lat + buffer}"
        
        # Build WMS GetFeatureInfo request
        params = {
            'SERVICE': 'WMS',
            'VERSION': '1.1.1',
            'REQUEST': 'GetFeatureInfo',
            'SRS': 'EPSG:4326',
            'TRANSPARENT': 'true',
            'QUERY_LAYERS': 'epsa:us_places',
            'LAYERS': 'epsa:us_places',
            'INFO_FORMAT': 'application/json',
            'WIDTH': '256',
            'HEIGHT': '256',
            'BBOX': bbox,
            'X': '128',  # Center of the query area
            'Y': '128',  # Center of the query area
            'FEATURE_COUNT': '10'
        }
        
        response = geoserver_service.get_sync("epsa", "wms", params)
        response.raise_for_status()
        
        data = response.json()
        
        if data.get('features') and len(data['features']) > 0:
            # Get the first (closest) feature
            feature = data['features'][0]
            properties = feature.get('properties', {})
            
            # Log available properties for debugging
            logger.info(f"AHJ layer properties available: {list(properties.keys())}")
            
            # Try to get the most descriptive name available
            # Look for legal area description, full name, or standard name
            ahj_name = (
                properties.get('legal_area_description') or  # Most descriptive
                properties.get('legal_area_desc') or        # Alternative field name
                properties.get('area_description') or       # Another possible field
                properties.get('full_name') or              # Full name if available
                properties.get('namelsad') or               # Name with legal/statistical area description
                properties.get('name') or                   # Basic name
                'Unknown Place'
            )
            ahj_type = properties.get('place_type', 'Place')
            
            # Log the selected name for debugging
            logger.info(f"Selected AHJ name: '{ahj_name}' from available fields")
            
            # Check if it's a CDP (Census Designated Place)
            is_cdp = 'CDP' in ahj_name.upper() or 'census designated place' in ahj_type.lower()
            
            return {
                "ahj_name": ahj_name,
                "ahj_type": ahj_type,
                "source": "ahj_layer",
                "is_cdp": is_cdp,
                "feature_properties": properties,
                "geometry": feature.get('geometry')
            }
        
        return None
        
    except Exception as e:
        logger.error(f"Error querying AHJ layer: {str(e)}")
        return None

def _nearest_ahj(center_lat: float, center_lon: float) -> Optional[Dict[str, Any]]:
    """Nearest AHJ place (us_places, as Quality of Life uses) within 50 miles, or None."""
    from app.core.database import SessionLocal
    from app.services.quality_of_life import nearest_place
    from app.services.section_data_source_resolver import section_data_source_resolver

    try:
        places = section_data_source_resolver.get_table_sync("US", "quality_of_life", "places")
        db = SessionLocal()
        try:
            return nearest_place(db, places, center_lat, center_lon)
        finally:
            db.close()
    except Exception as e:
        logger.warning(f"Nearest AHJ lookup failed: {e}")
        return None


def determine_ahj(center_lat: float, center_lon: float, county_name: str = None) -> Dict[str, Any]:
    """
    Determine the Authority Having Jurisdiction (AHJ) for a given point.
    
    Args:
        center_lat: Latitude of the center point
        center_lon: Longitude of the center point
        county_name: County name as fallback
        
    Returns:
        Dict containing AHJ information
    """
    try:
        # 1. Query the AHJ layer from the WMS service
        ahj_result = query_ahj_layer(center_lat, center_lon)
        
        if ahj_result:
            ahj_name = ahj_result["ahj_name"]
            ahj_type = ahj_result["ahj_type"]
            is_cdp = ahj_result["is_cdp"]
            
            # 2. Handle CDP special case - if AHJ name contains "CDP", use county as actual AHJ
            if is_cdp and county_name:
                actual_ahj = county_name
                ahj_type = "County (CDP override)"
            else:
                actual_ahj = ahj_name
            
            return {
                "name": ahj_name,
                "type": ahj_type,
                "source": "ahj_layer",
                "is_cdp": is_cdp,
                "actual_ahj": actual_ahj,
                "coordinates": {
                    "latitude": center_lat,
                    "longitude": center_lon
                },
                "feature_properties": ahj_result.get("feature_properties", {}),
                "geometry": ahj_result.get("geometry")
            }
        
        # 3. No AHJ contains the site: the nearest AHJ, with its distance.
        nearest = _nearest_ahj(center_lat, center_lon)
        if nearest:
            return {
                "name": nearest["namelsad"],
                "type": "Nearest AHJ",
                "source": "nearest_ahj",
                "is_cdp": "CDP" in (nearest["namelsad"] or "").upper(),
                "actual_ahj": nearest["namelsad"],
                "distance_miles": round(nearest["distance_m"] / 1609.344, 1),
                "coordinates": {
                    "latitude": center_lat,
                    "longitude": center_lon
                }
            }

        # 4. Nothing within reach: use county as fallback
        if county_name:
            return {
                "name": county_name,
                "type": "County",
                "source": "county_fallback",
                "is_cdp": False,
                "actual_ahj": county_name,
                "coordinates": {
                    "latitude": center_lat,
                    "longitude": center_lon
                }
            }
        
        # 4. Final fallback
        return {
            "name": "Unknown Jurisdiction",
            "type": "Unknown",
            "source": "unknown_fallback",
            "is_cdp": False,
            "actual_ahj": "Unknown Jurisdiction",
            "coordinates": {
                "latitude": center_lat,
                "longitude": center_lon
            }
        }
        
    except Exception as e:
        logger.warning(f"Error determining AHJ: {str(e)}")
        return {
            "name": county_name or "Unknown County",
            "type": "County",
            "source": "error_fallback",
            "is_cdp": False,
            "actual_ahj": county_name or "Unknown County",
            "coordinates": {
                "latitude": center_lat,
                "longitude": center_lon
            },
            "error": str(e)
        }

def calculate_aoi_center(geojson_data: Dict) -> tuple[float, float]:
    """
    Calculate the center point (centroid) of the AOI for point-based API calls.
    
    Args:
        geojson_data: GeoJSON containing the AOI
        
    Returns:
        tuple: (longitude, latitude) of the center point
    """
    try:
        # Parse the GeoJSON and extract geometry
        geojson_obj = geojson.loads(geojson.dumps(geojson_data))
        
        # List to store all geometries
        geometries = []
        
        if isinstance(geojson_obj, geojson.FeatureCollection):
            # Extract geometries from all features
            for feature in geojson_obj.features:
                geom = shape(feature.geometry)
                if not geom.is_valid:
                    geom = geom.buffer(0)  # Try to fix invalid geometry
                geometries.append(geom)
        elif isinstance(geojson_obj, geojson.Feature):
            geom = shape(geojson_obj.geometry)
            if not geom.is_valid:
                geom = geom.buffer(0)
            geometries.append(geom)
        else:
            # Direct geometry input
            geom = shape(geojson_obj)
            if not geom.is_valid:
                geom = geom.buffer(0)
            geometries.append(geom)
            
        # Merge all geometries using union
        aoi_geom = unary_union(geometries)
        if not aoi_geom.is_valid:
            raise ValueError("Could not create valid geometry from input")
        
        # Calculate centroid
        centroid = aoi_geom.centroid
        return (centroid.x, centroid.y)  # (longitude, latitude)
        
    except Exception as e:
        raise ValueError(f"Error calculating AOI center: {str(e)}")

def compress_zone_guide(text: str, target_words: int = 60) -> str:
    """
    Compress zone guide text to 20-30 words while preserving important keywords
    for filtering (solar, BESS, data center, energy, utility, etc.).
    
    Args:
        text: The full zone guide text
        target_words: Target number of words (default 25, range 20-30)
        
    Returns:
        Compressed text preserving important keywords
    """
    if not text or not isinstance(text, str):
        return ""
    
    # Define important keywords for different project types
    important_keywords = [
        # Solar/Renewable Energy
        'solar', 'photovoltaic', 'pv', 'renewable', 'wind', 'turbine',
        'solar panel', 'solar array', 'solar farm', 'solar installation',
        'renewable energy', 'solar energy', 'wind energy', 'solar power',
        # BESS/Battery Storage
        'battery', 'bess', 'energy storage', 'storage', 'battery storage',
        'battery energy', 'energy storage system', 'electrical storage',
        # Data Center
        'data center', 'datacenter', 'server', 'computing', 'telecommunications',
        'telecommunication', 'telecom', 'commercial telecommunication',
        # General Energy/Utility
        'energy', 'power generation', 'electric', 'utility', 'generation',
        'power plant', 'energy facility', 'power facility', 'electrical',
        # Infrastructure
        'utility essential services', 'public utility', 'infrastructure',
        # Construction & Development
        'construction', 'development', 'development project', 'building construction',
        'site development', 'land development', 'project development',
        # Zoning & Permits
        'zoning', 'permitted', 'conditional', 'prohibited', 'use', 'land use',
        'permitted use', 'conditional use', 'special use', 'variance',
        'permit', 'approval', 'zoning permit', 'building permit',
        # Property & Land
        'property', 'lot', 'parcel', 'site', 'acreage', 'land', 'premises',
        # Building & Structures
        'building', 'structure', 'structures', 'facility', 'facilities',
        'commercial', 'industrial', 'residential', 'dwelling', 'housing',
        # Agricultural
        'agricultural', 'farming', 'farm', 'crop', 'crops', 'livestock',
        'agriculture', 'nursery', 'nurseries', 'truck gardening',
        # Setbacks & Controls
        'setback', 'setbacks', 'front setback', 'side setback', 'rear setback',
        'height', 'building height', 'maximum height', 'coverage', 'building coverage',
        # Other relevant terms
        'administrative', 'maintenance', 'custodial', 'staging', 'temporary',
        'nonprofit', 'conservation', 'recreational', 'recreation'
    ]
    
    text_lower = text.lower()
    words = text.split()
    
    # If text is already short enough, return as-is
    if len(words) <= target_words:
        return text
    
    # Find sentences/phrases containing important keywords
    keyword_sentences = []
    found_keywords = set()
    
    # Split by common sentence delimiters
    sentences = re.split(r'[.,;]\s+', text)
    
    for sentence in sentences:
        sentence_lower = sentence.lower()
        # Check if sentence contains any important keywords
        for keyword in important_keywords:
            if keyword in sentence_lower:
                keyword_sentences.append(sentence.strip())
                found_keywords.add(keyword)
                break
    
    # If we found keyword sentences, prioritize them
    if keyword_sentences:
        # Combine keyword sentences
        keyword_text = ' '.join(keyword_sentences)
        keyword_words = keyword_text.split()
        
        # If keyword text is within target, return it
        if len(keyword_words) <= target_words:
            return keyword_text
        
        # Otherwise, take first N words from keyword sentences
        result_words = keyword_words[:target_words]
        result = ' '.join(result_words)
        
        # Ensure we end at a word boundary (not mid-word)
        if len(keyword_words) > target_words:
            result = result.rstrip('.,;')
        
        return result
    
    # If no keywords found, compress by taking first and last portions
    # This preserves context from beginning and end
    if len(words) > target_words:
        # Take first 60% and last 40% of target words
        first_count = int(target_words * 0.6)
        last_count = target_words - first_count
        
        first_words = words[:first_count]
        last_words = words[-last_count:] if last_count > 0 else []
        
        result_words = first_words + last_words
        result = ' '.join(result_words)
        
        # Add ellipsis if we're truncating
        if len(words) > target_words:
            result = result.rstrip('.,;') + '...'
        
        return result
    
    return text

def extract_zoning_fields(zoning_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Extract specific zoning fields from the zoning data response.
    
    Returns:
        Dict containing the selected zoning fields:
        - city
        - zone_code
        - zone_name
        - zone_type
        - zone_subtype
        - zone_guide
        - zone_link
        - min_front_setback_ft
        - min_side_setback_ft
        - min_rear_setback_ft
        - max_height
        - as_of_right
        - prohibited
        - conditional_uses
    """
    if not zoning_data or not isinstance(zoning_data, dict):
        return {}
    
    # Extract data section
    data_section = zoning_data.get('data', {})
    zone_details = data_section.get('zone_details', {})
    permitted_land_uses = data_section.get('permitted_land_uses', {})
    controls_info = data_section.get('controls', {})
    meta_info = data_section.get('meta', {})
    
    # Extract setback information from controls
    def extract_setback_value(control_type: str, field_name: str) -> str:
        """Extract setback value from controls structure"""
        control_data = controls_info.get(control_type, {})
        if not isinstance(control_data, dict):
            return ""
        
        # Check both standard and non-standard sections
        standard_data = control_data.get('standard', {})
        non_standard_data = control_data.get('non-standard', {})
        
        # Look for the field in both sections
        value = standard_data.get(field_name) or non_standard_data.get(field_name)
        
        if value and value not in ['NA']:
            return str(value)
        return ""
    
    # Extract height information
    def extract_height_value() -> str:
        """Extract maximum building height"""
        height_control = controls_info.get('building_height_standard', {})
        if not isinstance(height_control, dict):
            return ""
        
        standard_data = height_control.get('standard', {})
        non_standard_data = height_control.get('non-standard', {})
        
        # Look for max height in both sections
        max_height = standard_data.get('max_building_height_ft') or non_standard_data.get('maximum_building_height_ft')
        
        if max_height and max_height not in ['NA']:
            return str(max_height)
        return ""
    
    # Build the result dictionary
    zone_guide_raw = zone_details.get('zone_guide', '')
    zone_guide_compressed = compress_zone_guide(zone_guide_raw) if zone_guide_raw else ''
    
    result = {
        "city": meta_info.get('city_name', 'Unknown'),
        "zone_code": zone_details.get('zone_code', 'Unknown'),
        "zone_name": zone_details.get('zone_name', 'Unknown'),
        "zone_type": zone_details.get('zone_type', 'Unknown'),
        "zone_subtype": zone_details.get('zone_sub_type', 'Unknown'),
        "zone_guide": zone_guide_compressed,
        "zone_link": zone_details.get('link', ''),
        "min_front_setback_ft": extract_setback_value('front_setback_standard', 'min_front_yard_ft'),
        "min_side_setback_ft": extract_setback_value('side_setback_standard', 'min_side_yard_ft'),
        "min_rear_setback_ft": extract_setback_value('rear_setback_standard', 'min_rear_yard_ft'),
        "max_height": extract_height_value(),
        "as_of_right": permitted_land_uses.get('as_of_right', []),
        "prohibited": permitted_land_uses.get('prohibited', []),
        "conditional_uses": permitted_land_uses.get('conditional_uses', [])
    }
    
    return result

def extract_solar_renewable_content(text_list: List[str]) -> List[str]:
    """
    Extract solar renewable content from a list of text strings.
    """
    if not text_list or not isinstance(text_list, list):
        return []
    
    solar_renewable_words = [ 'solar', 'photovoltaic', 'pv', 'renewable', 'wind', 'turbine', 
        'energy', 'power generation', 'green energy',
        'clean energy', 'solar panel', 'solar array', 'solar farm', 'solar installation',
        'renewable energy', 'solar energy', 'wind energy', 'hydroelectric',
        'geothermal', 'biomass', 'solar power', 'wind power'
    ]

    solar_renewable_content = []
    for text in text_list:
        if not text or not isinstance(text, str):
            continue

        if any(word in text.lower() for word in solar_renewable_words):
            solar_renewable_content.append(text)
    return solar_renewable_content

def filter_energy_project_uses(permitted_land_uses: Dict[str, Any]) -> Dict[str, Any]:
    """
    Filter permitted land uses specifically for energy projects.
    
    Args:
        permitted_land_uses: Dictionary containing as_of_right, conditional_uses, and prohibited lists
        
    Returns:
        Dictionary with filtered energy-related uses categorized by permission type
    """
    energy_keywords = [
        'solar', 'photovoltaic', 'pv', 'renewable', 'wind', 'turbine', 
        'energy', 'power generation', 'green energy', 'clean energy', 
        'solar panel', 'solar array', 'solar farm', 'solar installation',
        'renewable energy', 'solar energy', 'wind energy', 'hydroelectric',
        'geothermal', 'biomass', 'solar power', 'wind power', 'electric',
        'utility', 'generation', 'power plant', 'energy facility'
    ]
    
    def filter_uses(use_list: List[str]) -> List[str]:
        """Filter a list of uses for energy-related content"""
        if not use_list or not isinstance(use_list, list):
            return []
        
        filtered = []
        for use in use_list:
            if not use or not isinstance(use, str):
                continue
            
            use_lower = use.lower()
            if any(keyword in use_lower for keyword in energy_keywords):
                filtered.append(use)
        
        return filtered
    
    # Filter each category
    as_of_right_energy = filter_uses(permitted_land_uses.get('as_of_right', []))
    conditional_energy = filter_uses(permitted_land_uses.get('conditional_uses', []))
    prohibited_energy = filter_uses(permitted_land_uses.get('prohibited', []))
    
    # Check if we have any energy-related uses
    has_energy_uses = any([as_of_right_energy, conditional_energy, prohibited_energy])
    
    return {
        'as_of_right': as_of_right_energy,
        'conditional_uses': conditional_energy,
        'prohibited': prohibited_energy,
        'has_energy_uses': has_energy_uses,
        'fallback_message': "For energy project permissions not listed, please contact the zoning office directly." if not has_energy_uses else None
    }

def filter_extracted_zoning_for_solar_renewable(extracted_zoning_fields: dict) -> dict:
    """
    Filter solar/renewable content from extracted zoning fields and return modified extracted_zoning_fields.
    """
    def clean_and_extract(section: list[str]) -> list[str]:
        if not section:
            return []
        return [
            item for item in extract_solar_renewable_content(section)
            if item and str(item).lower() not in ['', 'na', 'n/a', 'null', 'none']
        ]

    def format_plu_list(plu_list):
        if not plu_list or not isinstance(plu_list, list):
            return ""
        return ", ".join(plu_list)
    
    # Create a copy of the extracted zoning fields
    filtered_zoning_fields = extracted_zoning_fields.copy()
    
    # Filter the PLU sections for solar/renewable content
    as_of_right = clean_and_extract(extracted_zoning_fields.get('as_of_right', []))
    conditional_uses = clean_and_extract(extracted_zoning_fields.get('conditional_uses', []))
    prohibited = clean_and_extract(extracted_zoning_fields.get('prohibited', []))
    
    # Check if all PLU sections are empty
    has_any_plu_data = any([as_of_right, conditional_uses, prohibited])
    
    # Check if we have controls data (setbacks, height, etc.)
    has_controls_data = any([
        filtered_zoning_fields.get('min_front_setback_ft', '') not in ['', 'N/A', 'Unknown'],
        filtered_zoning_fields.get('min_side_setback_ft', '') not in ['', 'N/A', 'Unknown'],
        filtered_zoning_fields.get('min_rear_setback_ft', '') not in ['', 'N/A', 'Unknown'],
        filtered_zoning_fields.get('max_height', '') not in ['', 'N/A', 'Unknown']
    ])
    
    # Check if we have zoning data (zone code, name, type, etc.)
    has_zoning_data = any([
        filtered_zoning_fields.get('zone_code', '') not in ['', 'Unknown'],
        filtered_zoning_fields.get('zone_name', '') not in ['', 'Unknown Zone'],
        filtered_zoning_fields.get('zone_type', '') not in ['', 'Unknown Type']
    ])
    
    if has_any_plu_data:
        # Update the filtered zoning fields with the filtered PLU data
        filtered_zoning_fields['as_of_right'] = format_plu_list(as_of_right)
        filtered_zoning_fields['conditional_uses'] = format_plu_list(conditional_uses)
        filtered_zoning_fields['prohibited'] = format_plu_list(prohibited)
        filtered_zoning_fields['has_plu_data'] = True
    else:
        # No PLU data available
        filtered_zoning_fields['as_of_right'] = ""
        filtered_zoning_fields['conditional_uses'] = ""
        filtered_zoning_fields['prohibited'] = ""
        filtered_zoning_fields['has_plu_data'] = False
        filtered_zoning_fields['plu_message'] = "We do not have any PLU information for this area. Please contact the local planning department or zoning office for more information."
    
    # Set flags for controls and zoning data
    filtered_zoning_fields['has_controls_data'] = has_controls_data
    filtered_zoning_fields['has_zoning_data'] = has_zoning_data
    
    if not has_controls_data:
        filtered_zoning_fields['controls_message'] = "We do not have any controls information for this area. Please contact the local planning department or zoning office for more information."
    
    if not has_zoning_data:
        filtered_zoning_fields['zoning_message'] = "We do not have any zoning information for this area. Please contact the local planning department or zoning office for more information."

    return filtered_zoning_fields


async def get_zoning_details(request: ZoningDetailsRequest):
    """
    Get detailed zoning information for a specific point (center of AOI) using Zoneomics API.
    Includes fallback mechanisms when API fails.
    """
    try:
        # Get API key from environment
        api_key = os.getenv('ZONEOMICS_API_KEY')
        if not api_key:
            raise HTTPException(status_code=500, detail="ZONEOMICS_API_KEY not configured")

        # Calculate the center point of the AOI
        try:
            center_lon, center_lat = calculate_aoi_center(request.geojson)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Error calculating AOI center: {str(e)}")

        # Determine AHJ (Authority Having Jurisdiction)
        # Use county_name from the request
        county_name = request.county_name
        ahj_info = determine_ahj(center_lat, center_lon, county_name)

        # Make API call to Zoneomics zoneDetail endpoint with enhanced error handling
        zoning_data = None
        api_error = None
        
        # Use real API call instead of mock data
        try:
            url = f"https://api.zoneomics.com/v2/zoneDetail"
            params = {
                'api_key': api_key,
                'lat': center_lat,
                'lng': center_lon,
                'output_fields': 'plu,controls,all,zoning'
            }
            
            response = requests.get(url, params=params, timeout=15)
            response.raise_for_status()
            
            zoning_data = response.json()
            logger.info(f"Successfully retrieved zoning data from Zoneomics API for coordinates {center_lat}, {center_lon}")
            
        except requests.exceptions.Timeout as e:
            api_error = f"Zoneomics API timeout: {str(e)}"
            logger.warning(api_error)
        except requests.exceptions.ConnectionError as e:
            api_error = f"Zoneomics API connection error: {str(e)}"
            logger.warning(api_error)
        except requests.exceptions.HTTPError as e:
            api_error = f"Zoneomics API HTTP error: {str(e)}"
            logger.warning(api_error)
        except requests.exceptions.RequestException as e:
            api_error = f"Zoneomics API request error: {str(e)}"
            logger.warning(api_error)
        except Exception as e:
            api_error = f"Unexpected error calling Zoneomics API: {str(e)}"
            logger.warning(api_error)

        # Fallback mock data for testing when API fails
        
        
        # Use mock data only if API call failed
        if not zoning_data:
            logger.warning("Using fallback mock data due to API failure")
            zoning_data = mock_zoning_data

        # Process response or create fallback data
        if zoning_data and isinstance(zoning_data, dict):
            # Extract key information from the successful response
            # The API response has structure: {"data": {"zone_details": {...}, "permitted_land_uses": {...}, "controls": {...}}}
            data_section = zoning_data.get('data', {})
            controls_info = data_section.get('controls', {})
            
            
            extracted_zoning_fields = extract_zoning_fields(zoning_data)
            # Filter extracted zoning fields for solar/renewable content
            filtered_zoning_fields = filter_extracted_zoning_for_solar_renewable(extracted_zoning_fields)
            
            # Filter energy project uses from permitted land uses
            energy_project_uses = filter_energy_project_uses(data_section.get('permitted_land_uses', {}))
             # Check if we have zoning data
            has_zoning_data = filtered_zoning_fields.get('has_zoning_data', False)
            
            if has_zoning_data:
                zoning_info = {
                    'zone_code': filtered_zoning_fields.get('zone_code', 'Unknown'),
                    'zone_name': filtered_zoning_fields.get('zone_name', 'Unknown Zone'),
                    'zone_type': filtered_zoning_fields.get('zone_type', 'Unknown Type'),
                    'zone_sub_type': filtered_zoning_fields.get('zone_subtype', 'Unknown Sub Type'),
                    'zone_guide': filtered_zoning_fields.get('zone_guide', ''),
                    'zone_link': filtered_zoning_fields.get('zone_link', ''),
                }
            else:
                zoning_info = {
                    "message": filtered_zoning_fields.get('zoning_message', 'We do not have any zoning information for this area. Please contact the local planning department or zoning office for more information.'),
                    'zone_code': '',
                    'zone_name': '',
                    'zone_type': '',
                    'zone_sub_type': '',
                    'zone_guide': '',
                    'zone_link': '',
                }
            
            # Check if we have controls data
            has_controls_data = filtered_zoning_fields.get('has_controls_data', False)
            
            if has_controls_data:
                controls_info = {
                    "min_front_setback_ft": filtered_zoning_fields.get('min_front_setback_ft', ''),
                    "min_side_setback_ft": filtered_zoning_fields.get('min_side_setback_ft', ''),
                    "min_rear_setback_ft": filtered_zoning_fields.get('min_rear_setback_ft', ''),
                    "max_height": filtered_zoning_fields.get('max_height', ''),
                }
            else:
                controls_info = {
                    "message": filtered_zoning_fields.get('We do not have any controls information for this area. Please contact the local planning department or zoning office for more information.'),
                    "min_front_setback_ft": "",
                    "min_side_setback_ft": "",
                    "min_rear_setback_ft": "",
                    "max_height": "",
                }
            
            # Check if we have PLU data
            has_plu_data = filtered_zoning_fields.get('has_plu_data', False)
            
            if has_plu_data:
                plu_info = {
                    "as_of_right": filtered_zoning_fields.get('as_of_right', ''),
                    "conditional_uses": filtered_zoning_fields.get('conditional_uses', ''),
                    "prohibited": filtered_zoning_fields.get('prohibited', ''),
                }
            else:
                plu_info = {
                    "message": filtered_zoning_fields.get('plu_message', 'We do not have any PLU information for this area. Please contact the local planning department or zoning office for more information.'),
                    "as_of_right": "",
                    "conditional_uses": "",
                    "prohibited": "",
                }

            # Generate analysis summary from API data
            zone_code = zoning_info.get('zone_code', 'Unknown')
            zone_name = zoning_info.get('zone_name', 'Unknown Zone')
            zone_type = zoning_info.get('zone_type', 'Unknown Type')
            
            # Extract key controls and regulations
            controls_summary = []
            if controls_info:
                for control_type, control_data in controls_info.items():
                    if isinstance(control_data, dict):
                        # Handle both standard and non-standard control structures
                        standard_data = control_data.get('standard', {})
                        non_standard_data = control_data.get('non-standard', {})
                        
                        # Extract meaningful control information
                        for key, value in {**standard_data, **non_standard_data}.items():
                            if value and value != 'NA' and value != 'STF':
                                controls_summary.append(f"{key}: {value}")
            
            # Create comprehensive analysis summary
            analysis_summary = (
                f"The project area is located within the {zone_name} ({zone_code}) zoning district, "
                f"classified as {zone_type}. This zoning classification determines the allowable "
                f"land uses, building requirements, and development constraints for the site. "
            )
            
            # Add land use information
            as_of_right_list = filtered_zoning_fields.get('as_of_right', [])
            conditional_uses_list = filtered_zoning_fields.get('conditional_uses', [])
            
            if as_of_right_list:
                as_of_right_count = len(as_of_right_list)
                as_of_right_preview = ', '.join(as_of_right_list[:3])
                analysis_summary += (
                    f"Permitted uses include {as_of_right_count} as-of-right uses such as "
                    f"{as_of_right_preview}. "
                )
            
            if conditional_uses_list:
                conditional_count = len(conditional_uses_list)
                analysis_summary += (
                    f"Additionally, {conditional_count} conditional uses are allowed "
                    f"with special permits or approvals. "
                )
            
            if controls_summary:
                analysis_summary += (
                    f"Key zoning controls include: {', '.join(controls_summary[:3])}. "
                    f"These regulations will impact the design and approval process for any "
                    f"proposed development on this site."
                )
            else:
                analysis_summary += (
                    f"Please consult with local planning authorities for specific development "
                    f"requirements and approval processes applicable to this zoning district."
                )
        else:
            # Create fallback data when API fails
            logger.warning(f"Creating fallback zoning details due to API failure: {api_error}")
            
            zoning_info = {
                "message": "We do not have any zoning information for this area. Please contact the local planning department or zoning office for more information.",
                'zone_code': '',
                'zone_name': '',
                'zone_type': '',
                'zone_sub_type': '',
                'zone_guide': '',
                'zone_link': '',
            }
            
            controls_info = {
                "message": "We do not have any controls information for this area. Please contact the local planning department or zoning office for more information.",
                "min_front_setback_ft": "",
                "min_side_setback_ft": "",
                "min_rear_setback_ft": "",
                "max_height": "",
            }
            
            # ADD THIS MISSING VARIABLE with proper PLU handling
            plu_info = {
                "message": "We do not have any PLU information for this area. Please contact the local planning department or zoning office for more information.",
                "as_of_right": "",
                "conditional_uses": "",
                "prohibited": "",
            }
            extracted_zoning_fields = {}
            filtered_zoning_fields = {}
            energy_project_uses = {
                'as_of_right': [],
                'conditional_uses': [],
                'prohibited': [],
                'has_energy_uses': False,
                'fallback_message': "For energy project permissions not listed, please contact the zoning office directly."
            }
            
            # Create fallback analysis summary
            analysis_summary = (
                f"Zoning details could not be retrieved from the Zoneomics API for the project center "
                f"at coordinates {center_lat:.6f}, {center_lon:.6f}. This may be due to network issues, "
                f"API limitations, or data availability in this area. "
                f"\n\nTo obtain accurate zoning information, please:\n"
                f"• Contact the local planning department or zoning office\n"
                f"• Review county or municipal zoning maps\n"
                f"• Consult with a local land use attorney or planning consultant\n"
                f"• Check the local government's online zoning database\n"
                f"\nThe general area appears to be suitable for development, but specific zoning "
                f"requirements and restrictions should be verified through local authorities."
            )

        return {
            "zoning_details": {
                "zoning": zoning_info,
                "controls": controls_info,
                "plu": plu_info,
                "energy_project_uses": energy_project_uses if 'energy_project_uses' in locals() else {},
                "raw_response": zoning_data if zoning_data else {"api_error": api_error},
                "api_status": "success" if zoning_data else "failed",
                "error_message": api_error if api_error else None
            },
            "analysis_summary": analysis_summary,
            "center_point": {
                "latitude": center_lat,
                "longitude": center_lon
            },
            "ahj_info": ahj_info,
            "data_quality": {
                "source": "Zoneomics API" if not api_error else "Fallback Mock Data",
                "confidence": "High" if not api_error else "Low",
                "last_updated": "Real-time" if not api_error else "Mock Data",
                "recommendation": "Verify with local authorities" if api_error else "Data is current",
                "api_error": api_error if api_error else None
            }
        }
        
    except HTTPException:
        # Re-raise HTTP exceptions as-is
        raise
    except Exception as e:
        logger.error(f"Unexpected error in get_zoning_details: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")
