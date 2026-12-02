from fastapi import HTTPException, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text
import httpx
import json
from datetime import datetime, timedelta
from typing import Dict, List, Any, Optional
import asyncio
from app.core.database import get_db
from app.core.auth import get_current_user
from app.models.user import User
from app.services.asce_wind import (
    RISK_CATEGORIES,
    RISK_CATEGORY_REASONS,
    TECHNOLOGY_LABELS,
    WIND_SPEED_LAYER,
    governing_risk_category,
    is_hurricane_prone,
    risk_category_for,
    special_wind_region_at,
)
from app.services.geoserver_service import geoserver_service
from app.services.section_data_source_resolver import section_data_source_resolver
import logging

logger = logging.getLogger(__name__)


async def get_meteorology_analysis(
    request: dict,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get meteorological analysis for a project location
    Returns wind, temperature, precipitation, and sunshine data
    """
    try:
        project_id = request.get("project_id")
        latitude = request.get("latitude")
        longitude = request.get("longitude")
        
        if not project_id:
            raise HTTPException(status_code=400, detail="Project ID is required")
            
        if not latitude or not longitude:
            raise HTTPException(status_code=400, detail="Latitude and longitude are required")
        
        # Validate coordinates
        lat_float = float(latitude)
        lng_float = float(longitude)
        
        if not (-90 <= lat_float <= 90) or not (-180 <= lng_float <= 180):
            raise HTTPException(status_code=400, detail="Invalid coordinates")
        
        # Fetch meteorological data
        meteo_data = await fetch_meteorology_data(lat_float, lng_float)
        
        # Fetch seismic hazard data
        seismic_data = await fetch_seismic_hazard_data(lat_float, lng_float, db)
        
        # Add seismic data to meteorology response
        meteo_data["seismicHazard"] = seismic_data

        # ASCE 7-22 basic wind speed at the project centre (GeoServer raster)
        try:
            special_table = section_data_source_resolver.get_table_sync(
                "US", "meteorology_assessment", "wind_special_regions"
            )
            in_special_region = special_wind_region_at(db, special_table, lat_float, lng_float)
        except Exception as e:
            logger.error(f"Special wind region lookup failed: {e}")
            in_special_region = None
        meteo_data["windZone"] = await asyncio.to_thread(
            fetch_wind_zone_data, lat_float, lng_float, request.get("project_types"), in_special_region
        )

        return {
            "meteorologyData": meteo_data
        }
        
    except Exception as e:
        logger.error(f"Error in meteorology analysis: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch meteorology data: {str(e)}")


async def fetch_meteorology_data(latitude: float, longitude: float) -> Dict[str, Any]:
    """
    Fetch meteorological data from Open-Meteo API and process it
    """
    try:
        # Get last full year of data
        current_year = datetime.now().year - 1
        start_date = f"{current_year}-01-01"
        end_date = f"{current_year}-12-31"
        
        # Open-Meteo Historical Weather API endpoint
        url = f"https://archive-api.open-meteo.com/v1/archive"
        params = {
            "latitude": latitude,
            "longitude": longitude,
            "start_date": start_date,
            "end_date": end_date,
            "daily": "temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,precipitation_hours,windspeed_10m_max,winddirection_10m_dominant,sunshine_duration",
            "timezone": "UTC",
            "temperature_unit": "fahrenheit",
            "windspeed_unit": "mph",
            "precipitation_unit": "inch"
        }
        
        
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.get(url, params=params)
            response.raise_for_status()
            weather_data = response.json()
        
        # Validate API response structure
        if 'daily' not in weather_data:
            logger.error(f"ERROR: No 'daily' key in weather data response: {weather_data}")
            raise ValueError("Invalid weather data response: missing 'daily' key")
        
        daily_data = weather_data['daily']
        
        # Validate required fields exist
        required_fields = [
            'temperature_2m_max', 'temperature_2m_min', 'temperature_2m_mean',
            'precipitation_sum', 'precipitation_hours', 'windspeed_10m_max',
            'winddirection_10m_dominant', 'sunshine_duration'
        ]
        
        missing_fields = [field for field in required_fields if field not in daily_data]
        if missing_fields:
            logger.error(f"ERROR: Missing required fields in weather data: {missing_fields}")
            raise ValueError(f"Invalid weather data response: missing required fields: {missing_fields}")
        
        # Validate data arrays have reasonable length
        data_length = len(daily_data.get('temperature_2m_mean', []))
        if data_length < 300:  # Should have ~365 days of data
            logger.warning(f"WARNING: Weather data has only {data_length} days, expected ~365")
        
        # Process daily data into monthly aggregates
        monthly_data = process_weather_data_to_monthly(weather_data, current_year)
        
        return {
            "wind": {
                "monthly_avg_speed": monthly_data["wind"]["avg_speeds"],
                "monthly_max_speed": monthly_data["wind"]["max_speeds"],
                "predominant_direction": monthly_data["wind"]["predominant_directions"],
                "analysis_summary": generate_wind_analysis(monthly_data["wind"])
            },
            "temperature": {
                "monthly_avg_temp": monthly_data["temperature"]["avg_temps"],
                "monthly_max_temp": monthly_data["temperature"]["max_temps"],
                "monthly_min_temp": monthly_data["temperature"]["min_temps"],
                "analysis_summary": generate_temperature_analysis(monthly_data["temperature"])
            },
            "precipitation": {
                "monthly_rainfall": monthly_data["precipitation"]["monthly_totals"],
                "monthly_rainy_days": monthly_data["precipitation"]["rainy_days"],
                "analysis_summary": generate_precipitation_analysis(monthly_data["precipitation"])
            },
            "clearDays": {
                "monthly_clear_days": monthly_data["sunshine"]["clear_days"],
                "annual_sunshine_hours": monthly_data["sunshine"]["annual_hours"],
                "analysis_summary": generate_sunshine_analysis(monthly_data["sunshine"])
            }
        }
        
    except httpx.HTTPError as e:
        logger.error(f"HTTP error fetching weather data: {str(e)}")
        raise HTTPException(status_code=502, detail="Weather service unavailable")
    except ValueError as e:
        logger.error(f"Data validation error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Invalid weather data structure: {str(e)}")
    except Exception as e:
        logger.error(f"Error processing weather data: {str(e)}")
        logger.error(f"Error type: {type(e).__name__}")
        import traceback
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Failed to process weather data: {str(e)}")


def process_weather_data_to_monthly(data: Dict[str, Any], year: int) -> Dict[str, Any]:
    """
    Process daily weather data into monthly aggregates
    """
    try:
        
        monthly_stats = {
            "wind": {"avg_speeds": [], "max_speeds": [], "predominant_directions": []},
            "temperature": {"avg_temps": [], "max_temps": [], "min_temps": []},
            "precipitation": {"monthly_totals": [], "rainy_days": []},
            "sunshine": {"clear_days": [], "annual_hours": 0}
        }
        
        daily_data = data["daily"]
        
        # Validate that all required arrays exist and have data
        required_arrays = [
            'temperature_2m_max', 'temperature_2m_min', 'temperature_2m_mean',
            'precipitation_sum', 'precipitation_hours', 'windspeed_10m_max',
            'winddirection_10m_dominant', 'sunshine_duration'
        ]
        
        for array_name in required_arrays:
            if array_name not in daily_data:
                raise ValueError(f"Missing required array: {array_name}")
            if not isinstance(daily_data[array_name], list):
                raise ValueError(f"Expected list for {array_name}, got {type(daily_data[array_name])}")
        
        data_length = len(daily_data['temperature_2m_mean'])
        
        # Process each month (0-11)
        for month in range(12):
            
            # Get days in this month
            if month == 11:  # December
                month_start = datetime(year, month + 1, 1)
                month_end = datetime(year + 1, 1, 1) - timedelta(days=1)
            else:
                month_start = datetime(year, month + 1, 1)
                month_end = datetime(year, month + 2, 1) - timedelta(days=1)
            
            # Calculate day indices for this month
            year_start = datetime(year, 1, 1)
            start_idx = (month_start - year_start).days
            end_idx = (month_end - year_start).days + 1
            
            
            # Ensure indices are within bounds
            start_idx = max(0, start_idx)
            end_idx = min(end_idx, data_length)
            
            if start_idx >= end_idx:
                logger.warning(f"WARNING: Invalid date range for month {month + 1}")
                # Append default values for this month
                monthly_stats["wind"]["avg_speeds"].append(0)
                monthly_stats["wind"]["max_speeds"].append(0)
                monthly_stats["wind"]["predominant_directions"].append("N")
                monthly_stats["temperature"]["avg_temps"].append(0)
                monthly_stats["temperature"]["max_temps"].append(0)
                monthly_stats["temperature"]["min_temps"].append(0)
                monthly_stats["precipitation"]["monthly_totals"].append(0)
                monthly_stats["precipitation"]["rainy_days"].append(0)
                monthly_stats["sunshine"]["clear_days"].append(0)
                continue
            
            # Wind data processing with safe access
            try:
                month_wind_speeds = [daily_data["windspeed_10m_max"][i] for i in range(start_idx, end_idx) 
                                   if i < len(daily_data["windspeed_10m_max"]) and daily_data["windspeed_10m_max"][i] is not None]
                month_wind_dirs = [daily_data["winddirection_10m_dominant"][i] for i in range(start_idx, end_idx) 
                                 if i < len(daily_data["winddirection_10m_dominant"]) and daily_data["winddirection_10m_dominant"][i] is not None]
                
                if month_wind_speeds:
                    monthly_stats["wind"]["avg_speeds"].append(round(sum(month_wind_speeds) / len(month_wind_speeds), 1))
                    monthly_stats["wind"]["max_speeds"].append(round(max(month_wind_speeds), 1))
                else:
                    monthly_stats["wind"]["avg_speeds"].append(0)
                    monthly_stats["wind"]["max_speeds"].append(0)
                    
                monthly_stats["wind"]["predominant_directions"].append(get_predominant_wind_direction(month_wind_dirs))
            except Exception as e:
                logger.error(f"ERROR: Wind data processing failed for month {month + 1}: {str(e)}")
                monthly_stats["wind"]["avg_speeds"].append(0)
                monthly_stats["wind"]["max_speeds"].append(0)
                monthly_stats["wind"]["predominant_directions"].append("N")
            
            # Temperature data processing with safe access
            try:
                month_avg_temps = [daily_data["temperature_2m_mean"][i] for i in range(start_idx, end_idx) 
                                 if i < len(daily_data["temperature_2m_mean"]) and daily_data["temperature_2m_mean"][i] is not None]
                month_max_temps = [daily_data["temperature_2m_max"][i] for i in range(start_idx, end_idx) 
                                 if i < len(daily_data["temperature_2m_max"]) and daily_data["temperature_2m_max"][i] is not None]
                month_min_temps = [daily_data["temperature_2m_min"][i] for i in range(start_idx, end_idx) 
                                 if i < len(daily_data["temperature_2m_min"]) and daily_data["temperature_2m_min"][i] is not None]
                
                monthly_stats["temperature"]["avg_temps"].append(round(sum(month_avg_temps) / len(month_avg_temps)) if month_avg_temps else 0)
                monthly_stats["temperature"]["max_temps"].append(round(max(month_max_temps)) if month_max_temps else 0)
                monthly_stats["temperature"]["min_temps"].append(round(min(month_min_temps)) if month_min_temps else 0)
            except Exception as e:
                logger.error(f"ERROR: Temperature data processing failed for month {month + 1}: {str(e)}")
                monthly_stats["temperature"]["avg_temps"].append(0)
                monthly_stats["temperature"]["max_temps"].append(0)
                monthly_stats["temperature"]["min_temps"].append(0)
            
            # Precipitation data processing with safe access
            try:
                month_precip = [daily_data["precipitation_sum"][i] for i in range(start_idx, end_idx) 
                              if i < len(daily_data["precipitation_sum"]) and daily_data["precipitation_sum"][i] is not None]
                month_precip_hours = [daily_data["precipitation_hours"][i] for i in range(start_idx, end_idx) 
                                    if i < len(daily_data["precipitation_hours"]) and daily_data["precipitation_hours"][i] is not None]
                
                monthly_stats["precipitation"]["monthly_totals"].append(round(sum(month_precip), 1) if month_precip else 0)
                monthly_stats["precipitation"]["rainy_days"].append(len([h for h in month_precip_hours if h > 0]))
            except Exception as e:
                logger.error(f"ERROR: Precipitation data processing failed for month {month + 1}: {str(e)}")
                monthly_stats["precipitation"]["monthly_totals"].append(0)
                monthly_stats["precipitation"]["rainy_days"].append(0)
            
            # Sunshine data processing with safe access
            try:
                month_sunshine = [daily_data["sunshine_duration"][i] for i in range(start_idx, end_idx) 
                                if i < len(daily_data["sunshine_duration"]) and daily_data["sunshine_duration"][i] is not None]
                daily_sunshine_hours = [s / 3600 for s in month_sunshine if s is not None]  # Convert seconds to hours
                
                # Count clear days (days with >6 hours of sunshine)
                clear_days_count = len([h for h in daily_sunshine_hours if h > 6])
                monthly_stats["sunshine"]["clear_days"].append(clear_days_count)
                
                # Add to annual sunshine hours
                monthly_stats["sunshine"]["annual_hours"] += sum(daily_sunshine_hours)
            except Exception as e:
                logger.error(f"ERROR: Sunshine data processing failed for month {month + 1}: {str(e)}")
                monthly_stats["sunshine"]["clear_days"].append(0)
        
        monthly_stats["sunshine"]["annual_hours"] = round(monthly_stats["sunshine"]["annual_hours"])
        
        
        return monthly_stats
        
    except Exception as e:
        logger.error(f"ERROR: Failed to process weather data to monthly: {str(e)}")
        logger.error(f"Error type: {type(e).__name__}")
        import traceback
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise


def get_predominant_wind_direction(directions: List[float]) -> str:
    """
    Determine predominant wind direction from a list of degrees
    """
    if not directions:
        return "N"
    
    # Convert degrees to cardinal directions
    cardinals = []
    for deg in directions:
        if deg >= 337.5 or deg < 22.5:
            cardinals.append("N")
        elif 22.5 <= deg < 67.5:
            cardinals.append("NE")
        elif 67.5 <= deg < 112.5:
            cardinals.append("E")
        elif 112.5 <= deg < 157.5:
            cardinals.append("SE")
        elif 157.5 <= deg < 202.5:
            cardinals.append("S")
        elif 202.5 <= deg < 247.5:
            cardinals.append("SW")
        elif 247.5 <= deg < 292.5:
            cardinals.append("W")
        else:
            cardinals.append("NW")
    
    # Find most frequent direction
    if not cardinals:
        return "N"
        
    direction_counts = {}
    for direction in cardinals:
        direction_counts[direction] = direction_counts.get(direction, 0) + 1
    
    return max(direction_counts, key=direction_counts.get)


def generate_wind_analysis(wind_data: Dict[str, List]) -> str:
    """
    Generate wind analysis summary
    """
    if not wind_data["avg_speeds"]:
        return "Wind data not available for analysis."
    
    avg_speed = round(sum(wind_data["avg_speeds"]) / 12, 1)
    max_speed = max(wind_data["max_speeds"]) if wind_data["max_speeds"] else 0
    min_speed = min([s for s in wind_data["avg_speeds"] if s > 0]) if wind_data["avg_speeds"] else 0
    
    # Find most common direction
    direction_counts = {}
    for direction in wind_data["predominant_directions"]:
        direction_counts[direction] = direction_counts.get(direction, 0) + 1
    most_common_dir = max(direction_counts, key=direction_counts.get) if direction_counts else "N"
    
    return f"The site experiences wind conditions with average speeds ranging from {min_speed} to {max(wind_data['avg_speeds'])} mph throughout the year, with an annual average of {avg_speed} mph. Maximum recorded wind speeds reached {max_speed} mph. The predominant wind direction is from the {most_common_dir}, which is beneficial for natural cooling of PV panels and reducing dust accumulation. These moderate wind conditions are favorable for solar installations with minimal structural concerns."


def generate_temperature_analysis(temp_data: Dict[str, List]) -> str:
    """
    Generate temperature analysis summary
    """
    if not temp_data["max_temps"] or not temp_data["min_temps"]:
        return "Temperature data not available for analysis."
    
    max_temp = max(temp_data["max_temps"])
    min_temp = min(temp_data["min_temps"])
    avg_annual = round(sum(temp_data["avg_temps"]) / 12) if temp_data["avg_temps"] else 0
    
    return f"Temperature varies seasonally with summer peaks reaching {max_temp}°F and winter lows of {min_temp}°F, with an annual average of {avg_annual}°F. The temperature range is generally favorable for PV system performance, though some efficiency reduction is expected during peak summer months when temperatures exceed 85°F. The moderate climate conditions support consistent solar energy generation throughout the year."


def generate_precipitation_analysis(precip_data: Dict[str, List]) -> str:
    """
    Generate precipitation analysis summary
    """
    if not precip_data["monthly_totals"]:
        return "Precipitation data not available for analysis."
    
    annual_total = round(sum(precip_data["monthly_totals"]), 1)
    max_month = max(precip_data["monthly_totals"]) if precip_data["monthly_totals"] else 0
    min_month = min(precip_data["monthly_totals"]) if precip_data["monthly_totals"] else 0
    total_rainy_days = sum(precip_data["rainy_days"]) if precip_data["rainy_days"] else 0
    
    return f"Annual precipitation totals {annual_total} inches, with monthly variation from {min_month} to {max_month} inches. The site experiences approximately {total_rainy_days} days with measurable precipitation throughout the year. This moderate precipitation pattern provides natural cleaning of PV panels while minimizing weather-related downtime. The distribution supports optimal solar generation with limited seasonal impacts."


def generate_sunshine_analysis(sun_data: Dict[str, Any]) -> str:
    """
    Generate sunshine analysis summary
    """
    if not sun_data["clear_days"]:
        return "Sunshine data not available for analysis."
    
    total_clear_days = sum(sun_data["clear_days"])
    max_clear_month = max(sun_data["clear_days"]) if sun_data["clear_days"] else 0
    min_clear_month = min(sun_data["clear_days"]) if sun_data["clear_days"] else 0
    annual_hours = sun_data["annual_hours"]
    
    return f"The site receives approximately {annual_hours} hours of sunshine annually with {total_clear_days} clear days throughout the year. Clear sky conditions vary from {min_clear_month} to {max_clear_month} days per month, with peak sunshine during summer months. This excellent solar resource availability provides strong potential for PV energy generation and supports favorable project economics."


async def fetch_seismic_hazard_data(latitude: float, longitude: float, db: Session) -> Dict[str, Any]:
    """
    Fetch seismic hazard data from us_earthquake_hazard table using project center point.
    
    Args:
        latitude: Project center latitude
        longitude: Project center longitude
        db: Database session
        
    Returns:
        Dictionary with seismic hazard data including summary and table data
    """
    try:
        earthquake_table = section_data_source_resolver.get_table_sync(
            "US",
            "meteorology_assessment",
            "earthquake_hazard",
        )
        # Spatial query: find the earthquake hazard polygon that contains the point
        sql = text(f"""
            SELECT 
                low_cont,
                high_cont,
                range_cont,
                risk_level
            FROM {earthquake_table}
            WHERE ST_Contains(
                geom,
                ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
            )
            LIMIT 1
        """)
        
        # Execute query
        result = db.execute(sql, {
            "lat": latitude,
            "lng": longitude
        }).fetchone()
        
        if not result:
            logger.warning(f"No seismic hazard data found for coordinates: lat={latitude}, lng={longitude}")
            return {
                "low_cont": None,
                "high_cont": None,
                "range_cont": None,
                "risk_level": None,
                "analysis_summary": "Seismic hazard data is not available for this location.",
                "table_data": []
            }
        
        # Extract data
        low_cont = float(result.low_cont) if result.low_cont is not None else None
        high_cont = float(result.high_cont) if result.high_cont is not None else None
        range_cont = result.range_cont if result.range_cont is not None else None
        risk_level = result.risk_level if result.risk_level is not None else None
        
        # Generate summary text based on risk level
        summary = generate_seismic_hazard_summary(risk_level, low_cont, high_cont)
        
        # Prepare table data
        table_data = []
        if low_cont is not None:
            table_data.append({"metric": "Low Contour (g)", "value": f"{low_cont:.3f}"})
        if high_cont is not None:
            table_data.append({"metric": "High Contour (g)", "value": f"{high_cont:.3f}"})
        if range_cont is not None:
            table_data.append({"metric": "Range Contour", "value": str(range_cont)})
        if risk_level is not None:
            table_data.append({"metric": "Risk Level", "value": str(risk_level)})
        
        return {
            "low_cont": low_cont,
            "high_cont": high_cont,
            "range_cont": range_cont,
            "risk_level": risk_level,
            "analysis_summary": summary,
            "table_data": table_data
        }
        
    except Exception as e:
        logger.error(f"Error fetching seismic hazard data: {str(e)}")
        return {
            "low_cont": None,
            "high_cont": None,
            "range_cont": None,
            "risk_level": None,
            "analysis_summary": f"Error retrieving seismic hazard data: {str(e)}",
            "table_data": []
        }


def query_wind_speeds_mph(latitude: float, longitude: float) -> dict[str, float]:
    """ASCE 7-22 basic wind speed per Risk Category at a point (one GetFeatureInfo on the 4-band layer).

    Returns {"I": mph, "II": mph, ...}; categories without data (nodata 0) are omitted.
    """
    buffer = 0.001
    params = {
        "SERVICE": "WMS",
        "VERSION": "1.1.1",
        "REQUEST": "GetFeatureInfo",
        "SRS": "EPSG:4326",
        "LAYERS": WIND_SPEED_LAYER,
        "QUERY_LAYERS": WIND_SPEED_LAYER,
        "INFO_FORMAT": "application/json",
        "WIDTH": "3",
        "HEIGHT": "3",
        "BBOX": f"{longitude - buffer},{latitude - buffer},{longitude + buffer},{latitude + buffer}",
        "X": "1",
        "Y": "1",
    }
    response = geoserver_service.get_sync("epsa", "wms", params)
    response.raise_for_status()
    features = response.json().get("features") or []
    if not features:
        return {}
    # Band values arrive in band order (band n = Risk Category n), whatever GeoServer names them.
    values = list((features[0].get("properties") or {}).values())
    speeds: dict[str, float] = {}
    for rc in RISK_CATEGORIES.values():
        if rc.band <= len(values) and isinstance(values[rc.band - 1], (int, float)) and values[rc.band - 1] > 0:
            speeds[rc.key] = float(values[rc.band - 1])
    return speeds


def fetch_wind_zone_data(
    latitude: float,
    longitude: float,
    project_types: Optional[List[str]] = None,
    in_special_region: Optional[bool] = None,
) -> Dict[str, Any]:
    """ASCE 7-22 basic design wind speed at the project centre for the project's Risk Category(ies).

    in_special_region: whether the site lies in an ASCE 7 special wind region (None = not checked).
    """
    types = project_types or ["solar"]
    governing = governing_risk_category(types)
    try:
        speeds = query_wind_speeds_mph(latitude, longitude)
    except Exception as e:
        logger.error(f"Error fetching ASCE 7-22 wind speed: {str(e)}")
        speeds = {}

    if governing not in speeds:
        return {
            "basic_wind_speed_mph": None,
            "risk_category": governing,
            "speeds_by_category": {},
            "categories": [],
            "analysis_summary": "ASCE 7-22 basic wind speed data is not available for this location.",
            "table_data": [],
        }

    categories = []
    for project_type in types:
        rc = RISK_CATEGORIES[risk_category_for(project_type)]
        existing = next((c for c in categories if c["risk_category"] == rc.key), None)
        label = TECHNOLOGY_LABELS.get(project_type, project_type)
        if existing:
            existing["technology"] += f" / {label}"
            existing["project_types"].append(project_type)
            continue
        categories.append({
            "technology": label,
            "project_types": [project_type],
            "risk_category": rc.key,
            "mri_years": rc.mri_years,
            "speed_mph": round(speeds[rc.key]) if rc.key in speeds else None,
        })

    table_data = [
        {
            "metric": f"{c['technology']} – Risk Category {c['risk_category']} (MRI {c['mri_years']:,} yr)",
            "value": f"{c['speed_mph']} mph" if c["speed_mph"] is not None else "-",
        }
        for c in categories
    ]
    table_data += [
        {"metric": "Wind Speed Basis", "value": "3-second gust at 33 ft, Exposure C"},
        {"metric": "Standard", "value": "ASCE 7-22 basic wind speed maps"},
    ]
    hurricane_prone = is_hurricane_prone(latitude, longitude, speeds.get("II"))
    table_data.insert(len(categories), {
        "metric": "Special Wind Region (ASCE 7)",
        "value": "-" if in_special_region is None else ("Yes" if in_special_region else "No"),
    })
    table_data.insert(len(categories) + 1, {
        "metric": "Hurricane-Prone Region (ASCE 7-22 26.2)",
        "value": "Yes" if hurricane_prone else "No",
    })
    governing_speed = round(speeds[governing])
    summary = generate_wind_zone_summary(categories, governing, governing_speed)
    if in_special_region:
        summary += (
            " The site lies within an ASCE 7 special wind region, where the mapped basic wind speed may not "
            "reflect local conditions (mountainous terrain, gorges or ocean promontories); the design wind speed "
            "should be confirmed with the Authority Having Jurisdiction or from regional climatic data."
        )
    if hurricane_prone:
        summary += (
            " The site is also in a hurricane-prone region, so wind-borne debris and glazing protection "
            "requirements apply to enclosed buildings."
        )
    return {
        "basic_wind_speed_mph": governing_speed,
        "risk_category": governing,
        "speeds_by_category": {k: round(v, 1) for k, v in speeds.items()},
        "categories": categories,
        "in_special_wind_region": in_special_region,
        "hurricane_prone": hurricane_prone,
        "analysis_summary": summary,
        "table_data": table_data,
    }


def generate_wind_zone_summary(categories: List[Dict[str, Any]], governing: str, governing_speed: float) -> str:
    """Summary text for the ASCE 7-22 basic wind speed at the site, per Risk Category."""
    base = (
        "Wind speed is an important parameter to consider while designing the racking, enclosures and "
        "structures for the project. ASCE 7-22 provides a separate basic wind speed map for each Risk "
        "Category (I to IV), with higher categories designed for longer mean recurrence intervals (MRI). "
    )
    reasons = [RISK_CATEGORY_REASONS[t] for c in categories for t in c.get("project_types", [])
               if t in RISK_CATEGORY_REASONS]
    if reasons:
        base += " ".join(reasons) + " Accordingly, "
    parts = [
        f"{c['technology']} structures are assessed under Risk Category {c['risk_category']} "
        f"(MRI {c['mri_years']:,} years), giving a basic design wind speed of {c['speed_mph']} mph"
        for c in categories if c["speed_mph"] is not None
    ]
    body = base + "; ".join(parts) + " (3-second gust at 33 ft above grade, Exposure C)."
    if len(categories) > 1:
        body += (
            f" Each structure should be designed to its own Risk Category; the most demanding is Risk Category "
            f"{governing} at {governing_speed:.0f} mph."
        )
    if governing_speed >= 140:
        body += (
            " This is a high wind speed, typical of hurricane-prone coastal regions; structures, foundations "
            "and attachments should be designed for high wind load conditions."
        )
    elif governing_speed >= 115:
        body += " This is an elevated wind speed; structural and foundation design should account for increased wind loads."
    else:
        body += (
            " This is a moderate wind speed; standard designs rated for this speed are expected to be adequate, "
            "subject to site-specific structural analysis."
        )
    if any(c["risk_category"] in ("III", "IV") for c in categories):
        body += (
            " Risk Category III and IV buildings in tornado-prone regions must also be checked against the ASCE 7-22 "
            "tornado load provisions (Chapter 32)."
        )
    body += (
        " The Risk Category assumed for each technology should be confirmed with the owner and the Authority "
        "Having Jurisdiction."
    )
    return body


def generate_seismic_hazard_summary(risk_level: Optional[str], low_cont: Optional[float], high_cont: Optional[float]) -> str:
    """
    Generate brief summary text for seismic hazard analysis based on risk level and contour values.
    
    Args:
        risk_level: Risk level from database (e.g., "high", "moderate", "low")
        low_cont: Low contour value (g)
        high_cont: High contour value (g)
        
    Returns:
        Summary text string
    """
    if not risk_level:
        return "Seismic hazard assessment data is not available for this location."
    
    risk_lower = risk_level.lower() if risk_level else ""
    contour_info = ""
    if low_cont is not None and high_cont is not None:
        contour_info = f" Seismic hazard contours range from {low_cont:.3f}g to {high_cont:.3f}g."
    
    # Brief summary based on risk level
    if "high" in risk_lower:
        return (
            f"This location has a high earthquake risk according to the USGS Seismic Hazard Database.{contour_info} "
            f"Robust structural designs, seismic reinforcements, and advanced engineering solutions are necessary, "
            f"which increase construction costs and insurance premiums. Strategic planning and earthquake-resistant "
            f"construction practices can mitigate risks and improve operational reliability."
        )
    elif "moderate" in risk_lower:
        return (
            f"This location has a moderate earthquake risk according to the USGS Seismic Hazard Database.{contour_info} "
            f"Appropriate structural design considerations and seismic reinforcements should be incorporated into "
            f"project planning following standard building codes and seismic design practices."
        )
    else:
        return (
            f"This location has a relatively low earthquake risk according to the USGS Seismic Hazard Database.{contour_info} "
            f"The lower seismic risk reduces the need for extensive seismic reinforcements, potentially lowering "
            f"construction costs compared to high-seismic regions."
        ) 