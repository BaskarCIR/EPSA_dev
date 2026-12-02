from fastapi import HTTPException, Depends
from pydantic import BaseModel
from typing import Dict, Any, Optional, List
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.database import get_db, SessionLocal
from app.services.logging_service import get_logger
from app.services.fb_db_service import DatabaseService
from app.services.section_data_source_resolver import section_data_source_resolver

logger = get_logger(__name__)

class FemaNriRequest(BaseModel):
    project_id: str
    county_name: Optional[str] = None
    state_code: Optional[str] = None
    project_coordinates: Optional[List[float]] = None  # [lat, lng]

class FemaNriResponse(BaseModel):
    status: str
    message: str
    national_risk_index: Dict[str, Any]
    expected_annual_loss: Dict[str, Any]
    social_vulnerability: Dict[str, Any]
    community_resilience: Dict[str, Any]
    hazard_types: Dict[str, Any]

async def _get_fema_nri_analysis(request: FemaNriRequest, db: Session):
    """
    Get FEMA National Risk Index data for a project location using spatial query with project coordinates.
    
    Returns:
        National Risk Index, Expected Annual Loss, Social Vulnerability, and Community Resilience metrics
    """
    try:
        # Get project coordinates from Firestore if not provided
        lat = None
        lng = None
        
        if request.project_coordinates and len(request.project_coordinates) >= 2:
            lat = request.project_coordinates[0]
            lng = request.project_coordinates[1]
        else:
            # Fetch project data to get coordinates
            try:
                project_data = await DatabaseService.get_document("projects", request.project_id)
                if project_data:
                    project_coords = project_data.get("projectCoordinates")
                    if project_coords and len(project_coords) >= 2:
                        lat = project_coords[0]
                        lng = project_coords[1]
            except Exception as e:
                logger.warning(f"Could not fetch project coordinates: {str(e)}")
        
        # If still no coordinates, try to calculate from county/state (fallback)
        if lat is None or lng is None:
            logger.warning(f"No project coordinates available for FEMA NRI query for project {request.project_id}")
            return FemaNriResponse(
                status="success",
                message="No project coordinates available for FEMA NRI analysis",
                national_risk_index={},
                expected_annual_loss={},
                social_vulnerability={},
                community_resilience={},
                hazard_types={}
            )
        
        logger.info(f"Querying FEMA NRI with spatial query: lat={lat}, lng={lng}")
        
        # Spatial query: find the county polygon that contains the point
        nri_table = section_data_source_resolver.get_table_sync(
            "US",
            "fema_nri_analysis",
            "nri",
        )
        sql = text(f"""
            SELECT 
                national_risk_index_score_composite,
                national_risk_index_rating_composite,
                national_risk_index_state_percentile_composite,
                expected_annual_loss_score_composite,
                expected_annual_loss_rating_composite,
                expected_annual_loss_state_percentile_composite,
                social_vulnerability_score,
                social_vulnerability_rating,
                social_vulnerability_state_percentile,
                community_resilience_score,
                community_resilience_rating,
                community_resilience_state_percentile,
                avalanche_hazard_type_risk_index_rating,
                coastal_flooding_hazard_type_risk_index_rating,
                tsunami_hazard_type_risk_index_rating,
                volcanic_activity_hazard_type_risk_index_rating,
                cold_wave_hazard_type_risk_index_score,
                cold_wave_hazard_type_risk_index_rating,
                drought_hazard_type_risk_index_score,
                drought_hazard_type_risk_index_rating,
                earthquake_hazard_type_risk_index_score,
                earthquake_hazard_type_risk_index_rating,
                hail_hazard_type_risk_index_score,
                hail_hazard_type_risk_index_rating,
                heat_wave_hazard_type_risk_index_score,
                heat_wave_hazard_type_risk_index_rating,
                hurricane_hazard_type_risk_index_score,
                hurricane_hazard_type_risk_index_rating,
                ice_storm_hazard_type_risk_index_score,
                ice_storm_hazard_type_risk_index_rating,
                landslide_hazard_type_risk_index_score,
                landslide_hazard_type_risk_index_rating,
                lightning_hazard_type_risk_index_score,
                lightning_hazard_type_risk_index_rating,
                riverine_flooding_hazard_type_risk_index_score,
                riverine_flooding_hazard_type_risk_index_rating,
                strong_wind_hazard_type_risk_index_score,
                strong_wind_hazard_type_risk_index_rating,
                tornado_hazard_type_risk_index_score,
                tornado_hazard_type_risk_index_rating,
                wildfire_hazard_type_risk_index_score,
                wildfire_hazard_type_risk_index_rating,
                winter_weather_hazard_type_risk_index_score,
                winter_weather_hazard_type_risk_index_rating
            FROM {nri_table}
            WHERE ST_Contains(
                geometry,
                ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)
            )
            LIMIT 1
        """)
        
        # Execute query
        result = db.execute(sql, {
            "lat": lat,
            "lng": lng
        }).fetchone()
        
        if not result:
            logger.warning(f"No FEMA NRI data found for coordinates: lat={lat}, lng={lng}")
            # Return empty structure with null values
            return FemaNriResponse(
                status="success",
                message="No FEMA NRI data available for this location",
                national_risk_index={},
                expected_annual_loss={},
                social_vulnerability={},
                community_resilience={},
                hazard_types={}
            )
        
        # Map database columns to response structure
        national_risk_index = {
            "score": float(result.national_risk_index_score_composite) if result.national_risk_index_score_composite is not None else None,
            "rating": result.national_risk_index_rating_composite or None,
            "state_percentile": float(result.national_risk_index_state_percentile_composite) if result.national_risk_index_state_percentile_composite is not None else None
        }
        
        expected_annual_loss = {
            "score": float(result.expected_annual_loss_score_composite) if result.expected_annual_loss_score_composite is not None else None,
            "rating": result.expected_annual_loss_rating_composite or None,
            "state_percentile": float(result.expected_annual_loss_state_percentile_composite) if result.expected_annual_loss_state_percentile_composite is not None else None
        }
        
        social_vulnerability = {
            "score": float(result.social_vulnerability_score) if result.social_vulnerability_score is not None else None,
            "rating": result.social_vulnerability_rating or None,
            "state_percentile": float(result.social_vulnerability_state_percentile) if result.social_vulnerability_state_percentile is not None else None
        }
        
        community_resilience = {
            "score": float(result.community_resilience_score) if result.community_resilience_score is not None else None,
            "rating": result.community_resilience_rating or None,
            "state_percentile": float(result.community_resilience_state_percentile) if result.community_resilience_state_percentile is not None else None
        }
        
        # Extract hazard type risk index data
        hazard_types = {
            "avalanche": {
                "rating": result.avalanche_hazard_type_risk_index_rating or None
            },
            "coastal_flooding": {
                "rating": result.coastal_flooding_hazard_type_risk_index_rating or None
            },
            "tsunami": {
                "rating": result.tsunami_hazard_type_risk_index_rating or None
            },
            "volcanic_activity": {
                "rating": result.volcanic_activity_hazard_type_risk_index_rating or None
            },
            "cold_wave": {
                "score": float(result.cold_wave_hazard_type_risk_index_score) if result.cold_wave_hazard_type_risk_index_score is not None else None,
                "rating": result.cold_wave_hazard_type_risk_index_rating or None
            },
            "drought": {
                "score": float(result.drought_hazard_type_risk_index_score) if result.drought_hazard_type_risk_index_score is not None else None,
                "rating": result.drought_hazard_type_risk_index_rating or None
            },
            "earthquake": {
                "score": float(result.earthquake_hazard_type_risk_index_score) if result.earthquake_hazard_type_risk_index_score is not None else None,
                "rating": result.earthquake_hazard_type_risk_index_rating or None
            },
            "hail": {
                "score": float(result.hail_hazard_type_risk_index_score) if result.hail_hazard_type_risk_index_score is not None else None,
                "rating": result.hail_hazard_type_risk_index_rating or None
            },
            "heat_wave": {
                "score": float(result.heat_wave_hazard_type_risk_index_score) if result.heat_wave_hazard_type_risk_index_score is not None else None,
                "rating": result.heat_wave_hazard_type_risk_index_rating or None
            },
            "hurricane": {
                "score": float(result.hurricane_hazard_type_risk_index_score) if result.hurricane_hazard_type_risk_index_score is not None else None,
                "rating": result.hurricane_hazard_type_risk_index_rating or None
            },
            "ice_storm": {
                "score": float(result.ice_storm_hazard_type_risk_index_score) if result.ice_storm_hazard_type_risk_index_score is not None else None,
                "rating": result.ice_storm_hazard_type_risk_index_rating or None
            },
            "landslide": {
                "score": float(result.landslide_hazard_type_risk_index_score) if result.landslide_hazard_type_risk_index_score is not None else None,
                "rating": result.landslide_hazard_type_risk_index_rating or None
            },
            "lightning": {
                "score": float(result.lightning_hazard_type_risk_index_score) if result.lightning_hazard_type_risk_index_score is not None else None,
                "rating": result.lightning_hazard_type_risk_index_rating or None
            },
            "riverine_flooding": {
                "score": float(result.riverine_flooding_hazard_type_risk_index_score) if result.riverine_flooding_hazard_type_risk_index_score is not None else None,
                "rating": result.riverine_flooding_hazard_type_risk_index_rating or None
            },
            "strong_wind": {
                "score": float(result.strong_wind_hazard_type_risk_index_score) if result.strong_wind_hazard_type_risk_index_score is not None else None,
                "rating": result.strong_wind_hazard_type_risk_index_rating or None
            },
            "tornado": {
                "score": float(result.tornado_hazard_type_risk_index_score) if result.tornado_hazard_type_risk_index_score is not None else None,
                "rating": result.tornado_hazard_type_risk_index_rating or None
            },
            "wildfire": {
                "score": float(result.wildfire_hazard_type_risk_index_score) if result.wildfire_hazard_type_risk_index_score is not None else None,
                "rating": result.wildfire_hazard_type_risk_index_rating or None
            },
            "winter_weather": {
                "score": float(result.winter_weather_hazard_type_risk_index_score) if result.winter_weather_hazard_type_risk_index_score is not None else None,
                "rating": result.winter_weather_hazard_type_risk_index_rating or None
            }
        }
        
        return FemaNriResponse(
            status="success",
            message="FEMA NRI analysis completed successfully",
            national_risk_index=national_risk_index,
            expected_annual_loss=expected_annual_loss,
            social_vulnerability=social_vulnerability,
            community_resilience=community_resilience,
            hazard_types=hazard_types
        )
        
    except Exception as e:
        logger.error(f"Error fetching FEMA NRI data: {str(e)}")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to fetch FEMA NRI data: {str(e)}"
        )

async def get_fema_nri_analysis(request: FemaNriRequest, db: Session = Depends(get_db)):
    """
    HTTP endpoint wrapper for FEMA NRI analysis.
    """
    return await _get_fema_nri_analysis(request, db)

