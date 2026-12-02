"""Unit tests for authenticated geoprocessing tile proxies."""

import pytest


@pytest.mark.asyncio
async def test_reportall_tiles_require_authentication(app, db_session):
    pytest.importorskip("geopandas")
    from app.core.auth import get_current_user
    from httpx import ASGITransport, AsyncClient

    app.dependency_overrides.pop(get_current_user, None)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/geoprocessing/secure-reportall-tiles/14/1/1")

    assert response.status_code == 401


@pytest.mark.asyncio
async def test_zoneomics_tiles_require_authentication(app, db_session):
    pytest.importorskip("geopandas")
    from app.core.auth import get_current_user
    from httpx import ASGITransport, AsyncClient

    app.dependency_overrides.pop(get_current_user, None)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.get("/api/v1/geoprocessing/secure-zoneomics-tiles/15/1/1")

    assert response.status_code == 401
