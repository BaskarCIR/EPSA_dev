from unittest.mock import patch

import pytest

from app.api.dependencies import check_superadmin


@pytest.mark.asyncio
async def test_entitlements_me_returns_notice_only(async_client):
    payload = {
        "planType": "basic",
        "showNotice": True,
        "showLaunchDiscount": False,
        "notice": {"id": "plan_change_2026_09_28", "title": "Update", "body": "Body", "ctaUrl": "/upgrade", "ctaLabel": "Upgrade now"},
    }
    with patch(
        "app.api.v1.endpoints.entitlements.entitlement_service.resolve_notice_for_user",
        return_value=payload,
    ):
        response = await async_client.get("/api/v1/entitlements/me")

    assert response.status_code == 200
    body = response.json()
    assert body["showNotice"] is True
    assert "omissionEmails" not in body
    assert body["notice"]["ctaUrl"] == "/upgrade"


@pytest.mark.asyncio
async def test_dismiss_uses_current_user(async_client, mock_current_user):
    with patch(
        "app.api.v1.endpoints.entitlements.entitlement_service.dismiss_notice"
    ) as dismiss:
        response = await async_client.post(
            "/api/v1/entitlements/notices/plan_change_2026_09_28/dismiss"
        )

    assert response.status_code == 200
    dismiss.assert_called_once_with(mock_current_user.userId)


@pytest.mark.asyncio
async def test_admin_add_omission_requires_superadmin(async_client):
    response = await async_client.post(
        "/api/v1/admin/plan-notices/plan_change_2026_09_28/omissions",
        json={"email": "tester@example.com"},
    )
    assert response.status_code in (403, 404)


@pytest.mark.asyncio
async def test_admin_add_omission_as_superadmin(app, async_client, mock_current_user):
    async def _admin():
        return mock_current_user

    app.dependency_overrides[check_superadmin] = _admin
    try:
        with patch(
            "app.api.v1.endpoints.admin_plan_notices.entitlement_service.add_omission",
            return_value={"id": "email:tester@example.com", "kind": "email", "value": "tester@example.com", "created": True},
        ):
            response = await async_client.post(
                "/api/v1/admin/plan-notices/plan_change_2026_09_28/omissions",
                json={"email": "tester@example.com"},
            )
        assert response.status_code == 200
        assert response.json()["value"] == "tester@example.com"
    finally:
        app.dependency_overrides.pop(check_superadmin, None)
