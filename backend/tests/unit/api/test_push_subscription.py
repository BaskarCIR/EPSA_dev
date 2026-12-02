"""Unit tests for push subscription routes."""

from unittest.mock import patch

import pytest


@pytest.mark.asyncio
async def test_get_push_subscription_returns_payload(async_client):
    with patch(
        "app.api.v1.endpoints.push_subscription.push_svc.get_subscription_state",
        return_value=(True, ["token-a"]),
    ):
        response = await async_client.get("/api/v1/user/me/push-subscription")

    assert response.status_code == 200
    body = response.json()
    assert body["enabled"] is True
    assert body["token_count"] == 1
