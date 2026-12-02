"""Unit tests for county sentiment map explorer params and routes."""

from unittest.mock import patch

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api.v1.endpoints.county_sentiment_map import router as map_router
from app.services.csa_analysis_map import (
    CsaMapParamError,
    normalize_csa_type,
    normalize_time_window,
)
from tests.conftest import _apply_auth_and_db_overrides


def test_normalize_csa_type_aliases():
    assert normalize_csa_type("solar") == "Solar"
    assert normalize_csa_type("BESS") == "BESS"
    assert normalize_csa_type("datacenter") == "Datacentre"
    assert normalize_csa_type("Datacentre") == "Datacentre"


def test_normalize_csa_type_rejects_unknown():
    with pytest.raises(CsaMapParamError):
        normalize_csa_type("wind")


def test_normalize_time_window_aliases():
    assert normalize_time_window("3m") == "3 months"
    assert normalize_time_window("6 months") == "6 months"
    assert normalize_time_window("3y") == "3 years"


def test_normalize_time_window_rejects_unknown():
    with pytest.raises(CsaMapParamError):
        normalize_time_window("1 year")


@pytest.fixture
def map_app(mock_current_user, db_session):
    app = FastAPI()
    app.include_router(map_router, prefix="/api/v1/county-sentiment")
    _apply_auth_and_db_overrides(app, mock_current_user, db_session)
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def map_client(map_app):
    transport = ASGITransport(app=map_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.asyncio
async def test_stats_returns_counts(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_sentiment_stats",
        return_value=[{"sentiment": "Positive", "count": 10}, {"sentiment": "Neutral", "count": 5}],
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/stats",
            params={"type": "solar", "time_window": "3 months"},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["type"] == "Solar"
    assert body["total"] == 15
    assert body["counts"][0]["sentiment"] == "Positive"


@pytest.mark.asyncio
async def test_stats_rejects_bad_type(map_client):
    response = await map_client.get(
        "/api/v1/county-sentiment/map/stats",
        params={"type": "wind"},
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_county_includes_outline(map_client):
    header = {
        "state_name": "nevada",
        "county_name": "nye",
        "type": "Solar",
        "overall_sentiment": "Negative",
        "label": "Nye County, Nevada",
    }
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_county_windows",
        return_value=(header, [{"time_window": "3 months", "sentiment": "Positive"}]),
    ), patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_county_outline",
        return_value={"type": "Polygon", "coordinates": []},
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/county",
            params={"state": "nevada", "county": "nye", "type": "solar"},
        )
    assert response.status_code == 200
    assert response.json()["geometry"]["type"] == "Polygon"


@pytest.mark.asyncio
async def test_county_404(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_county_windows",
        return_value=(None, []),
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/county",
            params={"state": "alabama", "county": "nowhere", "type": "solar"},
        )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_identify_empty_feature(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.identify_county",
        return_value=None,
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/identify",
            params={"lng": -86.5, "lat": 32.5, "type": "bess", "time_window": "6m"},
        )
    assert response.status_code == 200
    assert response.json()["feature"] is None


@pytest.mark.asyncio
async def test_geojson_returns_collection(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_map_geojson",
        return_value={"type": "FeatureCollection", "features": []},
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/geojson",
            params={"type": "solar"},
        )
    assert response.status_code == 200
    assert response.json()["type"] == "FeatureCollection"


@pytest.mark.asyncio
async def test_state_rankings_maps_results(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.fetch_state_rankings",
        return_value=[
            {
                "state_name": "nevada",
                "label": "Nevada",
                "positive": 10,
                "neutral": 2,
                "negative": 1,
                "total": 13,
                "score": 84.6,
            }
        ],
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/state-rankings",
            params={"type": "solar", "time_window": "3 months"},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["type"] == "Solar"
    assert body["results"][0]["label"] == "Nevada"


@pytest.mark.asyncio
async def test_search_maps_results(map_client):
    with patch(
        "app.api.v1.endpoints.county_sentiment_map.search_counties",
        return_value=[
            {
                "state_name": "alabama",
                "county_name": "autauga",
                "label": "Autauga County, Alabama",
                "lat": 32.5,
                "lng": -86.5,
            }
        ],
    ):
        response = await map_client.get(
            "/api/v1/county-sentiment/map/search",
            params={"q": "aut"},
        )
    assert response.status_code == 200
    assert response.json()["results"][0]["county_name"] == "autauga"
