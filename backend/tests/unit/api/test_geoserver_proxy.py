"""Unit tests for authenticated GeoServer proxy routes."""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import FastAPI, Response
from httpx import ASGITransport, AsyncClient

from app.api.v1.endpoints.geoserver_proxy import router as geoserver_router
from tests.conftest import _apply_auth_and_db_overrides


@pytest.fixture
def geoserver_app(mock_current_user, db_session):
    app = FastAPI(title="GeoServer Proxy Test")
    app.include_router(geoserver_router, prefix="/api/v1/geoserver")
    _apply_auth_and_db_overrides(app, mock_current_user, db_session)
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
def geoserver_app_no_auth(db_session):
    from app.core.database import get_db

    app = FastAPI(title="GeoServer Proxy Unauth Test")
    app.include_router(geoserver_router, prefix="/api/v1/geoserver")

    def _override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = _override_get_db
    yield app
    app.dependency_overrides.clear()


@pytest.fixture
async def geoserver_client(geoserver_app):
    transport = ASGITransport(app=geoserver_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.fixture
async def geoserver_client_no_auth(geoserver_app_no_auth):
    transport = ASGITransport(app=geoserver_app_no_auth)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.asyncio
async def test_verify_returns_200_when_authenticated(geoserver_client):
    response = await geoserver_client.get("/api/v1/geoserver/verify")
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_verify_requires_authentication(geoserver_client_no_auth):
    response = await geoserver_client_no_auth.get("/api/v1/geoserver/verify")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_proxy_wfs_returns_upstream_payload(geoserver_client):
    mock_response = Response(
        content=b'{"features":[]}',
        status_code=200,
        media_type="application/json",
    )

    with patch(
        "app.api.v1.endpoints.geoserver_proxy.geoserver_service.proxy_get",
        new=AsyncMock(return_value=mock_response),
    ) as proxy_get:
        response = await geoserver_client.get(
            "/api/v1/geoserver/epsa/wfs",
            params={"service": "WFS", "request": "GetFeature", "typeName": "epsa:brownfields"},
        )

    assert response.status_code == 200
    proxy_get.assert_awaited_once()
    assert proxy_get.await_args.args[0] == "epsa"
    assert proxy_get.await_args.args[1] == "wfs"


@pytest.mark.asyncio
async def test_proxy_ows_requires_authentication(geoserver_client_no_auth):
    response = await geoserver_client_no_auth.get(
        "/api/v1/geoserver/epsa/ows",
        params={"service": "WFS", "request": "GetFeature"},
    )
    assert response.status_code == 401


# --- Basic-plan layer pack gating -------------------------------------------
#
# The decision itself is covered in tests/unit/services/test_layer_pack_service.py.
# Here we only check that the routes feed it the right layer names and translate a
# denial into a 403.

DENY_EXPLORER = "app.api.v1.endpoints.geoserver_proxy.layer_pack_service.denied_packs_for_geoserver_layers"


@pytest.mark.asyncio
async def test_verify_reads_layers_from_the_original_uri(geoserver_client):
    with patch(DENY_EXPLORER, return_value=[]) as denied:
        response = await geoserver_client.get(
            "/api/v1/geoserver/verify",
            headers={"X-Original-URI": "/geoserver/epsa/wms?LAYERS=epsa:wetland&BBOX=1,2,3,4"},
        )

    assert response.status_code == 200
    assert denied.call_args.kwargs["layer_names"] == ["epsa:wetland"]


@pytest.mark.asyncio
async def test_verify_rejects_a_layer_the_org_has_not_bought(geoserver_client):
    with patch(DENY_EXPLORER, return_value=["explorer"]):
        response = await geoserver_client.get(
            "/api/v1/geoserver/verify",
            headers={"X-Original-URI": "/geoserver/epsa/wms?LAYERS=epsa:wetland"},
        )

    assert response.status_code == 403
    detail = response.json()["detail"]
    assert detail["error"] == "layer_pack_required"
    assert detail["requiredPacks"] == ["explorer"]
    assert detail["packNames"] == ["Explorer"]


@pytest.mark.asyncio
async def test_verify_without_the_header_is_allowed(geoserver_client):
    """Older nginx configs send no X-Original-URI; authentication alone still applies."""
    with patch(DENY_EXPLORER, return_value=["explorer"]) as denied:
        response = await geoserver_client.get("/api/v1/geoserver/verify")

    assert response.status_code == 200
    denied.assert_not_called()


@pytest.mark.asyncio
async def test_proxy_wfs_blocks_a_denied_type_name(geoserver_client):
    with patch(DENY_EXPLORER, return_value=["infrastructure"]):
        with patch(
            "app.api.v1.endpoints.geoserver_proxy.geoserver_service.proxy_get",
            new=AsyncMock(),
        ) as proxy_get:
            response = await geoserver_client.get(
                "/api/v1/geoserver/epsa/wfs",
                params={"service": "WFS", "typeName": "epsa:us_powerplant"},
            )

    assert response.status_code == 403
    proxy_get.assert_not_awaited()


@pytest.mark.asyncio
async def test_proxy_wms_passes_requested_layers_to_the_gate(geoserver_client):
    mock_response = Response(content=b"tile", status_code=200, media_type="image/png")

    with patch(DENY_EXPLORER, return_value=[]) as denied:
        with patch(
            "app.api.v1.endpoints.geoserver_proxy.geoserver_service.proxy_get",
            new=AsyncMock(return_value=mock_response),
        ):
            response = await geoserver_client.get(
                "/api/v1/geoserver/epsa/wms",
                params={"SERVICE": "WMS", "LAYERS": "epsa:csa_bess,epsa:csa_dc"},
            )

    assert response.status_code == 200
    assert denied.call_args.kwargs["layer_names"] == ["epsa:csa_bess", "epsa:csa_dc"]


@pytest.mark.asyncio
async def test_verify_checks_the_type_behind_a_feature_id(geoserver_client):
    with patch(DENY_EXPLORER, return_value=["explorer"]) as denied:
        response = await geoserver_client.get(
            "/api/v1/geoserver/verify",
            headers={"X-Original-URI": "/geoserver/epsa/wfs?request=GetFeature&featureId=wetland.1"},
        )

    assert response.status_code == 403
    assert denied.call_args.kwargs["layer_names"] == ["wetland"]


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/v1/geoserver/epsa/wms", "/api/v1/geoserver/epsa/ows"])
async def test_proxy_refuses_sld_without_calling_geoserver(geoserver_client, path):
    with patch(DENY_EXPLORER, return_value=[]):
        with patch(
            "app.api.v1.endpoints.geoserver_proxy.geoserver_service.proxy_get",
            new=AsyncMock(),
        ) as proxy_get:
            response = await geoserver_client.get(
                path, params={"REQUEST": "GetMap", "SLD_BODY": "<StyledLayerDescriptor/>"},
            )

    assert response.status_code == 403
    assert response.json()["detail"]["error"] == "unsupported_parameter"
    proxy_get.assert_not_awaited()


@pytest.mark.asyncio
async def test_verify_refuses_a_wfs_resource_id_without_a_type(geoserver_client):
    response = await geoserver_client.get(
        "/api/v1/geoserver/verify",
        headers={"X-Original-URI": "/geoserver/epsa/wfs?request=GetFeature&resourceId=42"},
    )

    assert response.status_code == 403
    assert response.json()["detail"]["parameters"] == ["resourceid"]
