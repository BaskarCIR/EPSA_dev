"""Unit tests for geoprocessing route validation."""

import pytest


@pytest.mark.asyncio
async def test_secure_parcel_search_requires_query_params(async_client):
    response = await async_client.get("/api/v1/geoprocessing/secure-parcel-search")
    assert response.status_code == 422
