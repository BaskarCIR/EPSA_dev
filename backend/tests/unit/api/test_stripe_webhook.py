"""Unit tests for Stripe webhook route."""

from unittest.mock import AsyncMock, patch

import pytest


@pytest.mark.asyncio
async def test_webhook_missing_signature_returns_400(async_client):
    response = await async_client.post("/api/v1/stripe/webhook", content=b"{}")
    assert response.status_code == 400
    assert "signature" in response.json()["detail"].lower()


@pytest.mark.asyncio
async def test_webhook_valid_signature_returns_success(async_client):
    event = {
        "type": "checkout.session.completed",
        "data": {"object": {"id": "cs_test"}},
    }

    with patch(
        "app.api.v1.endpoints.stripe.stripe_service.verify_webhook_signature",
        return_value=event,
    ):
        with patch(
            "app.api.v1.endpoints.stripe.handle_checkout_completed",
            new=AsyncMock(),
        ):
            response = await async_client.post(
                "/api/v1/stripe/webhook",
                content=b"{}",
                headers={"Stripe-Signature": "test_sig"},
            )

    assert response.status_code == 200
    assert response.json()["event_type"] == "checkout.session.completed"
