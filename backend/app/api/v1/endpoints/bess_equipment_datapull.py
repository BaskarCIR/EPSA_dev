from typing import List, Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.dependencies import get_current_user
from app.services.section_data_source_resolver import section_data_source_resolver

router = APIRouter()


class BessDataRequest(BaseModel):
    manufacturer: Optional[str] = Field(None, description="Filter by exact manufacturer")
    model_name: Optional[str] = Field(None, description="Filter by exact model name (requires manufacturer)")
    configuration: Optional[str] = Field(None, description="Filter by exact configuration (requires manufacturer+model_name)")
    search: Optional[str] = Field(None, description="Optional fuzzy search applied to manufacturers/models")
    limit_per_list: Optional[int] = Field(100, ge=1, le=1000, description="Max count for manufacturers/models/configurations lists")
    country_code: str = Field("US", description="Country code for section data sources")


class BessSpec(BaseModel):
    manufacturer: Optional[str] = None
    model_name: Optional[str] = None
    configuration: Optional[str] = None
    energy_per_bess_container_kwh: Optional[float] = None
    round_trip_efficiency_pct: Optional[float] = None
    width_mm: Optional[float] = None
    depth_mm: Optional[float] = None
    height_mm: Optional[float] = None


class BessDataResponse(BaseModel):
    manufacturers: List[str] = []
    models: List[str] = []
    configurations: List[str] = []
    spec: Optional[BessSpec] = None


@router.post("/equipment/datapull", response_model=BessDataResponse)
def bess_equipment_datapull(payload: BessDataRequest, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    """
    Single-call data pull for BESS equipment selections and spec.
    Returns:
      - manufacturers: distinct list (optionally filtered by search)
      - models: distinct list for given manufacturer (optionally filtered by search)
      - configurations: distinct list for given manufacturer+model
      - spec: energy_per_bess_container_kwh and dimensions for exact manufacturer+model+configuration
    """
    response: Dict[str, Any] = {
        "manufacturers": [],
        "models": [],
        "configurations": [],
        "spec": None,
    }

    bess_table = section_data_source_resolver.get_table_sync(
        payload.country_code or "US",
        "battery_sizing",
        "electrical_database",
    )

    # Manufacturers
    params = {}
    where = ["manufacturer IS NOT NULL AND manufacturer <> ''"]
    if payload.search:
        where.append("LOWER(manufacturer) LIKE LOWER(:m_q)")
        params["m_q"] = f"%{payload.search}%"
    manufacturers_sql = f"""
        SELECT DISTINCT manufacturer
        FROM {bess_table}
        WHERE {' AND '.join(where)}
        ORDER BY manufacturer
        LIMIT :limit
    """
    params["limit"] = payload.limit_per_list or 100
    result = db.execute(text(manufacturers_sql), params)
    response["manufacturers"] = [row[0] for row in result.fetchall()]

    # Models (only if manufacturer provided)
    if payload.manufacturer:
        params = {"manufacturer": payload.manufacturer, "limit": payload.limit_per_list or 100}
        where = [
            "manufacturer = :manufacturer",
            "model_name IS NOT NULL AND model_name <> ''",
        ]
        if payload.search:
            where.append("LOWER(model_name) LIKE LOWER(:mo_q)")
            params["mo_q"] = f"%{payload.search}%"
        models_sql = f"""
            SELECT DISTINCT model_name
            FROM {bess_table}
            WHERE {' AND '.join(where)}
            ORDER BY model_name
            LIMIT :limit
        """
        result = db.execute(text(models_sql), params)
        response["models"] = [row[0] for row in result.fetchall()]

    # Configurations (only if manufacturer + model provided)
    if payload.manufacturer and payload.model_name:
        params = {
            "manufacturer": payload.manufacturer,
            "model_name": payload.model_name,
            "limit": payload.limit_per_list or 100,
        }
        where = [
            "manufacturer = :manufacturer",
            "model_name = :model_name",
            "configuration IS NOT NULL AND configuration <> ''",
        ]
        configurations_sql = f"""
            SELECT DISTINCT configuration
            FROM {bess_table}
            WHERE {' AND '.join(where)}
            ORDER BY configuration
            LIMIT :limit
        """
        result = db.execute(text(configurations_sql), params)
        response["configurations"] = [row[0] for row in result.fetchall()]

    # Spec (only if all three provided)
    if payload.manufacturer and payload.model_name and payload.configuration:
        params = {
            "manufacturer": payload.manufacturer,
            "model_name": payload.model_name,
            "configuration": payload.configuration,
        }
        spec_sql = f"""
            SELECT
              manufacturer,
              model_name,
              configuration,
              energy_per_bess_container_kwh,
              "round_trip_efficiency_%" AS round_trip_efficiency_pct,
              width_mm,
              depth_mm,
              height_mm
            FROM {bess_table}
            WHERE manufacturer = :manufacturer
              AND model_name = :model_name
              AND configuration = :configuration
            LIMIT 1
        """
        row = db.execute(text(spec_sql), params).mappings().first()
        if row:
            response["spec"] = BessSpec(
                manufacturer=row.get("manufacturer"),
                model_name=row.get("model_name"),
                configuration=row.get("configuration"),
                energy_per_bess_container_kwh=(
                    float(row["energy_per_bess_container_kwh"])
                    if row.get("energy_per_bess_container_kwh") is not None
                    else None
                ),
                round_trip_efficiency_pct=(
                    float(row["round_trip_efficiency_pct"])
                    if row.get("round_trip_efficiency_pct") is not None
                    else None
                ),
                width_mm=float(row["width_mm"]) if row.get("width_mm") is not None else None,
                depth_mm=float(row["depth_mm"]) if row.get("depth_mm") is not None else None,
                height_mm=float(row["height_mm"]) if row.get("height_mm") is not None else None,
            )

    return response
