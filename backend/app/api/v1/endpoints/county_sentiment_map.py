"""Authenticated APIs for the county sentiment map explorer."""

from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.services.csa_analysis_map import (
    CsaMapParamError,
    fetch_county_outline,
    fetch_county_windows,
    fetch_map_geojson,
    fetch_sentiment_stats,
    fetch_state_rankings,
    identify_county,
    normalize_csa_type,
    normalize_time_window,
    search_counties,
)
from app.services.logging_service import log_api_request

router = APIRouter()


class SentimentCount(BaseModel):
    sentiment: Optional[str] = None
    count: int = 0


class MapStatsResponse(BaseModel):
    type: str
    time_window: str
    counts: List[SentimentCount]
    total: int


class CountySearchHit(BaseModel):
    state_name: str
    county_name: str
    label: str
    lat: Optional[float] = None
    lng: Optional[float] = None


class CountySearchResponse(BaseModel):
    results: List[CountySearchHit]


class CountyWindowPayload(BaseModel):
    time_window: str
    sentiment: Optional[str] = None
    overall_sentiment: Optional[str] = None
    summary: Optional[str] = None
    notice: Optional[str] = None
    articles: Optional[Any] = None
    collected_at: Optional[str] = None


class CountyDetailResponse(BaseModel):
    state_name: str
    county_name: str
    type: str
    overall_sentiment: Optional[str] = None
    label: str
    windows: List[CountyWindowPayload]
    geometry: Optional[Any] = None


class IdentifyFeature(BaseModel):
    state_name: str
    county_name: str
    type: str
    time_window: str
    sentiment: Optional[str] = None
    overall_sentiment: Optional[str] = None
    notice: Optional[str] = None
    label: str


class IdentifyResponse(BaseModel):
    feature: Optional[IdentifyFeature] = None


class StateRank(BaseModel):
    state_name: str
    label: str
    positive: int
    neutral: int
    negative: int
    limited: int = 0
    excluded: int = 0
    total: int
    score: float
    positive_share: float = 0


class StateRankingResponse(BaseModel):
    type: str
    time_window: str
    results: List[StateRank]


def _parse_type_window(type_value: Optional[str], window_value: Optional[str]) -> tuple[str, str]:
    try:
        return normalize_csa_type(type_value), normalize_time_window(window_value)
    except CsaMapParamError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/map/stats", response_model=MapStatsResponse)
@log_api_request("GET", "/api/v1/county-sentiment/map/stats")
async def get_map_stats(
    type: str = Query("solar"),
    time_window: str = Query("3 months"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    project_type, window = _parse_type_window(type, time_window)
    rows = fetch_sentiment_stats(db, project_type, window)
    counts = [SentimentCount(sentiment=r.get("sentiment"), count=int(r.get("count") or 0)) for r in rows]
    return MapStatsResponse(
        type=project_type,
        time_window=window,
        counts=counts,
        total=sum(c.count for c in counts),
    )


@router.get("/map/state-rankings", response_model=StateRankingResponse)
@log_api_request("GET", "/api/v1/county-sentiment/map/state-rankings")
async def get_state_rankings(
    type: str = Query("solar"),
    time_window: str = Query("3 months"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    project_type, window = _parse_type_window(type, time_window)
    rows = fetch_state_rankings(db, project_type, window)
    return StateRankingResponse(
        type=project_type,
        time_window=window,
        results=[StateRank(**row) for row in rows],
    )


@router.get("/map/search", response_model=CountySearchResponse)
@log_api_request("GET", "/api/v1/county-sentiment/map/search")
async def search_map_counties(
    q: str = Query(..., min_length=2, max_length=80),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    hits = search_counties(db, q)
    return CountySearchResponse(
        results=[
            CountySearchHit(
                state_name=h["state_name"],
                county_name=h["county_name"],
                label=h["label"],
                lat=h.get("lat"),
                lng=h.get("lng"),
            )
            for h in hits
        ]
    )


@router.get("/map/county", response_model=CountyDetailResponse)
@log_api_request("GET", "/api/v1/county-sentiment/map/county")
async def get_map_county(
    state: str = Query(..., min_length=2),
    county: str = Query(..., min_length=2),
    type: str = Query("solar"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    try:
        project_type = normalize_csa_type(type)
    except CsaMapParamError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    header, windows = fetch_county_windows(db, state, county, project_type)
    if not header:
        raise HTTPException(status_code=404, detail="No sentiment data for that county.")
    return CountyDetailResponse(
        state_name=header["state_name"],
        county_name=header["county_name"],
        type=header["type"],
        overall_sentiment=header.get("overall_sentiment"),
        label=header["label"],
        windows=[
            CountyWindowPayload(
                time_window=w.get("time_window") or "",
                sentiment=w.get("sentiment"),
                overall_sentiment=w.get("overall_sentiment"),
                summary=w.get("summary"),
                notice=w.get("notice"),
                articles=w.get("articles"),
                collected_at=w.get("collected_at"),
            )
            for w in windows
        ],
        geometry=fetch_county_outline(db, state, county, project_type),
    )


@router.get("/map/geojson")
@log_api_request("GET", "/api/v1/county-sentiment/map/geojson")
async def get_map_geojson(
    type: str = Query("solar"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    try:
        project_type = normalize_csa_type(type)
    except CsaMapParamError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return fetch_map_geojson(db, project_type)


@router.get("/map/identify", response_model=IdentifyResponse)
@log_api_request("GET", "/api/v1/county-sentiment/map/identify")
async def identify_map_county(
    lng: float = Query(..., ge=-180, le=180),
    lat: float = Query(..., ge=-90, le=90),
    type: str = Query("solar"),
    time_window: str = Query("3 months"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    del current_user
    project_type, window = _parse_type_window(type, time_window)
    hit = identify_county(db, lng, lat, project_type, window)
    if not hit:
        return IdentifyResponse(feature=None)
    return IdentifyResponse(feature=IdentifyFeature(**hit))
