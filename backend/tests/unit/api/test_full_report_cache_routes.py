"""Unit tests for full-report cache management routes."""

from unittest.mock import patch

import pytest

from app.api.dependencies import check_superadmin


@pytest.mark.asyncio
async def test_invalidate_report_cache(async_client):
    with patch(
        "app.api.v1.endpoints.full_report_data.require_project_access",
    ), patch(
        "app.api.v1.endpoints.full_report_data.cache_service.clear_pattern",
        return_value=3,
    ):
        response = await async_client.delete("/api/v1/full-report-data/cache/proj-123")

    assert response.status_code == 200
    body = response.json()
    assert body["deleted_count"] == 3
    assert "proj-123" in body["message"]


@pytest.mark.asyncio
async def test_cache_status_returns_stats_to_a_superadmin(app, async_client, mock_current_user):
    async def _admin():
        return mock_current_user

    app.dependency_overrides[check_superadmin] = _admin
    try:
        with patch(
            "app.api.v1.endpoints.full_report_data.cache_service.get_stats",
            return_value={"redis_available": False, "keys": 0},
        ):
            response = await async_client.get("/api/v1/full-report-data/cache/status")
    finally:
        app.dependency_overrides.pop(check_superadmin, None)

    assert response.status_code == 200
    assert response.json()["cache_stats"]["redis_available"] is False


@pytest.mark.asyncio
async def test_cache_status_is_refused_to_a_regular_user(async_client):
    with patch(
        "app.api.v1.endpoints.full_report_data.cache_service.get_stats",
    ) as get_stats:
        response = await async_client.get("/api/v1/full-report-data/cache/status")

    assert response.status_code == 403
    get_stats.assert_not_called()
