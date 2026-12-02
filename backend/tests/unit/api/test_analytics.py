"""Unit tests for analytics routes."""

import pytest


@pytest.mark.asyncio
async def test_analytics_metrics_forbidden_for_non_superadmin(async_client):
    response = await async_client.get("/api/v1/analytics/metrics")
    assert response.status_code == 403
