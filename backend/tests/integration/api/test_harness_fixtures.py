"""Smoke tests that shared fixtures wire correctly."""

import pytest


@pytest.mark.asyncio
async def test_minimal_app_root(minimal_async_client):
    response = await minimal_async_client.get("/")
    assert response.status_code == 200
    assert "EPSA" in response.text


def test_mock_redis_is_isolated(mock_redis):
    mock_redis.get.return_value = "ok"
    assert mock_redis.get("key") == "ok"


def test_mock_stripe_webhook(mock_stripe):
    event = mock_stripe.Webhook.construct_event(b"{}", "sig", "secret")
    assert event["type"] == "checkout.session.completed"


def test_db_session_executes_sql(db_session):
    from sqlalchemy import text

    value = db_session.execute(text("SELECT 1")).scalar()
    assert value == 1


@pytest.mark.asyncio
async def test_authenticated_client_uses_override(minimal_async_client, mock_current_user):
    response = await minimal_async_client.get("/whoami")
    assert response.status_code == 200
    assert response.json()["userId"] == mock_current_user.userId
