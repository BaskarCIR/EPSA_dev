"""
Executive Summary API Endpoints

This module provides endpoints for fetching executive summary data for different states.
All endpoints use a unified response structure to ensure consistent frontend handling.

Unified Response Structure:
- success: Boolean indicating if the request was successful
- message: Human-readable message describing the result
- data: The actual response data (for successful requests)
- status_code: HTTP status code
- error_code: Optional error code for programmatic error handling

Example Success Response:
{
    "success": true,
    "message": "Executive summary retrieved successfully",
    "data": { ... },
    "status_code": 200
}

Example Error Response:
{
    "success": false,
    "message": "State not found",
    "data": null,
    "status_code": 404,
    "error_code": "INVALID_STATE_CODE"
}
"""

from fastapi import HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.services.logging_service import get_logger, log_performance, log_api_request
from app.services.database_service import database_service, with_database_retry
from app.services.cache_service import cache_service, cached
from app.services.section_data_source_resolver import section_data_source_resolver
import json
from typing import Dict, Any, Optional, Union
import re
from pydantic import BaseModel

# Set up structured logging
logger = get_logger(__name__)

# Unified Response Models
class ExecutiveSummaryData(BaseModel):
    """Data structure for executive summary information"""
    state_code: str
    quick_facts: list
    energy_indicators: list
    overview: str
    power_mix: dict
    operational_capacity: dict

class ApiResponse(BaseModel):
    """
    Unified API response structure for all endpoints.
    
    Attributes:
        success: Boolean indicating if the request was successful
        message: Human-readable message describing the result
        data: The actual response data (for successful requests)
        status_code: HTTP status code
        error_code: Optional error code for programmatic error handling
    """
    success: bool
    message: str
    data: Optional[Union[ExecutiveSummaryData, dict]] = None
    status_code: int = 200
    error_code: Optional[str] = None

def create_success_response(data: Union[ExecutiveSummaryData, dict], message: str = "Success") -> ApiResponse:
    """Create a standardized success response"""
    return ApiResponse(
        success=True,
        message=message,
        data=data,
        status_code=200
    )

def create_error_response(message: str, status_code: int = 500, error_code: Optional[str] = None) -> ApiResponse:
    """Create a standardized error response"""
    return ApiResponse(
        success=False,
        message=message,
        status_code=status_code,
        error_code=error_code
    )

def normalize_state_code(state_code: str) -> str:
    """
    Normalize state code to uppercase
    
    Args:
        state_code: Input state code
        
    Returns:
        Normalized state code (uppercase)
    """
    if not state_code:
        logger.warning("Empty state code provided")
        raise HTTPException(
            status_code=400,
            detail="State code is required"
        )
    
    # Normalize to uppercase
    normalized = state_code.upper().strip()
    
    logger.info(f"Normalized state code: {state_code} -> {normalized}")
    return normalized

def generate_exec_summary_cache_key(state_code: str) -> str:
    """Generate cache key for executive summary data"""
    return cache_service.generate_key("exec_summary", state_code=state_code.upper())

def generate_states_cache_key() -> str:
    """Generate cache key for available states list"""
    return cache_service.generate_key("available_states")

@log_performance("fetch_executive_summary")
@with_database_retry(max_retries=3)
def fetch_executive_summary_from_db(state_code: str, db: Session) -> Optional[Dict[str, Any]]:
    """
    Fetch executive summary data from database with retry logic
    
    Args:
        state_code: Two-letter state abbreviation
        db: Database session
        
    Returns:
        Executive summary data or None if not found
    """
    logger.info(f"Fetching executive summary from database for state: {state_code}")

    # Table name is resolved from country config (safe-qualified allowlist).
    exec_table = section_data_source_resolver.get_table_sync(
        "US",
        "executive_summary",
        "states_summary",
    )
    
    query = text(f"""
        SELECT state_code, quick_facts, energy_indicators, overview, power_mix, operational_capacity
        FROM {exec_table}
        WHERE state_code = :state_code
    """)
    
    result = db.execute(query, {"state_code": state_code.upper()}).fetchone()
    
    if not result:
        logger.warning(f"No data found in database for state: {state_code}")
        return None
    
    # Helper function to safely parse JSON data
    def safe_json_parse(data, default_value):
        if not data:
            return default_value
        # If data is already a dict/list, return it directly
        if isinstance(data, (dict, list)):
            return data
        # If data is a string, try to parse it
        if isinstance(data, str):
            try:
                return json.loads(data)
            except (json.JSONDecodeError, TypeError):
                logger.warning(f"Failed to parse JSON data for state {state_code}: {type(data)}")
                return default_value
        return default_value

    # Parse JSON fields and return structured data
    raw_quick_facts = safe_json_parse(result.quick_facts, [])
    filtered_quick_facts = [
        fact for fact in raw_quick_facts
        if not (isinstance(fact, str) and fact.strip().lower().startswith("last updated"))
    ]
    
    response_data = {
        "state_code": result.state_code,
        "quick_facts": filtered_quick_facts,
        "energy_indicators": safe_json_parse(result.energy_indicators, []),
        "overview": result.overview or "",
        "power_mix": safe_json_parse(result.power_mix, {}),
        "operational_capacity": safe_json_parse(result.operational_capacity, {})
    }
    
    logger.info(f"Successfully retrieved executive summary from database for state: {state_code}")
    return response_data

@log_performance("fetch_available_states")
@with_database_retry(max_retries=3)
def fetch_available_states_from_db(db: Session) -> list:
    """
    Fetch available states from database with retry logic
    
    Args:
        db: Database session
        
    Returns:
        List of available state codes
    """
    logger.info("Fetching available states from database")

    exec_table = section_data_source_resolver.get_table_sync(
        "US",
        "executive_summary",
        "states_summary",
    )
    
    query = text(f"""
        SELECT DISTINCT state_code 
        FROM {exec_table}
        ORDER BY state_code
    """)
    
    results = db.execute(query).fetchall()
    state_codes = [row.state_code for row in results]
    
    logger.info(f"Found {len(state_codes)} states with executive summary data in database")
    return state_codes

@log_api_request("GET", "/executive-summary/{state_code}")
async def get_executive_summary(state_code: str):
    """
    Fetch executive summary data for a specific state with caching and optimized database operations.
    
    Args:
        state_code: Two-letter state abbreviation (e.g., "AK", "AL")
        
    Returns:
        Executive summary data including quick facts, energy indicators, overview, power mix, and operational capacity
    """
    try:
        logger.info(f"Processing executive summary request for state: {state_code}")
        
        # Normalize state code
        try:
            normalized_state_code = normalize_state_code(state_code)
        except HTTPException as e:
            # Log the normalization failure
            logger.warning(f"State code normalization failed: {state_code} - {e.detail}")
            return create_error_response(
                e.detail,
                status_code=e.status_code,
                error_code="INVALID_STATE_CODE"
            )
        
        # Generate cache key
        cache_key = generate_exec_summary_cache_key(normalized_state_code)
        
        # Try to get from cache first
        cached_data = cache_service.get(cache_key)
        if cached_data:
            logger.info(f"Cache HIT for executive summary - state: {state_code}")
            return create_success_response(cached_data)
        
        logger.info(f"Cache MISS for executive summary - state: {state_code}")
        
        # Fetch from database with retry logic
        with database_service.get_connection_with_retry() as db_session:
            response_data = fetch_executive_summary_from_db(normalized_state_code, db_session)
            
            if not response_data:
                logger.warning(f"No executive summary data found for state: {state_code}")
                return create_error_response(f"No executive summary found for {state_code}", status_code=404)
            
            
            # Cache the result for 15 day
            cache_service.set(cache_key, response_data, ttl=15*24*60*60)
            logger.info(f"Cached executive summary data for state: {state_code}")
            
            return create_success_response(response_data)
        
    except HTTPException as e:
        # Convert HTTP exceptions to unified response format
        return create_error_response(
            e.detail,
            status_code=e.status_code,
            error_code="HTTP_ERROR"
        )
    except json.JSONDecodeError as e:
        logger.error(f"JSON parsing error for state {state_code}: {str(e)}")
        return create_error_response(f"Data parsing error for state: {state_code}", status_code=500)
    except Exception as e:
        logger.error(f"Unexpected error fetching executive summary for {state_code}: {str(e)}")
        return create_error_response(f"Internal server error: {str(e)}", status_code=500)
async def clear_executive_summary_cache(state_code: str):
    """
    Clear cache for a specific state's executive summary data.
    
    Args:
        state_code: Two-letter state abbreviation
        
    Returns:
        Success message
    """
    try:
        # Validate state code first
        normalized_state_code = normalize_state_code(state_code)
        cache_key = generate_exec_summary_cache_key(normalized_state_code)
        
        deleted = cache_service.delete(cache_key)
        
        if deleted:
            logger.info(f"Successfully cleared cache for state: {state_code}")
            return create_success_response(
                {"state_code": state_code, "cache_cleared": True},
                f"Cache cleared for state: {state_code}"
            )
        else:
            logger.info(f"No cache found for state: {state_code}")
            return create_success_response(
                {"state_code": state_code, "cache_cleared": False},
                f"No cache found for state: {state_code}"
            )
            
    except HTTPException as e:
        # Return validation error instead of 500
        return create_error_response(
            f"Invalid state code: {state_code}",
            status_code=e.status_code,
            error_code="INVALID_STATE_CODE"
        )
    except Exception as e:
        logger.error(f"Error clearing cache for state {state_code}: {str(e)}")
        return create_error_response(
            f"Error clearing cache: {str(e)}",
            status_code=500,
            error_code="CACHE_CLEAR_ERROR"
        )

async def clear_states_cache():
    """
    Clear cache for available states list.
    
    Returns:
        Success message
    """
    try:
        cache_key = generate_states_cache_key()
        
        deleted = cache_service.delete(cache_key)
        
        if deleted:
            logger.info("Successfully cleared available states cache")
            return create_success_response(
                {"cache_cleared": True},
                "Available states cache cleared"
            )
        else:
            logger.info("No available states cache found")
            return create_success_response(
                {"cache_cleared": False},
                "No available states cache found"
            )
            
    except Exception as e:
        logger.error(f"Error clearing available states cache: {str(e)}")
        return create_error_response(
            f"Error clearing cache: {str(e)}",
            status_code=500,
            error_code="STATES_CACHE_CLEAR_ERROR"
        )

async def health_check():
    """
    Health check endpoint for the executive summary service.
    
    Returns:
        Health status including database and cache status
    """
    try:
        health_status = {
            "service": "executive_summary",
            "status": "healthy",
            "database": database_service.health_check(),
            "cache": cache_service.health_check()
        }
        
        # Overall status based on dependencies
        if (health_status["database"]["status"] == "unhealthy" or 
            health_status["cache"]["status"] == "unhealthy"):
            health_status["status"] = "degraded"
        
        logger.info("Health check completed", extra={"health_status": health_status})
        return create_success_response(health_status, "Health check completed")
        
    except Exception as e:
        logger.error(f"Health check failed: {str(e)}")
        return create_error_response(
            f"Health check failed: {str(e)}",
            status_code=503,
            error_code="HEALTH_CHECK_FAILED"
        ) 