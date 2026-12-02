"""Unit tests for hurricane tile proxy routes."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest


@pytest.mark.asyncio
async def test_hurricane_tile_returns_protobuf_on_success(async_client):
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.content = b"\x1a\x00protobuf"

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(return_value=mock_response)
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("app.api.v1.endpoints.hurricane_proxy.cache_service") as mock_cache, patch(
        "app.api.v1.endpoints.hurricane_proxy.httpx.AsyncClient", return_value=mock_client
    ):
        mock_cache.get_bytes.return_value = None
        response = await async_client.get("/api/v1/hurricane/tiles/5/10/20.pbf")

    assert response.status_code == 200
    assert response.content == b"\x1a\x00protobuf"
    mock_cache.set_bytes.assert_called()


@pytest.mark.asyncio
async def test_hurricane_tile_serves_cached_bytes_without_noaa(async_client):
    with patch("app.api.v1.endpoints.hurricane_proxy.cache_service") as mock_cache, patch(
        "app.api.v1.endpoints.hurricane_proxy.httpx.AsyncClient"
    ) as mock_client_cls:
        mock_cache.get_bytes.return_value = b"cached-pbf"
        response = await async_client.get("/api/v1/hurricane/tiles/5/10/20.pbf")

    assert response.status_code == 200
    assert response.content == b"cached-pbf"
    mock_client_cls.assert_not_called()


@pytest.mark.asyncio
async def test_hurricane_tile_timeout_returns_504(async_client):
    import httpx

    mock_client = AsyncMock()
    mock_client.get = AsyncMock(side_effect=httpx.TimeoutException("timeout"))
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)

    with patch("app.api.v1.endpoints.hurricane_proxy.cache_service") as mock_cache, patch(
        "app.api.v1.endpoints.hurricane_proxy.httpx.AsyncClient", return_value=mock_client
    ):
        mock_cache.get_bytes.return_value = None
        response = await async_client.get("/api/v1/hurricane/tiles/1/2/3.pbf")

    assert response.status_code == 504


@pytest.mark.asyncio
async def test_hurricane_tile_requires_authentication(app, db_session):
    from app.core.auth import get_current_user
    from httpx import ASGITransport, AsyncClient

    app.dependency_overrides.pop(get_current_user, None)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/hurricane/tiles/1/2/3.pbf")

    assert response.status_code == 401
