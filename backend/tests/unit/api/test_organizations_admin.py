"""Unit tests for organization admin routes (superadmin guard)."""

from unittest.mock import MagicMock, patch

import pytest


@pytest.mark.asyncio
async def test_add_org_admin_requires_superadmin(async_client, mock_current_user):
    user_doc = MagicMock()
    user_doc.exists = True
    user_doc.to_dict.return_value = {
        "role": "member",
        "email": mock_current_user.email,
    }

    mock_db = MagicMock()
    mock_db.collection.return_value.document.return_value.get.return_value = user_doc
    mock_db.collection.return_value.where.return_value.limit.return_value.stream.return_value = []

    with patch("app.api.dependencies.firestore.client", return_value=mock_db):
        response = await async_client.post(
            "/api/v1/organizations/org-1/admins/user-2",
        )

    assert response.status_code == 403
    assert "superadmin" in response.json()["detail"].lower()
