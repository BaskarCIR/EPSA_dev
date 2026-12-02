"""Stored roles turn into permissions by exact match only.

A role is a plain string on users/{uid}. Lower-casing it before comparing let a
case variant of "superadmin" count as a superadmin, so parse_role matches the
exact stored values and treats anything else as the default role.
"""
import logging
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.security import HTTPAuthorizationCredentials

import app.core.auth as auth_module
from app.core.auth import parse_role
from app.models.user import UserRole


@pytest.mark.parametrize(
    "stored,expected",
    [
        ("superadmin", UserRole.SUPERADMIN),
        ("orgAdmin", UserRole.ORG_ADMIN),
        ("org_admin", UserRole.ORG_ADMIN),
        ("admin", UserRole.ORG_ADMIN),
        ("member", UserRole.MEMBER),
        ("default", UserRole.DEFAULT),
    ],
)
def test_exact_stored_values(stored, expected):
    assert parse_role(stored) is expected


@pytest.mark.parametrize(
    "stored",
    ["SuperAdmin", "SUPERADMIN", "superAdmin", " superadmin", "superadmin ", "super_admin",
     "OrgAdmin", "ORGADMIN", "orgadmin", "org-admin", "Member", "owner"],
)
def test_variants_are_not_privileged(stored):
    assert parse_role(stored, "uid-x") is UserRole.DEFAULT


@pytest.mark.parametrize("stored", [None, "", 1, ["superadmin"], {"role": "superadmin"}])
def test_missing_or_non_string_is_default(stored):
    assert parse_role(stored) is UserRole.DEFAULT


def test_unrecognised_role_is_logged_by_uid_only(caplog):
    with caplog.at_level(logging.WARNING, logger="app.core.auth"):
        parse_role("SuperAdmin", "uid-x")
    assert len(caplog.records) == 1
    message = caplog.records[0].getMessage()
    assert "uid-x" in message
    assert "SuperAdmin" not in message


def test_missing_role_is_not_logged(caplog):
    with caplog.at_level(logging.WARNING, logger="app.core.auth"):
        parse_role(None, "uid-x")
        parse_role("", "uid-x")
    assert caplog.records == []


def _firestore_with_user(data):
    snap = SimpleNamespace(exists=True, to_dict=lambda: dict(data))
    client = MagicMock()
    client.collection.return_value.document.return_value.get.return_value = snap
    return SimpleNamespace(client=lambda: client)


@pytest.mark.parametrize(
    "stored,expected",
    [("superadmin", UserRole.SUPERADMIN), ("SuperAdmin", UserRole.DEFAULT), (" SUPERADMIN ", UserRole.DEFAULT)],
)
async def test_get_current_user_uses_exact_role(monkeypatch, stored, expected):
    monkeypatch.setattr(auth_module.auth, "verify_id_token", lambda *a, **k: {"uid": "uid-x", "email": "x@example.com"})
    monkeypatch.setattr(auth_module, "firestore", _firestore_with_user({"role": stored, "organizationId": "org-x"}))

    user = await auth_module.get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials="t"))

    assert user.role is expected
    assert user.organizationId == "org-x"
