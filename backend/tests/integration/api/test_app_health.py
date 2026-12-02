"""Lightweight API integration smoke tests (ASGI, mocked auth/DB).

Requires full backend dependencies (geopandas, etc.) — same install as CI.
"""

import pytest

pytest.importorskip("geopandas")


@pytest.mark.asyncio
async def test_root_endpoint(async_client):
    response = await async_client.get("/")
    assert response.status_code == 200
    assert "EPSA" in response.text


@pytest.mark.asyncio
async def test_openapi_available_in_test_env(async_client):
    response = await async_client.get("/openapi.json")
    assert response.status_code == 200
    payload = response.json()
    assert payload.get("info", {}).get("title") == "EPSA Backend"
