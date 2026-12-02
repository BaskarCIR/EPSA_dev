"""Integration smoke tests for authenticated GeoServer proxy wiring."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI, Response
from httpx import ASGITransport, AsyncClient

from app.api.v1.endpoints.geoserver_proxy import router as geoserver_router
from tests.conftest import _apply_auth_and_db_overrides

pytestmark = pytest.mark.integration


@pytest.fixture
def geoserver_integration_app(mock_current_user, db_session):
    app = FastAPI(title="GeoServer Integration")
    app.include_router(geoserver_router, prefix="/api/v1/geoserver")
    _apply_auth_and_db_overrides(app, mock_current_user, db_session)
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def geoserver_integration_client(geoserver_integration_app):
    transport = ASGITransport(app=geoserver_integration_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.asyncio
async def test_geoserver_wms_proxy_smoke(geoserver_integration_client):
    upstream = Response(content=b"PNG", status_code=200, media_type="image/png")

    with patch(
        "app.api.v1.endpoints.geoserver_proxy.geoserver_service.proxy_get",
        new=AsyncMock(return_value=upstream),
    ) as proxy_get:
        response = await geoserver_integration_client.get(
            "/api/v1/geoserver/epsa/wms",
            params={
                "SERVICE": "WMS",
                "REQUEST": "GetMap",
                "LAYERS": "epsa:state_boundary",
            },
        )

    assert response.status_code == 200
    assert response.content == b"PNG"
    proxy_get.assert_awaited_once()
    workspace, service, params = proxy_get.await_args.args
    assert workspace == "epsa"
    assert service == "wms"
    assert params["SERVICE"] == "WMS"
    assert params["REQUEST"] == "GetMap"


@pytest.mark.asyncio
async def test_full_app_openapi_lists_geoserver_routes(async_client):
    pytest.importorskip("geopandas")
    response = await async_client.get("/openapi.json")
    assert response.status_code == 200
    paths = response.json().get("paths", {})
    assert "/api/v1/geoserver/verify" in paths
    assert "/api/v1/geoserver/epsa/wfs" in paths
    assert "/api/v1/geoserver/epsa/wms" in paths
    assert "/api/v1/geoserver/epsa/ows" in paths


@pytest.mark.asyncio
async def test_full_app_geoserver_verify_smoke(async_client):
    pytest.importorskip("geopandas")
    response = await async_client.get("/api/v1/geoserver/verify")
    assert response.status_code == 200
