"""Unit tests for legacy report storage access checks."""

from unittest.mock import AsyncMock, patch

import pytest

from app.models.user import User, UserRole
from app.services.storage_access import can_read_legacy_report_file


def _user(*, user_id="u1", org_id="org-1", role=None):
    return User(
        userId=user_id,
        email="user@example.com",
        firstName="A",
        lastName="B",
        isActive=True,
        organizationId=org_id,
        role=role,
    )


@pytest.mark.asyncio
async def test_superadmin_can_read_any_legacy_report():
    user = _user(role=UserRole.SUPERADMIN)
    allowed = await can_read_legacy_report_file(user, "any.pdf")
    assert allowed is True


@pytest.mark.asyncio
async def test_owner_can_read_legacy_report():
    user = _user(user_id="owner-1")
    with patch(
        "app.services.storage_access.DatabaseService.query_documents",
        new=AsyncMock(return_value=[{"createdBy": "owner-1", "organizationId": "org-1"}]),
    ):
        allowed = await can_read_legacy_report_file(user, "owner.pdf")
    assert allowed is True


@pytest.mark.asyncio
async def test_org_member_can_read_legacy_report():
    user = _user(user_id="member-1", org_id="org-9")
    with patch(
        "app.services.storage_access.DatabaseService.query_documents",
        new=AsyncMock(
            return_value=[{"createdBy": "other-user", "organizationId": "org-9"}]
        ),
    ):
        allowed = await can_read_legacy_report_file(user, "shared.pdf")
    assert allowed is True


@pytest.mark.asyncio
async def test_denies_when_no_firestore_report_record():
    user = _user()
    with patch(
        "app.services.storage_access.DatabaseService.query_documents",
        new=AsyncMock(return_value=[]),
    ):
        allowed = await can_read_legacy_report_file(user, "missing.pdf")
    assert allowed is False


@pytest.mark.asyncio
async def test_denies_other_org_user():
    user = _user(user_id="outsider", org_id="org-b")
    with patch(
        "app.services.storage_access.DatabaseService.query_documents",
        new=AsyncMock(
            return_value=[{"createdBy": "owner", "organizationId": "org-a"}]
        ),
    ):
        allowed = await can_read_legacy_report_file(user, "private.pdf")
    assert allowed is False
