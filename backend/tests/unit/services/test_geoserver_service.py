"""Unit tests for internal GeoServer HTTP client."""

from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi import Response

from app.services.geoserver_service import GeoServerService

# The Docker internal URL these tests assume, whatever the local .env sets.
GEOSERVER_INTERNAL_BASE = "http://geoserver:8080/geoserver"


@pytest.fixture(autouse=True)
def _internal_base(monkeypatch):
    monkeypatch.setattr("app.services.geoserver_service.GEOSERVER_INTERNAL_BASE", GEOSERVER_INTERNAL_BASE)


@pytest.mark.asyncio
async def test_proxy_get_forwards_query_params_to_internal_geoserver():
    svc = GeoServerService()
    upstream = MagicMock()
    upstream.status_code = 200
    upstream.content = b'{"type":"FeatureCollection","features":[]}'
    upstream.headers = {"content-type": "application/json"}

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=upstream)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    params = {
        "service": "WFS",
        "version": "2.0.0",
        "request": "GetFeature",
        "typeNames": "epsa:brownfields",
        "count": "1",
    }

    with patch("app.services.geoserver_service.httpx.AsyncClient", return_value=mock_client):
        response = await svc.proxy_get("epsa", "ows", params)

    mock_client.get.assert_awaited_once_with(
        f"{GEOSERVER_INTERNAL_BASE}/epsa/ows",
        params=params,
        headers={},
    )
    assert isinstance(response, Response)
    assert response.status_code == 200
    assert response.body == upstream.content
    assert response.media_type == "application/json"


def test_get_sync_calls_internal_wms():
    svc = GeoServerService()
    upstream = MagicMock()
    upstream.status_code = 200

    with patch("app.services.geoserver_service.httpx.Client") as client_cls:
        client = MagicMock()
        client.__enter__ = MagicMock(return_value=client)
        client.__exit__ = MagicMock(return_value=None)
        client.get.return_value = upstream
        client_cls.return_value = client

        response = svc.get_sync(
            "epsa",
            "wms",
            {"SERVICE": "WMS", "REQUEST": "GetMap", "LAYERS": "epsa:state_boundary"},
        )

    client.get.assert_called_once()
    called_url = client.get.call_args[0][0]
    assert called_url == f"{GEOSERVER_INTERNAL_BASE}/epsa/wms"
    assert response is upstream


def _calls(monkeypatch, internal_base, token):
    import asyncio

    from app.services import geoserver_service as gs

    monkeypatch.setattr(gs, "GEOSERVER_INTERNAL_BASE", internal_base)
    monkeypatch.setattr(gs, "GEOSERVER_PUBLIC_BASE", "https://epsa.app/geoserver")

    async def run():  # own task, own context, as each request or report job has
        gs.set_geoserver_user_token(token)
        with patch("app.services.geoserver_service.httpx.Client") as client_cls:
            client = client_cls.return_value.__enter__.return_value
            GeoServerService().get_sync("epsa", "wms", {"REQUEST": "GetMap"})
        return client.get.call_args

    return asyncio.run(run())


def test_inside_docker_the_internal_url_is_used_without_the_user_token(monkeypatch):
    call = _calls(monkeypatch, "http://geoserver:8080/geoserver", "Bearer user-jwt")
    assert call.args[0] == "http://geoserver:8080/geoserver/epsa/wms" and call.kwargs["headers"] == {}


def test_outside_docker_the_public_url_carries_the_user_jwt(monkeypatch):
    call = _calls(monkeypatch, "", "Bearer user-jwt")
    assert call.args[0] == "https://epsa.app/geoserver/epsa/wms"
    assert call.kwargs["headers"] == {"Authorization": "Bearer user-jwt"}


def test_outside_docker_without_a_user_token_nothing_is_sent(monkeypatch):
    import pytest

    with pytest.raises(RuntimeError):
        _calls(monkeypatch, "", None)
