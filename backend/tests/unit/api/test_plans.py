"""Unit tests for public plan configuration routes."""

from unittest.mock import AsyncMock, patch

import pytest

from app.models.plan_config import PlanConfig, PlanFeature


@pytest.mark.asyncio
async def test_get_all_plans_returns_list(async_client):
    mock_plan = PlanConfig(
        planId="premium",
        planName="Premium",
        planType="premium",
        price=9900,
        priceDisplay="$99",
        priceDetail="",
        period="year",
        creditsIncluded=10,
        creditTopUpPrice=2500,
        reportPrice=99900,
        features=[PlanFeature(text="Feature", included=True)],
        memberLimit=5,
        reportLimit=100,
        isActive=True,
        isRecommended=True,
        description="Test plan",
    )

    with patch(
        "app.api.v1.endpoints.plans.plan_config_service.get_all_plans",
        new=AsyncMock(return_value=[mock_plan]),
    ):
        response = await async_client.get("/api/v1/plans/plans")

    assert response.status_code == 200
    body = response.json()
    assert body[0]["planId"] == "premium"


@pytest.mark.asyncio
async def test_get_plan_not_found(async_client):
    with patch(
        "app.api.v1.endpoints.plans.plan_config_service.get_plan_config",
        new=AsyncMock(return_value=None),
    ):
        response = await async_client.get("/api/v1/plans/plans/unknown-plan")

    assert response.status_code == 404
