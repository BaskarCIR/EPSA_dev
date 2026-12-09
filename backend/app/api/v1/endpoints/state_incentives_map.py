"""Authenticated APIs for the State Energy Incentives map layer."""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.services.logging_service import log_api_request
from app.services.state_incentives_map import (
    StateIncentivesParamError,
    fetch_incentives_geojson,
    fetch_state_programs,
    normalize_state_code,
    resolve_technologies,
)

router = APIRouter()

# The map-panel key of this layer; it belongs to the Market Intelligence pack.
INCENTIVES_LAYER_KEY = "incentives"


def incentives_pack_user(current_user: User = Depends(get_current_user)) -> User:
    """The signed-in user, or 403 when a Basic org has not bought the pack that holds this layer."""
    from app.core import layer_packs as lp
    from app.services.layer_pack_service import layer_pack_service

    denied = layer_pack_service.denied_packs_for_layer_keys(
        organization_id=getattr(current_user, "organizationId", None),
        layer_keys=[INCENTIVES_LAYER_KEY],
    )
    if denied:
        raise HTTPException(
            status_code=403,
            detail={
                "error": "layer_pack_required",
                "message": "This layer is part of a paid layer pack.",
                "requiredPacks": denied,
                "packNames": [lp.PACK_NAMES[pack] for pack in denied],
            },
        )
    return current_user


class IncentiveProgram(BaseModel):
    name: Optional[str] = None
    technology: str
    incentive_type: Optional[str] = None
    status: Optional[str] = None
    website: Optional[str] = None
    # Every table column except state_name, in table order, and the full raw_data object.
    columns: Dict[str, Any] = {}
    raw_data: Dict[str, Any] = {}


class StatePrograms(BaseModel):
    state_code: str
    state_name: Optional[str] = None
    technologies: List[str]
    programs: List[IncentiveProgram]
    message: Optional[str] = None


def _technologies(
    technology: Optional[List[str]], project_type: Optional[str], project_components: Optional[List[str]]
) -> List[str]:
    try:
        return resolve_technologies(technology, project_type, project_components)
    except StateIncentivesParamError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/map/geojson")
@log_api_request("GET", "/api/v1/state-incentives/map/geojson")
async def get_incentives_geojson(
    technology: Optional[List[str]] = Query(None, description="solar and/or bess"),
    project_type: Optional[str] = Query(None),
    project_components: Optional[List[str]] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(incentives_pack_user),
):
    del current_user
    return fetch_incentives_geojson(db, _technologies(technology, project_type, project_components))


@router.get("/map/programs", response_model=StatePrograms)
@log_api_request("GET", "/api/v1/state-incentives/map/programs")
async def get_state_programs(
    state: str = Query(..., description="Two-letter state code"),
    technology: Optional[List[str]] = Query(None, description="solar and/or bess"),
    project_type: Optional[str] = Query(None),
    project_components: Optional[List[str]] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(incentives_pack_user),
):
    del current_user
    technologies = _technologies(technology, project_type, project_components)
    try:
        state_code = normalize_state_code(state)
    except StateIncentivesParamError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return fetch_state_programs(db, state_code, technologies)
